/**
 * Decision makers: who counts as one, how names are validated, how a published LinkedIn profile is
 * matched to a person, and how a guessed business email is built. Pure functions, unit-tested.
 *
 * Only names and business roles are kept. Nothing is inferred about a person beyond what their own
 * company published (no religion, ethnicity, age, health or anything private).
 */

export type PersonSource = "json-ld" | "page" | "ai" | "search";

export type FoundPerson = {
  name: string;
  role: string | null;
  /** The page the name was published on. */
  sourceUrl: string;
  via: PersonSource;
};

/** Roles that can say yes to hiring an agency, best first. */
const ROLE_RANKS: [RegExp, number][] = [
  [/\b(co-?\s?founder|founder|owner|proprietor|broker[- ]owner)\b/i, 1],
  [/\b(ceo|chief executive|managing director|managing partner|president|principal|general manager)\b/i, 2],
  [/\b(cmo|chief marketing officer|head of (marketing|growth|digital|brand)|marketing (director|head|lead|manager)|director of marketing|growth (lead|manager|director|head)|vp,? marketing|vice president,? marketing)\b/i, 3],
  [/\b(coo|chief operating officer|chief commercial officer|cco|head of sales|sales director|director of sales|head of business development|business development (director|head))\b/i, 4],
  [/\b(partner|director|managing broker|chairman|chairwoman|chairperson)\b/i, 5],
];

/** 1 (founder/owner) … 5 (director/partner); null when the role isn't a decision maker. */
export function decisionMakerRank(role: string | null | undefined): number | null {
  if (!role) return null;
  // "Assistant to the CEO", "Executive assistant", interns and juniors are not decision makers.
  if (/\b(assistant|intern|trainee|junior|associate to|office of the|secretary|coordinator|executive assistant|pa to)\b/i.test(role)) return null;
  for (const [re, rank] of ROLE_RANKS) if (re.test(role)) return rank;
  return null;
}

export const isDecisionMakerRole = (role: string | null | undefined) => decisionMakerRank(role) !== null;

/** Words that show a "name" line is really a heading, a button or a company name. */
const NOT_NAME_WORDS = new Set(
  (
    "our team meet the about us contact home office group company services service solutions read more view profile learn " +
    "leadership management board partners founders founder owner ceo director manager marketing sales real estate properties property " +
    "llc ltd inc limited fz fze dmcc design interior interiors solar energy hvac home why who we are what get in touch call email phone " +
    "whatsapp follow linkedin instagram facebook twitter privacy policy terms cookie cookies menu search login sign up book now free quote " +
    "request testimonials reviews blog news projects portfolio gallery careers jobs dubai abu dhabi sharjah riyadh doha london new york " +
    "united arab emirates saudi arabia kingdom states america street road avenue suite floor building tower p.o box po box"
  ).split(" "),
);

const PARTICLES = new Set(["al", "el", "bin", "bint", "ibn", "abu", "van", "von", "de", "da", "del", "della", "di", "la", "le", "du", "dos", "das", "ter", "ten"]);
const HONORIFIC = /^(dr|mr|mrs|ms|miss|eng|engr|prof|sheikh|sheikha|sir|dame)\.?\s+/i;

