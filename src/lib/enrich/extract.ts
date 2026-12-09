import { normalizePhone } from "@/lib/leads/channels";
import { jsonLdNodes, ldStrings, ldTypes, metaTags, pageLinks, pageTitle, visibleLines, withoutCode, type PageLink } from "./html";
import { asciiFold, cleanPersonName, decisionMakerRank, linkedinProfileUrl, nameParts, type FoundPerson } from "./people";

/**
 * Business contact facts published on one page of a company's own website. Social profiles are
 * collected as links only: the portal never requests LinkedIn, X, Instagram or Facebook.
 */

export type Socials = { linkedin: string | null; x: string | null; instagram: string | null; facebook: string | null };

export type PageFacts = {
  url: string;
  title: string | null;
  siteName: string | null;
  description: string | null;
  /** Lower-case, best first (role addresses on the company's own domain lead). */
  emails: string[];
  /** E.164-style "+971501234567" where the country is known, digits otherwise. */
  phones: string[];
  whatsapp: string[];
  socials: Socials;
  linkedinProfiles: { url: string; text: string; at: number }[];
  address: string | null;
  country: string | null;
  city: string | null;
  orgNames: string[];
  people: FoundPerson[];
  /** Same-site links, for finding the contact / about / team pages. */
  links: PageLink[];
  lines: string[];
  /** HTML offsets of people's names, for pairing them with nearby profile links. */
  nameOffsets: Map<string, number>;
};

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}/gi;
const JUNK_EMAIL =
  /(^|[.@])(example|sentry|sentry-next|wixpress|domain|email|yourdomain|yourcompany|test|mysite|company)\.(com|io|net|org)$|\.(png|jpe?g|gif|svg|webp|avif|css|js)$|^(no-?reply|do-?not-?reply|noreply|mailer-daemon|postmaster|abuse|webmaster|privacy|gdpr|dpo|legal|unsubscribe|bounce|user|username|name|your\.?name|yourname|email|you|someone|firstname|first\.last)@/i;
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|ymail|icloud|me|aol|proton|protonmail|zoho|gmx|mail|yandex)\.[a-z.]+$/i;
const ROLE_LOCALS = ["info", "hello", "contact", "sales", "enquiries", "enquiry", "inquiries", "inquiry", "office", "admin", "team", "marketing", "business", "support", "bookings", "booking", "reception", "mail"];

/** The registrable-ish label of a domain: "www.acme-realty.co.uk" → "acme-realty". */
export function brandLabel(domain: string): string {
  const parts = domain.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length >= 3 && /^(co|com|org|net|gov|ac|edu)$/.test(parts[parts.length - 2])) return parts[parts.length - 3];
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
}

/**
 * Keeps addresses that belong to the business: its own domain (or the same brand on another TLD),
 * or a free-mail address it published itself. Web designers' and platform addresses are dropped.
 */
export function rankEmails(emails: Iterable<string>, companyDomain: string): string[] {
  const brand = brandLabel(companyDomain);
  const scored: { email: string; score: number }[] = [];
  const seen = new Set<string>();
  for (const raw of emails) {
    const email = raw.toLowerCase().replace(/^mailto:/, "").replace(/[.,;:]+$/, "");
    if (seen.has(email) || !/^[^@\s]+@[^@\s]+\.[a-z]{2,24}$/.test(email) || JUNK_EMAIL.test(email)) continue;
    seen.add(email);
    const [local, domain] = email.split("@");
    const own = domain === companyDomain || domain.endsWith(`.${companyDomain}`) || brandLabel(domain) === brand;
    if (!own && !FREE_MAIL.test(domain)) continue;
    const role = ROLE_LOCALS.indexOf(local);
    scored.push({ email, score: (own ? 0 : 100) + (role >= 0 ? role : 50) });
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.email);
}

const COUNTRY_CODES: Record<string, { cc: string; trunk: boolean; nationalDigits: number[] }> = {
  US: { cc: "1", trunk: false, nationalDigits: [10] },
  CA: { cc: "1", trunk: false, nationalDigits: [10] },
  AE: { cc: "971", trunk: true, nationalDigits: [8, 9] },
  SA: { cc: "966", trunk: true, nationalDigits: [8, 9] },
  GB: { cc: "44", trunk: true, nationalDigits: [9, 10] },
  QA: { cc: "974", trunk: false, nationalDigits: [8] },
  KW: { cc: "965", trunk: false, nationalDigits: [8] },
  BH: { cc: "973", trunk: false, nationalDigits: [8] },
  OM: { cc: "968", trunk: false, nationalDigits: [8] },
  AU: { cc: "61", trunk: true, nationalDigits: [9] },
};

