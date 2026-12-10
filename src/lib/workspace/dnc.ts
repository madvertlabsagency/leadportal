import { normalizePhone } from "@/lib/leads/channels";

/**
 * Do-Not-Contact list helpers. Values are stored the way the collectors compare them:
 * emails and domains lowercase, phones as digits only with the country code.
 */

export const DNC_KINDS = ["email", "domain", "phone"] as const;
export type DncKind = (typeof DNC_KINDS)[number];

export const DNC_KIND_LABELS: Record<DncKind, string> = { email: "Email", domain: "Website / domain", phone: "Phone" };

export type DncEntry = {
  id: string;
  kind: DncKind;
  value: string;
  reason: string | null;
  addedBy: string | null;
  createdAt: string | null;
};

const EMAIL = /^[^\s@<>()",;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** "https://www.Example.com/contact" → "example.com". Null if it isn't a domain. */
export function normalizeDomain(raw: string): string | null {
  let v = raw.trim().toLowerCase();
  if (!v) return null;
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^\/\//, "");
  v = v.split(/[/?#\s]/)[0].replace(/:\d+$/, "").replace(/\.$/, "");
  if (v.includes("@")) v = v.split("@").pop() ?? "";
  v = v.replace(/^www\d?\./, "");
  return DOMAIN.test(v) ? v : null;
}

export function normalizeEmail(raw: string): string | null {
  const v = raw
    .trim()
    .replace(/^mailto:/i, "")
    .replace(/^<|>$/g, "")
    .toLowerCase();
  return EMAIL.test(v) ? v : null;
}

/** Digits with country code ("+971 50 123 4567" → "971501234567"), or null. */
export function normalizeDncPhone(raw: string): string | null {
  const digits = (normalizePhone(raw) ?? raw).replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

export function normalizeDncValue(kind: DncKind, raw: string): string | null {
  if (kind === "email") return normalizeEmail(raw);
  if (kind === "domain") return normalizeDomain(raw);
  return normalizeDncPhone(raw);
}

/** Works out what someone typed: an email, a phone number or a website. */
export function detectDncKind(raw: string): DncKind | null {
  const v = raw.trim();
  if (!v) return null;
  if (normalizeEmail(v)) return "email";
  if (/^[+(]?\d[\d\s().-]{5,}$/.test(v) && normalizeDncPhone(v)) return "phone";
  if (normalizeDomain(v)) return "domain";
  return null;
}

/** One entry per line (or comma). Returns what can be added and what couldn't be understood. */
export function parseDncInput(text: string, forced?: DncKind): { entries: { kind: DncKind; value: string }[]; invalid: string[] } {
  const entries: { kind: DncKind; value: string }[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/[\n,;]+/)) {
    const raw = part.trim();
    if (!raw) continue;
    const kind = forced ?? detectDncKind(raw);
    const value = kind ? normalizeDncValue(kind, raw) : null;
    if (!kind || !value) {
      invalid.push(raw.slice(0, 80));
      continue;
    }
    const key = `${kind}:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ kind, value });
  }
  return { entries: entries.slice(0, 500), invalid };
}

/** Free email providers: blocking one of these as a *domain* would block everyone using it. */
export const SHARED_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "zoho.com",
  "yandex.com",
  "mail.com",
]);

export type DncTarget = { domain?: string | null; emails?: (string | null | undefined)[]; phones?: (string | null | undefined)[] };

/** True when any of the target's domain, emails (or their domains) or phones is on the list. */
export function matchesDnc(list: readonly { kind: string; value: string }[], target: DncTarget): boolean {
  const domains = new Set<string>();
  const emails = new Set<string>();
  const phones = new Set<string>();
  const addDomain = (d: string | null | undefined) => {
    const n = d ? normalizeDomain(d) : null;
    if (n) domains.add(n);
  };
  addDomain(target.domain);
  for (const e of target.emails ?? []) {
    const n = e ? normalizeEmail(e) : null;
    if (!n) continue;
    emails.add(n);
    addDomain(n.split("@")[1]);
  }
  for (const p of target.phones ?? []) {
    const n = p ? normalizeDncPhone(p) : null;
    if (n) phones.add(n);
  }
  return list.some((entry) => {
    if (entry.kind === "email") return emails.has(entry.value);
    if (entry.kind === "phone") return phones.has(entry.value.replace(/\D/g, ""));
    if (entry.kind === "domain") return [...domains].some((d) => d === entry.value || d.endsWith(`.${entry.value}`));
    return false;
  });
}
