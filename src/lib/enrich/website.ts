import { isNoFetchHost } from "@/connectors/policy";
import { asciiFold } from "./people";

/**
 * Finding a company's own website for free: guess likely domains from its name and country, then
 * accept one only when the homepage really is that company (its title, site name or schema.org name
 * matches) and isn't a parked or for-sale page.
 */

const LEGAL_WORDS = new Set([
  "llc", "l.l.c", "l.l.c.", "ltd", "ltd.", "limited", "inc", "inc.", "incorporated", "corp", "corp.", "corporation", "co", "co.",
  "company", "plc", "pvt", "private", "pte", "gmbh", "fz", "fze", "fzco", "fz-llc", "fzllc", "dmcc", "est", "est.", "establishment",
  "the", "and", "&", "of", "llp", "lp", "sole", "proprietorship", "wll", "w.l.l", "w.l.l.", "spc", "saoc", "jsc",
]);
/** Words a company often leaves out of its domain. */
const OPTIONAL_WORDS = new Set(["group", "holding", "holdings", "international", "intl", "global", "trading", "services", "solutions", "uae", "dubai", "usa", "uk"]);

/** Name words usable in a domain: "Acme Realty L.L.C." → ["acme", "realty"]. */
export function companyNameWords(name: string): string[] {
  return name
    .replace(/\([^)]*\)/g, " ")
    .split(/[\s/,]+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w && !LEGAL_WORDS.has(w))
    .map((w) => asciiFold(w.replace(/&/g, "and")))
    .filter(Boolean);
}

const TLDS: Record<string, string[]> = {
  AE: ["ae", "com"],
  SA: ["sa", "com.sa", "com"],
  QA: ["qa", "com.qa", "com"],
  KW: ["com.kw", "com"],
  BH: ["bh", "com.bh", "com"],
  OM: ["om", "com.om", "com"],
  GB: ["co.uk", "uk", "com"],
  US: ["com", "us", "co"],
  CA: ["ca", "com"],
  AU: ["com.au", "com"],
  IN: ["in", "co.in", "com"],
  PK: ["pk", "com.pk", "com"],
};

/** Likely domains for a company, best first (at most `max`). */
export function candidateDomains(name: string, country: string | null, max = 6): string[] {
  const words = companyNameWords(name);
  if (words.length === 0) return [];
  const core = words.filter((w) => !OPTIONAL_WORDS.has(w));
  const stems = new Set<string>();
  const joined = words.join("");
  const coreJoined = core.join("");
  if (joined.length >= 3 && joined.length <= 40) stems.add(joined);
  if (words.length > 1 && words.join("-").length <= 45) stems.add(words.join("-"));
  if (coreJoined && coreJoined !== joined && coreJoined.length >= 4) stems.add(coreJoined);
  const tlds = TLDS[country?.toUpperCase() ?? ""] ?? ["com"];
  const out: string[] = [];
  // Every stem on the first TLD, then the rest: the country's own TLD is the best bet.
  for (const tld of tlds) for (const stem of stems) out.push(`${stem}.${tld}`);
  return [...new Set(out)].filter((d) => !isNoFetchHost(d)).slice(0, max);
}

const PARKED =
  /domain (name )?(is |may be )?for sale|buy this domain|this domain (is|has been) (parked|registered)|parked free|domain parking|hugedomains|sedoparking|afternic|dan\.com|undeveloped\.com|is for sale!?|account (has been )?suspended|default web site page|apache2? (ubuntu |debian )?default page|welcome to nginx|it works!|index of \/|this site can.t be reached|website coming soon|under construction|future home of/i;

export function looksParked(title: string | null, text: string): boolean {
  return PARKED.test(`${title ?? ""}\n${text.slice(0, 3000)}`);
}

const squash = (s: string) => asciiFold(s.replace(/&/g, "and"));

/**
 * Does this homepage belong to the company? Strong evidence: the title, site name or schema.org
 * name contains the company name. Weak evidence (the page text mentions it) only counts when the
 * domain itself is the company name.
 */
export function siteMatchesCompany(
  companyName: string,
  page: { host: string; title: string | null; siteName: string | null; orgNames: string[]; text: string },
  options: { relaxed?: boolean } = {},
): { match: boolean; why: string } {
  const words = companyNameWords(companyName);
  const core = words.filter((w) => !OPTIONAL_WORDS.has(w));
  const needle = squash((core.length ? core : words).join(""));
  if (needle.length < 3) return { match: false, why: "name too short to check" };
  if (looksParked(page.title, page.text)) return { match: false, why: "parked or placeholder page" };

  const strong = [page.title ?? "", page.siteName ?? "", ...page.orgNames].map(squash).join("|");
  if (strong.includes(needle)) return { match: true, why: "site name matches" };
  // Multi-word names written with other words in between ("Acme | Luxury Realty").
  if (core.length > 1 && core.every((w) => w.length >= 3 && strong.includes(w))) return { match: true, why: "site name matches" };

  const label = squash(page.host.replace(/^www\./, "").split(".")[0] ?? "");
  const textHead = squash(page.text.slice(0, 5000));
  if ((label === needle || label === squash(words.join(""))) && textHead.includes(needle)) return { match: true, why: "domain and page text match" };
  // A site a web search named as the official one only has to mention the company.
  if (options.relaxed && textHead.includes(needle)) return { match: true, why: "search result and page text match" };
  return { match: false, why: "the page doesn't name the company" };
}

/** Directories, marketplaces and social sites are never a company's own website. */
const NOT_OWN_SITE =
  /(^|\.)(facebook|fb|instagram|linkedin|x|twitter|youtube|tiktok|pinterest|reddit|medium|wa|whatsapp|t|bit|linktr|linktree|google|goo|bing|yelp|yellowpages|yellow|tripadvisor|trustpilot|crunchbase|bloomberg|zoominfo|apollo|rocketreach|dnb|opencorporates|wikipedia|houzz|zillow|realtor|redfin|bayut|propertyfinder|dubizzle|rightmove|zoopla|angi|angieslist|homeadvisor|thumbtack|bark|clutch|upwork|fiverr|indeed|glassdoor|bayt|gulftalent|amazon|ebay|etsy|shopify|wix|wixsite|squarespace|godaddysites|blogspot|wordpress|weebly|carrd|sites|business\.site|hotfrog|cylex|connect\.ae|dubaibizdirectory|2gis|foursquare|mapquest|apple|waze)\.[a-z.]+$/i;

export function isOwnSiteCandidate(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return h.includes(".") && !isNoFetchHost(h) && !NOT_OWN_SITE.test(h) && !/\.(gov|edu|mil)(\.[a-z]{2})?$/.test(h);
}

/**
 * Could the page a lead came from be the company's own site? Only when its domain looks like the
 * company name (an article *about* the company on a news site must not count).
 */
export function sourceLooksLikeOwnSite(sourceUrl: string | null, companyName: string): string | null {
  if (!sourceUrl) return null;
  try {
    const u = new URL(sourceUrl);
    if (!isOwnSiteCandidate(u.hostname)) return null;
    const label = squash(u.hostname.replace(/^www\./, "").split(".")[0] ?? "");
    const words = companyNameWords(companyName);
    const needle = squash(words.filter((w) => !OPTIONAL_WORDS.has(w)).join("")) || squash(words.join(""));
    return label.length >= 4 && needle.length >= 4 && (label === needle || label === squash(words.join("")) || (label.includes(needle) && needle.length >= 6))
      ? `https://${u.hostname.toLowerCase()}`
      : null;
  } catch {
    return null;
  }
}