/** "+971 50 123 4567", "00971501234567", "050 123 4567" (AE) → "+971501234567"; unknown formats stay digits. */
export function toInternational(raw: string, country: string | null): string | null {
  const base = normalizePhone(raw);
  if (!base) return null;
  if (base.startsWith("+")) return base;
  if (base.startsWith("00")) return `+${base.slice(2)}`;
  const rule = country ? COUNTRY_CODES[country.toUpperCase()] : undefined;
  if (!rule) return base;
  if (rule.cc === "1" && base.length === 11 && base.startsWith("1")) return `+${base}`;
  const national = rule.trunk && base.startsWith("0") ? base.slice(1) : base;
  if (base.startsWith(rule.cc) && base.length > rule.cc.length + 6) return `+${base}`;
  return rule.nationalDigits.includes(national.length) ? `+${rule.cc}${national}` : base;
}

const digitCount = (s: string) => s.replace(/\D/g, "").length;

/** wa.me / api.whatsapp.com / whatsapp:// links → "+<digits>". Group invites are ignored. */
export function whatsappNumber(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    let digits: string | null = null;
    if (host === "wa.me") digits = u.pathname.replace(/\//g, "");
    else if ((host === "api.whatsapp.com" || host === "web.whatsapp.com" || host === "wa.link") && u.searchParams.get("phone")) digits = u.searchParams.get("phone");
    else if (u.protocol === "whatsapp:") digits = u.searchParams.get("phone");
    if (!digits) return null;
    const clean = digits.replace(/\D/g, "");
    return clean.length >= 8 && clean.length <= 15 ? `+${clean}` : null;
  } catch {
    return null;
  }
}

const X_RESERVED = new Set(["share", "intent", "home", "hashtag", "search", "i", "login", "signup", "privacy", "tos", "explore", "settings", "messages", "notifications", "compose"]);
const IG_RESERVED = new Set(["p", "reel", "reels", "explore", "accounts", "stories", "tv", "direct", "about", "legal"]);
const FB_RESERVED = new Set(["sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "tr", "login", "login.php", "help", "policies", "privacy", "watch", "events", "hashtag", "photo.php", "photo", "story.php"]);

/** Canonical profile URL for a social link (never fetched), or null for share/intent/post links. */
export function socialProfile(raw: string): { kind: keyof Socials; url: string } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  let host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web|business)\./, "");
  // Country subdomains: ae.linkedin.com, uk.linkedin.com, de-de.facebook.com.
  if (/^[a-z]{2}(-[a-z]{2})?\.(linkedin|facebook)\.com$/.test(host)) host = host.replace(/^[^.]+\./, "");
  const segs = u.pathname.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
  const first = segs[0]?.toLowerCase() ?? "";
  if (host === "linkedin.com") {
    if ((first === "company" || first === "school" || first === "showcase") && segs[1]) {
      return { kind: "linkedin", url: `https://www.linkedin.com/${first}/${encodeURIComponent(segs[1])}` };
    }
    return null;
  }
  if (host === "x.com" || host === "twitter.com") {
    if (!first || X_RESERVED.has(first) || !/^[a-z0-9_]{1,15}$/i.test(segs[0])) return null;
    return { kind: "x", url: `https://x.com/${segs[0]}` };
  }
  if (host === "instagram.com") {
    if (!first || IG_RESERVED.has(first) || !/^[a-z0-9_.]{1,30}$/i.test(segs[0])) return null;
    return { kind: "instagram", url: `https://www.instagram.com/${segs[0]}` };
  }
  if (host === "facebook.com" || host === "fb.com") {
    if (!first || FB_RESERVED.has(first)) return null;
    if (first === "profile.php") {
      const id = u.searchParams.get("id");
      return id && /^\d+$/.test(id) ? { kind: "facebook", url: `https://www.facebook.com/profile.php?id=${id}` } : null;
    }
    if (first === "pages" && segs.length >= 2) return { kind: "facebook", url: `https://www.facebook.com/${segs.slice(0, 3).map(encodeURIComponent).join("/")}` };
    if (!/^[\p{L}\p{N}._-]{2,80}$/u.test(segs[0])) return null;
    return { kind: "facebook", url: `https://www.facebook.com/${encodeURIComponent(segs[0])}` };
  }
  return null;
}

