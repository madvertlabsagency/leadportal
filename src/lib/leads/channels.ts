import type { ContactChannels } from "./types";

/** Business contact fields as stored on `companies` / `contacts`. */
export type CompanyContactFields = {
  website?: string | null;
  domain?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  linkedin_url?: string | null;
  x_url?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
};

export type PersonContactFields = {
  email?: string | null;
  email_status?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  linkedin_url?: string | null;
  linkedin_confidence?: string | null;
  x_url?: string | null;
  instagram_url?: string | null;
};

export const EMAIL_STATUS_NOTE: Record<string, string> = {
  public: "published on their site",
  mx_valid: "guessed pattern · domain accepts mail",
  guessed: "guessed pattern · unverified",
  unknown: "source unknown",
  provided: "added by your team",
};

/** Only http(s) links are ever rendered as clickable hrefs. */
export function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Keeps a leading + and digits only: "+1 (555) 010-2233" → "+15550102233". */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return digits.replace(/\D/g, "").length >= 7 ? digits : null;
}

export function linkedinPeopleSearchUrl(person: string | null, company: string | null): string | null {
  const keywords = [person, company].filter(Boolean).join(" ").trim();
  if (!keywords) return null;
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords)}`;
}

/**
 * Builds the contact icon row for a lead. The person's own channels win over the
 * company's; LinkedIn falls back to a people-search URL (never a guessed profile).
 */
export function buildContactChannels(input: {
  company?: CompanyContactFields | null;
  contact?: PersonContactFields | null;
  personName?: string | null;
  companyName?: string | null;
  sourceUrl?: string | null;
}): ContactChannels {
  const company = input.company ?? {};
  const contact = input.contact ?? {};

  const email = contact.email || company.email || null;
  const emailNote = contact.email
    ? EMAIL_STATUS_NOTE[contact.email_status ?? "unknown"] ?? EMAIL_STATUS_NOTE.unknown
    : company.email
      ? "company address"
      : undefined;

  const phone = normalizePhone(contact.phone) ?? normalizePhone(company.phone);
  const whatsapp = normalizePhone(contact.whatsapp) ?? normalizePhone(company.whatsapp);

  let linkedin: ContactChannels["linkedin"] = null;
  const exactProfile = safeUrl(contact.linkedin_url);
  if (exactProfile && contact.linkedin_confidence !== "search") {
    linkedin = { value: exactProfile, href: exactProfile, note: "exact profile" };
  } else if (exactProfile) {
    linkedin = { value: exactProfile, href: exactProfile, note: "LinkedIn search" };
  } else {
    const search = linkedinPeopleSearchUrl(input.personName ?? null, input.companyName ?? null);
    const companyPage = safeUrl(company.linkedin_url);
    if (search && input.personName) linkedin = { value: search, href: search, note: "LinkedIn search" };
    else if (companyPage) linkedin = { value: companyPage, href: companyPage, note: "company page" };
    else if (search) linkedin = { value: search, href: search, note: "LinkedIn search" };
  }

  const website = safeUrl(company.website) ?? safeUrl(company.domain);
  const link = (raw: string | null | undefined) => {
    const url = safeUrl(raw);
    return url ? { value: url, href: url } : null;
  };

  return {
    linkedin,
    email: email ? { value: email, href: `mailto:${email}`, note: emailNote } : null,
    phone: phone ? { value: phone, href: `tel:${phone}` } : null,
    whatsapp: whatsapp ? { value: whatsapp, href: `https://wa.me/${whatsapp.replace(/\D/g, "")}` } : null,
    website: website ? { value: website, href: website } : null,
    x: link(contact.x_url) ?? link(company.x_url),
    instagram: link(contact.instagram_url) ?? link(company.instagram_url),
    facebook: link(company.facebook_url),
    post: link(input.sourceUrl),
  };
}

/** Channels counted for contactability scoring and "has-…" filters. */
export function countReachableChannels(channels: ContactChannels): number {
  return (["linkedin", "email", "phone", "whatsapp", "website"] as const).filter((c) => {
    const entry = channels[c];
    // A LinkedIn search URL is a hint, not a way to reach someone; nor is a guessed email the domain may not even accept.
    if (c === "linkedin") return entry !== null && entry.note !== "LinkedIn search";
    if (c === "email") return entry !== null && entry.note !== EMAIL_STATUS_NOTE.guessed;
    return entry !== null;
  }).length;
}

/** True when an email entry is a pattern guess rather than an address the company published. */
export const isGuessedEmail = (entry: { note?: string } | null | undefined) => Boolean(entry?.note?.startsWith("guessed"));

const CARD_LABELS: [keyof ContactChannels, string][] = [
  ["email", "Email"],
  ["phone", "Phone"],
  ["whatsapp", "WhatsApp"],
  ["linkedin", "LinkedIn"],
  ["website", "Website"],
  ["x", "X"],
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["post", "Original post"],
];

/** Everything known about how to reach a lead, as plain text for one-click copying into a CRM or a note. */
export function contactCardText(input: {
  personName: string | null;
  personRole: string | null;
  companyName: string | null;
  channels: ContactChannels;
}): string {
  const lines: string[] = [];
  if (input.personName) lines.push(input.personRole ? `${input.personName}, ${input.personRole}` : input.personName);
  if (input.companyName) lines.push(input.companyName);
  for (const [key, label] of CARD_LABELS) {
    const entry = input.channels[key];
    if (!entry) continue;
    const hint =
      key === "email" && isGuessedEmail(entry)
        ? " (guessed, not verified)"
        : key === "linkedin" && entry.note === "LinkedIn search"
          ? " (search)"
          : key === "linkedin" && entry.note === "company page"
            ? " (company page)"
            : "";
    lines.push(`${label}${hint}: ${entry.value}`);
  }
  return lines.join("\n");
}
