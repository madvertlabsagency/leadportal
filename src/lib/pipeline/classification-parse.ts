import { z } from "zod";
import { truncate } from "@/connectors/text";
import { normalizePhone } from "@/lib/leads/channels";
import { INTENT_TYPES } from "@/lib/leads/types";
import { limitWords } from "./classify-rules";
import { toCountryCode } from "./geo";
import { POSTER_TYPES, type Classification, type IcpRule } from "./types";

/**
 * The JSON shape Claude must return (enforced by structured outputs). Kept loose on purpose —
 * lengths, ranges and "is this really in the post?" checks happen in parseClassification below,
 * so a slightly-off answer is repaired instead of thrown away.
 */
export const aiClassificationSchema = z.object({
  is_relevant: z.boolean(),
  icp_slug: z.string(),
  poster_type: z.enum(POSTER_TYPES),
  intent_type: z.enum(INTENT_TYPES),
  intent_score: z.number(),
  urgency: z.enum(["high", "medium", "low"]),
  company_name: z.string().nullable(),
  company_website: z.string().nullable(),
  person_name: z.string().nullable(),
  person_role: z.string().nullable(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  public_business_email: z.string().nullable(),
  public_business_phone: z.string().nullable(),
  summary: z.string(),
  evidence_quote: z.string(),
  reasoning: z.string(),
});
export type AiClassification = z.infer<typeof aiClassificationSchema>;

/** Free/consumer mailbox providers: an address there is treated as personal, so it is not stored. */
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "zoho.com",
  "yandex.com",
]);

/** Hosts that are platforms, not a company's own website. */
const NOT_A_COMPANY_SITE =
  /(^|\.)(facebook|fb|instagram|linkedin|reddit|google|x|twitter|youtube|tiktok|wa|whatsapp|t|bit|linktr|medium|upwork|fiverr|craigslist|indeed|glassdoor)\.(com|me|ly|ee|co)$/i;

const PLACEHOLDER = /^(n\/?a|none|null|unknown|not (stated|mentioned|given|provided)|-|anonymous)$/i;

function clean(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  const v = value.replace(/\s+/g, " ").trim();
  if (!v || PLACEHOLDER.test(v)) return null;
  return v.length > max ? truncate(v, max) : v;
}

const squash = (s: string) => s.toLowerCase().replace(/[“”"'‘’]/g, "").replace(/\s+/g, " ").trim();

/** True when `quote` (ignoring case, quotes and whitespace, and a trailing ellipsis) appears in `text`. */
export function appearsIn(quote: string, text: string): boolean {
  const q = squash(quote.replace(/(\.\.\.|…)\s*$/, "").replace(/^\s*(\.\.\.|…)/, ""));
  return q.length > 0 && squash(text).includes(q);
}

export function normalizeWebsite(raw: string | null): string | null {
  const v = clean(raw, 300);
  if (!v) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    const host = url.hostname.toLowerCase();
    if (!host.includes(".") || NOT_A_COMPANY_SITE.test(host.replace(/^www\./, ""))) return null;
    if (/(^|\.)example\.(com|org|net)$/.test(host)) return null;
    return `https://${host}`;
  } catch {
    return null;
  }
}

export function domainOf(website: string | null): string | null {
  if (!website) return null;
  try {
    return new URL(website).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function publicEmail(raw: string | null, text: string): string | null {
  const v = clean(raw, 254)?.toLowerCase();
  if (!v || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) return null;
  if (!text.toLowerCase().includes(v)) return null; // must be published in the post itself
  if (FREE_MAIL.has(v.split("@")[1])) return null; // business contact info only
  return v;
}

function publicPhone(raw: string | null, text: string): string | null {
  const phone = normalizePhone(clean(raw, 40));
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  const textDigits = text.replace(/\D/g, "");
  // The last 7+ digits must be in the post (people write numbers in many formats).
  return textDigits.includes(digits.slice(-Math.min(digits.length, 9))) ? phone : null;
}

export type ParseResult = { ok: true; value: Classification } | { ok: false; error: string };

/**
 * Validates and repairs Claude's answer:
 *  * clamps the score, maps the ICP slug, country names → ISO-2;
 *  * keeps an email/phone only if it is literally in the post and is a business contact;
 *  * keeps the evidence quote only if it is a real quote (else picks one from the text);
 *  * drops platform links pretending to be a company website.
 */
export function parseClassification(
  raw: unknown,
  ctx: { icps: Pick<IcpRule, "slug">[]; title: string | null; body: string | null; model: string },
): ParseResult {
  const parsed = aiClassificationSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) };
  const a = parsed.data;
  const text = `${ctx.title ?? ""}\n${ctx.body ?? ""}`;

  const slug = a.icp_slug.trim().toLowerCase();
  const icpSlug = ctx.icps.some((i) => i.slug === slug) ? slug : null;
  const notABuyer = ["agency_or_vendor", "job_seeker", "consumer"].includes(a.poster_type);
  const score = Number.isFinite(a.intent_score) ? Math.round(Math.max(0, Math.min(100, a.intent_score))) : 0;

  let evidence = clean(a.evidence_quote, 400);
  if (evidence && !appearsIn(evidence, text)) evidence = null;
  if (evidence) evidence = limitWords(evidence, 25); // otherwise the pipeline falls back to a rules-picked quote

  const personAllowed = a.poster_type === "business_owner" || a.poster_type === "employee_or_hiring_manager";
  const personName = personAllowed ? clean(a.person_name, 80) : null;

  return {
    ok: true,
    value: {
      engine: "ai",
      model: ctx.model,
      isRelevant: a.is_relevant && !notABuyer && icpSlug !== null,
      posterType: a.poster_type,
      icpSlug,
      intentType: a.intent_type,
      intentScore: score,
      urgency: a.urgency,
      companyName: clean(a.company_name, 120),
      companyWebsite: normalizeWebsite(a.company_website),
      personName: personName && !/^u\//i.test(personName) && !personName.includes("@") ? personName : null,
      personRole: clean(a.person_role, 80),
      country: toCountryCode(a.country),
      city: clean(a.city, 80),
      email: publicEmail(a.public_business_email, text),
      phone: publicPhone(a.public_business_phone, text),
      summary: clean(a.summary, 160) ?? truncate((ctx.title ?? "Signal").replace(/\s+/g, " "), 140),
      evidenceQuote: evidence,
      reasoning: clean(a.reasoning, 400) ?? "",
    },
  };
}