const ROLE_HINT =
  /\b(co-?\s?founder|founder|owner|proprietor|ceo|chief [a-z]+ officer|managing director|managing partner|general manager|president|principal|partner|director|head of [a-z ]+|marketing (?:director|manager|lead|head)|cmo|coo|chairman|chairwoman|broker)\b/i;
const NAME_PATTERN = "((?:(?:Dr|Mr|Mrs|Ms|Eng|Sheikh)\\.?\\s+)?\\p{Lu}[\\p{L}'’.-]+(?:\\s+(?:al|el|bin|bint|van|von|de|da|del|di|la|le|\\p{Lu}[\\p{L}'’.-]+)){1,3})";

/** Role lines are short labels, not sentences. */
const isRoleLine = (line: string) => line.length <= 80 && line.split(" ").length <= 9 && ROLE_HINT.test(line);

/**
 * People named with a decision-maker role in the page text, e.g. a team card ("Jane Smith" / "Founder & CEO"),
 * "Jane Smith, Founder", "CEO: Jane Smith" or "founded in 2012 by Jane Smith".
 */
export function peopleFromLines(lines: string[], sourceUrl: string): FoundPerson[] {
  const found: FoundPerson[] = [];
  const add = (name: string | null, rawRole: string) => {
    const clean = cleanPersonName(name);
    // "Meet our Founder" → "Founder"
    const role = rawRole.replace(/\s+/g, " ").replace(/^(?:meet|about|our|the|with)\s+(?:(?:our|the)\s+)?/i, "").trim().slice(0, 80);
    if (clean && decisionMakerRank(role) !== null) found.push({ name: clean, role, sourceUrl, via: "page" });
  };
  const sameLine = new RegExp(`^${NAME_PATTERN}\\s*(?:[,|–—:(-]|\\s-\\s)\\s*([^()]{2,70})\\)?$`, "u");
  const roleFirst = new RegExp(`^([^:–—|]{2,60}?)\\s*[:–—|-]\\s*${NAME_PATTERN}$`, "u");
  const foundedBy = new RegExp(`\\bfounded(?: in \\d{4})? by ${NAME_PATTERN}`, "u");

  for (let i = 0; i < lines.length && found.length < 30; i++) {
    const line = lines[i];
    const founded = foundedBy.exec(line);
    if (founded) add(founded[1], "Founder");
    if (line.length > 120) continue;

    const a = sameLine.exec(line);
    if (a && isRoleLine(a[2])) {
      add(a[1], a[2]);
      continue;
    }
    const b = roleFirst.exec(line);
    if (b && isRoleLine(b[1])) {
      add(b[2], b[1]);
      continue;
    }
    if (isRoleLine(line) && !cleanPersonName(line)) {
      // A team card: the name is usually right above the title, sometimes right below.
      const before = i > 0 ? cleanPersonName(lines[i - 1]) : null;
      const after = i + 1 < lines.length ? cleanPersonName(lines[i + 1]) : null;
      if (before) add(before, line);
      else if (after) add(after, line);
    }
  }
  return found;
}

function addressText(value: unknown): { text: string | null; country: string | null; city: string | null } {
  if (typeof value === "string") return { text: value.replace(/\s+/g, " ").trim().slice(0, 300) || null, country: null, city: null };
  if (!value || typeof value !== "object") return { text: null, country: null, city: null };
  const a = value as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : ldStrings(v)[0] ?? "");
  const country = str(a.addressCountry);
  const city = str(a.addressLocality);
  const text = [str(a.streetAddress), city, str(a.addressRegion), str(a.postalCode), country].filter(Boolean).join(", ");
  return {
    text: text ? text.replace(/\s+/g, " ").slice(0, 300) : null,
    country: /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null,
    city: city ? city.slice(0, 80) : null,
  };
}

const ORG_TYPES = /organization|localbusiness|corporation|realestateagent|homeandconstructionbusiness|professionalservice|store|onlinestore|hvacbusiness|electrician|plumber|roofingcontractor|generalcontractor|homegoodsstore|furniturestore|interiordesign|legalservice|medicalbusiness|dentist|autodealer|travelagency|financialservice/;