function titleCase(word: string): string {
  return word
    .split(/([-'’])/)
    .map((part) => (/^[-'’]$/.test(part) ? part : part.charAt(0).toLocaleUpperCase() + part.slice(1).toLocaleLowerCase()))
    .join("");
}

/**
 * A clean "First Last" name, or null when the text doesn't look like a person's name:
 * 2–4 words, letters only, capitalised (particles like "al" or "van" allowed), no heading words.
 */
export function cleanPersonName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let v = raw.replace(/[\s ]+/g, " ").trim().replace(HONORIFIC, "");
  v = v.replace(/[.,;:|•·–—]+$/, "").trim();
  if (v.length < 4 || v.length > 50) return null;
  if (v === v.toUpperCase() && /\p{Lu}{2}/u.test(v)) v = v.split(" ").map(titleCase).join(" ");
  const words = v.split(" ");
  if (words.length < 2 || words.length > 4) return null;
  let capitals = 0;
  for (const w of words) {
    const lower = w.toLowerCase();
    if (PARTICLES.has(lower)) continue;
    if (NOT_NAME_WORDS.has(lower.replace(/[.'’]/g, ""))) return null;
    if (!/^\p{Lu}[\p{Ll}\p{M}'’-]*\.?$/u.test(w) || w.replace(/[^\p{L}]/gu, "").length < 2) return null;
    capitals++;
  }
  return capitals >= 2 ? v : null;
}

/** Lower-case ASCII letters only: "José Núñez-Al" → "josenunezal". */
export function asciiFold(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

/** First and last name parts usable in an email or a URL slug (Latin script only). */
export function nameParts(name: string): { first: string; last: string } | null {
  const words = name.split(/\s+/).filter((w) => !PARTICLES.has(w.toLowerCase()));
  if (words.length < 2) return null;
  const first = asciiFold(words[0]);
  // Keep particles that belong to the surname ("Al Mansoori" → "almansoori" is common, but "mansoori" more so).
  const last = asciiFold(words[words.length - 1]);
  if (first.length < 2 || last.length < 2) return null;
  // Non-Latin names fold to (almost) nothing: never invent a transliteration.
  if (first.length < words[0].length * 0.6 || last.length < words[words.length - 1].length * 0.6) return null;
  return { first, last };
}

export const sameName = (a: string, b: string) => asciiFold(a) === asciiFold(b) || a.toLowerCase() === b.toLowerCase();

/** Keeps the best entry per person (decision-maker roles first), at most `max`. */
export function mergePeople(people: FoundPerson[], max = 3): FoundPerson[] {
  const VIA_ORDER: Record<PersonSource, number> = { "json-ld": 0, page: 1, ai: 2, search: 3 };
  const best = new Map<string, FoundPerson>();
  for (const p of people) {
    const key = asciiFold(p.name) || p.name.toLowerCase();
    const current = best.get(key);
    const rank = decisionMakerRank(p.role) ?? 9;
    const currentRank = current ? (decisionMakerRank(current.role) ?? 9) : 99;
    if (!current || rank < currentRank || (rank === currentRank && VIA_ORDER[p.via] < VIA_ORDER[current.via])) best.set(key, p);
  }
  return [...best.values()]
    .filter((p) => isDecisionMakerRole(p.role))
    .sort((a, b) => (decisionMakerRank(a.role) ?? 9) - (decisionMakerRank(b.role) ?? 9))
    .slice(0, max);
}

// ---------------------------------------------------------------------------------------------
// LinkedIn: an exact profile only when the company's own page links it for this person.
// ---------------------------------------------------------------------------------------------

/** https://www.linkedin.com/in/<slug> for a profile link, else null. */
export function linkedinProfileUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return null;
    const m = /^\/(?:mwlite\/)?in\/([^/?#]+)/i.exec(url.pathname);
    if (!m) return null;
    const slug = decodeURIComponent(m[1]).replace(/[^\p{L}\p{N}_-]/gu, "");
    return slug.length >= 3 ? `https://www.linkedin.com/in/${encodeURIComponent(slug)}` : null;
  } catch {
    return null;
  }
}

/**
 * Picks the published profile that belongs to `name`: the link text names them, or the profile slug
 * contains their surname and their first name (or initial). Ambiguous matches return null.
 */
export function matchLinkedinProfile(name: string, profiles: { url: string; text: string }[]): string | null {
  const parts = nameParts(name);
  const folded = asciiFold(name);
  const matches = new Set<string>();
  for (const p of profiles) {
    const url = linkedinProfileUrl(p.url);
    if (!url) continue;
    if (folded.length >= 5 && asciiFold(p.text).includes(folded)) {
      matches.add(url);
      continue;
    }
    if (!parts) continue;
    const slug = asciiFold(decodeURIComponent(url.split("/in/")[1] ?? ""));
    if (parts.last.length >= 3 && slug.includes(parts.last) && (slug.includes(parts.first) || slug.startsWith(parts.first[0] + parts.last) || slug.includes(parts.last + parts.first[0]))) {
      matches.add(url);
    }
  }
  return matches.size === 1 ? [...matches][0] : null;
}

// ---------------------------------------------------------------------------------------------
// Email: published addresses are used as-is; otherwise one pattern guess, clearly labelled.
// ---------------------------------------------------------------------------------------------

export const EMAIL_PATTERNS = ["first", "first.last", "flast", "firstlast", "first_last", "firstl", "last"] as const;
export type EmailPattern = (typeof EMAIL_PATTERNS)[number];

export function localPartFor(pattern: EmailPattern, first: string, last: string): string {
  switch (pattern) {
    case "first":
      return first;
    case "first.last":
      return `${first}.${last}`;
    case "flast":
      return `${first[0]}${last}`;
    case "firstlast":
      return `${first}${last}`;
    case "first_last":
      return `${first}_${last}`;
    case "firstl":
      return `${first}${last[0]}`;
    case "last":
      return last;
  }
}

/** Which pattern a published address follows for this person (null when it's not theirs). */
export function detectEmailPattern(email: string, name: string): EmailPattern | null {
  const parts = nameParts(name);
  if (!parts) return null;
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  // Longest patterns first so "first.last" wins over "first".
  const order: EmailPattern[] = ["first.last", "first_last", "firstlast", "flast", "firstl", "first", "last"];
  for (const pattern of order) {
    const candidate = localPartFor(pattern, parts.first, parts.last);
    if (pattern === "last" || pattern === "firstl" || pattern === "flast") {
      if (candidate.length >= 4 && local === candidate) return pattern;
    } else if (local === candidate) {
      return pattern;
    }
  }
  return null;
}

/**
 * The company's email pattern, learnt from addresses it published for its own people, else the
 * pattern small businesses use most ("first@"). Returned with whether it was learnt.
 */
export function companyEmailPattern(published: { email: string; name: string }[]): { pattern: EmailPattern; learnt: boolean } {
  for (const p of published) {
    const pattern = detectEmailPattern(p.email, p.name);
    if (pattern) return { pattern, learnt: true };
  }
  return { pattern: "first", learnt: false };
}

/** One guessed address for a person at a domain, or null for names that don't fold to Latin letters. */
export function guessEmail(name: string, domain: string, pattern: EmailPattern): string | null {
  const parts = nameParts(name);
  if (!parts || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return null;
  return `${localPartFor(pattern, parts.first, parts.last)}@${domain.toLowerCase()}`;
}