export function extractPageFacts(page: { url: string; html: string }, companyDomain: string, country: string | null): PageFacts {
  const { url, html } = page;
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  const meta = metaTags(html);
  const lines = visibleLines(html);
  const body = withoutCode(html);
  const links = pageLinks(body, url);
  const nodes = jsonLdNodes(html);

  const emails: string[] = [];
  const phones: string[] = [];
  const whatsapp: string[] = [];
  const socials: Socials = { linkedin: null, x: null, instagram: null, facebook: null };
  const linkedinProfiles: PageFacts["linkedinProfiles"] = [];
  const sameSite: PageLink[] = [];
  const people: FoundPerson[] = [];
  const orgNames: string[] = [];
  let address: string | null = null;
  let addrCountry: string | null = null;
  let addrCity: string | null = null;

  const addPhone = (raw: string) => {
    const p = toInternational(raw, country);
    if (p && digitCount(p) >= 7 && digitCount(p) <= 15 && !phones.includes(p)) phones.push(p);
  };

  for (const link of links) {
    const lower = link.url.toLowerCase();
    if (lower.startsWith("mailto:")) {
      const addr = decodeURIComponent(link.url.slice(7).split("?")[0] ?? "");
      for (const e of addr.split(/[,;]/)) if (e.trim()) emails.push(e.trim());
      continue;
    }
    if (lower.startsWith("tel:")) {
      addPhone(decodeURIComponent(link.url.slice(4)));
      continue;
    }
    const wa = whatsappNumber(link.url);
    if (wa) {
      if (!whatsapp.includes(wa)) whatsapp.push(wa);
      continue;
    }
    const profile = linkedinProfileUrl(link.url);
    if (profile) {
      linkedinProfiles.push({ url: profile, text: link.text, at: link.at });
      continue;
    }
    const social = socialProfile(link.url);
    if (social) {
      if (!socials[social.kind]) socials[social.kind] = social.url;
      continue;
    }
    try {
      const target = new URL(link.url);
      if (target.hostname.toLowerCase().replace(/^www\./, "") === host) sameSite.push(link);
    } catch {
      // not a URL
    }
  }

  // Addresses written out in the text ("info [at] acme.ae" is unwrapped first).
  const text = lines.join("\n");
  const unobfuscated = text.replace(/\s*[[(]\s*at\s*[\])]\s*/gi, "@").replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, ".");
  for (const m of unobfuscated.matchAll(EMAIL_RE)) emails.push(m[0]);
  // International numbers in the text, and local numbers next to a "Phone"/"Tel"/"Call" label.
  for (const m of text.matchAll(/(?<![\w+])\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?\d[\d\s.-]{5,14}\d(?!\d)/g)) addPhone(m[0]);
  for (const m of text.matchAll(/\b(?:phone|tel(?:ephone)?|call(?: us)?|mobile|mob|landline|office)\b\.?\s*:?\s*(\(?\+?\d[\d\s().-]{6,18}\d)/gi)) addPhone(m[1]);

  for (const node of nodes) {
    const types = ldTypes(node);
    const isOrg = types.some((t) => ORG_TYPES.test(t));
    const isPerson = types.includes("person");
    if (isOrg) {
      orgNames.push(...ldStrings(node.name), ...ldStrings(node.legalName), ...ldStrings(node.alternateName));
      for (const e of ldStrings(node.email)) emails.push(e);
      for (const t of ldStrings(node.telephone)) addPhone(t);
      for (const s of ldStrings(node.sameAs, "url").concat(ldStrings(node.sameAs))) {
        const social = socialProfile(s);
        if (social && !socials[social.kind]) socials[social.kind] = social.url;
      }
      if (!address) {
        const a = addressText(Array.isArray(node.address) ? node.address[0] : node.address);
        address = a.text;
        addrCountry = a.country;
        addrCity = a.city;
      }
      for (const key of ["founder", "founders", "employee", "employees", "member", "members", "ceo"] as const) {
        const value = node[key];
        const list = Array.isArray(value) ? value : value ? [value] : [];
        for (const p of list) {
          const name = cleanPersonName(typeof p === "string" ? p : ldStrings(p)[0]);
          const role =
            p && typeof p === "object" && typeof (p as Record<string, unknown>).jobTitle === "string"
              ? ((p as Record<string, unknown>).jobTitle as string)
              : key.startsWith("founder")
                ? "Founder"
                : key === "ceo"
                  ? "CEO"
                  : null;
          if (name && role) people.push({ name, role, sourceUrl: url, via: "json-ld" });
        }
      }
    }
    if (isPerson) {
      const name = cleanPersonName(ldStrings(node.name)[0]);
      const role = ldStrings(node.jobTitle)[0] ?? null;
      if (name && role) people.push({ name, role, sourceUrl: url, via: "json-ld" });
      for (const s of ldStrings(node.sameAs, "url").concat(ldStrings(node.sameAs))) {
        const profile = linkedinProfileUrl(s);
        if (profile && name) linkedinProfiles.push({ url: profile, text: name, at: -1 });
      }
    }
  }

  // A plain <address> block is the business's own published address.
  if (!address) {
    const m = /<address\b[^>]*>([\s\S]{5,600}?)<\/address\s*>/i.exec(html);
    if (m) {
      const plain = visibleLines(`<div>${m[1]}</div>`)
        .join(", ")
        .replace(/\s*,(?:\s*,)+\s*/g, ", ")
        .slice(0, 300);
      if (plain.length >= 8 && /\d|street|road|st\.|ave|suite|floor|tower|building|p\.?o\.? box/i.test(plain)) address = plain;
    }
  }

  people.push(...peopleFromLines(lines, url));

  const nameOffsets = new Map<string, number>();
  for (const p of people) {
    const at = body.indexOf(p.name);
    if (at >= 0 && !nameOffsets.has(p.name)) nameOffsets.set(p.name, at);
  }

  return {
    url,
    title: pageTitle(html),
    siteName: meta.get("og:site_name") ?? meta.get("application-name") ?? null,
    description: meta.get("description") ?? meta.get("og:description") ?? null,
    emails: rankEmails(emails, companyDomain),
    phones,
    whatsapp,
    socials,
    linkedinProfiles,
    address,
    country: addrCountry,
    city: addrCity,
    orgNames: [...new Set(orgNames.map((n) => n.trim()).filter(Boolean))].slice(0, 5),
    people,
    links: sameSite,
    lines,
    nameOffsets,
  };
}

/** Pages worth reading after the homepage, best first: contact, team/leadership, about. */
export function pickFollowUpPages(links: PageLink[], homeUrl: string, max: number): string[] {
  const home = new URL(homeUrl);
  const scored = new Map<string, number>();
  for (const link of links) {
    let u: URL;
    try {
      u = new URL(link.url);
    } catch {
      continue;
    }
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|mp3)$/i.test(u.pathname)) continue;
    u.hash = "";
    const path = u.pathname.toLowerCase();
    if (path === "/" || path === home.pathname.toLowerCase()) continue;
    const label = `${path} ${link.text.toLowerCase()}`;
    let score = 0;
    if (/contact|get-in-touch|reach-us|enquir|inquir|\bcontact us\b/.test(label)) score = 30;
    else if (/team|leadership|management|our-people|people|founder|board|meet-|who-we-are|agents|our-agents|staff/.test(label)) score = 25;
    else if (/about|company|our-story|story|who we are/.test(label)) score = 20;
    if (!score) continue;
    // Shorter paths are the main pages; deep links are usually blog posts.
    score -= Math.min(10, path.split("/").filter(Boolean).length * 2);
    if (/[?&](lang|page|p)=/.test(u.search)) score -= 5;
    const key = `${u.origin}${u.pathname}`;
    scored.set(key, Math.max(scored.get(key) ?? 0, score));
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([url]) => url);
}

/**
 * The profile link printed next to a person on a team page (their card's LinkedIn icon): the first
 * /in/ link after their name and before the next person's name, whose slug contains part of their name.
 */
export function profileNearName(name: string, facts: Pick<PageFacts, "linkedinProfiles" | "nameOffsets">): string | null {
  const at = facts.nameOffsets.get(name);
  if (at === undefined) return null;
  const parts = nameParts(name);
  if (!parts) return null;
  const nextName = Math.min(...[...facts.nameOffsets.values()].filter((o) => o > at), at + 2500);
  const near = facts.linkedinProfiles.find((p) => p.at > at && p.at < nextName);
  if (!near) return null;
  const slug = asciiFold(decodeURIComponent(near.url.split("/in/")[1] ?? ""));
  return (parts.last.length >= 3 && slug.includes(parts.last)) || (parts.first.length >= 3 && slug.includes(parts.first)) ? near.url : null;
}
