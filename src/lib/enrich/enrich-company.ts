import { linkedinPeopleSearchUrl } from "@/lib/leads/channels";
import { extractPageFacts, pickFollowUpPages, profileNearName, rankEmails, type PageFacts } from "./extract";
import {
  companyEmailPattern,
  decisionMakerRank,
  detectEmailPattern,
  guessEmail,
  matchLinkedinProfile,
  mergePeople,
  type EmailPattern,
  type FoundPerson,
} from "./people";
import type { EnrichmentSettings } from "./settings";
import { candidateDomains, isOwnSiteCandidate, siteMatchesCompany, sourceLooksLikeOwnSite } from "./website";

/**
 * Enriches one company from public sources only:
 *   1. find its website (known → lead's own source page → guessed domains → optional Claude web search),
 *   2. read the homepage plus contact / team / about pages (robots.txt honoured by the HTTP client),
 *   3. pull business email, phone, WhatsApp, address and social links,
 *   4. find decision makers (schema.org, team cards, optional Claude reading of team pages, optional search),
 *   5. LinkedIn: the exact profile only if the site links it, else a people-search URL;
 *      email: published addresses as "public", else one pattern guess labelled "guessed" / "mx_valid".
 * Network, DNS and AI are injected so the whole flow is unit-tested offline.
 */

export type CompanyToEnrich = {
  id: string;
  name: string;
  domain: string | null;
  website: string | null;
  country: string | null;
  city: string | null;
};

export type HttpLike = {
  get(url: string, options?: { headers?: Record<string, string>; maxBytes?: number }): Promise<{ url: string; status: number; headers: Headers; text: string }>;
};

export type PeopleAi = (input: { companyName: string; pages: { url: string; text: string }[] }) => Promise<FoundPerson[]>;

export type CompanySearch = (input: {
  companyName: string;
  country: string | null;
  city: string | null;
  website: string | null;
  need: { website: boolean; people: boolean };
}) => Promise<{ website: string | null; people: FoundPerson[]; searches: number }>;

export type EnrichDeps = {
  http: HttpLike;
  hostResolves: (host: string) => Promise<boolean>;
  mx: (domain: string) => Promise<"valid" | "none" | "unknown">;
  peopleAi?: PeopleAi | null;
  /** null when web search is off, over budget, or out of today's allowance. */
  search?: CompanySearch | null;
  settings: EnrichmentSettings;
  timeLeft: () => number;
};

export type CompanyField =
  | "email"
  | "phone"
  | "whatsapp"
  | "address"
  | "linkedin_url"
  | "x_url"
  | "instagram_url"
  | "facebook_url"
  | "description"
  | "country"
  | "city";

export type FieldValue = { value: string; url: string; source: string };

export type EmailStatus = "public" | "guessed" | "mx_valid";

export type EnrichedPerson = {
  name: string;
  role: string | null;
  rank: number;
  email: string | null;
  emailStatus: EmailStatus | null;
  linkedinUrl: string | null;
  linkedinConfidence: "exact" | "search" | null;
  sourceUrl: string;
  dataSource: string;
};

export type WebsiteVia = "known" | "source" | "guess" | "search";

export type EnrichResult = {
  status: "enriched" | "no_website" | "unreachable";
  website: string | null;
  domain: string | null;
  websiteVia: WebsiteVia | null;
  fields: Partial<Record<CompanyField, FieldValue>>;
  people: EnrichedPerson[];
  emailPattern: { pattern: EmailPattern; learnt: boolean } | null;
  mx: "valid" | "none" | "unknown" | null;
  pagesRead: string[];
  notes: string[];
  searches: number;
};

const HTML_ACCEPT = { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" };
const MIN_PAGE_MS = 3_500;

const hostOf = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};

const isContactPage = (url: string) => /contact|enquir|inquir|reach|touch/i.test(pathOf(url));
const isPeoplePage = (url: string) => /team|leadership|management|people|founder|about|board|who-we-are|story|agents|staff/i.test(pathOf(url));

export async function enrichCompany(company: CompanyToEnrich, hints: { sourceUrl: string | null }, deps: EnrichDeps): Promise<EnrichResult> {
  const notes: string[] = [];
  const pagesRead: string[] = [];
  let searches = 0;
  let searchUsed = false;
  let searchPeople: FoundPerson[] = [];

  const fetchPage = async (url: string): Promise<{ url: string; html: string } | null> => {
    if (deps.timeLeft() < MIN_PAGE_MS) return null;
    try {
      const res = await deps.http.get(url, { headers: HTML_ACCEPT, maxBytes: 1_500_000 });
      if (res.status >= 400) {
        notes.push(`${pathOf(url)}: HTTP ${res.status}`);
        return null;
      }
      const type = res.headers.get("content-type") ?? "";
      if (type && !/html|xml/i.test(type)) return null;
      return { url: res.url || url, html: res.text };
    } catch (err) {
      notes.push(`${url.replace(/^https?:\/\//, "").slice(0, 60)}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
      return null;
    }
  };

  /** Fetches a homepage (https, then http) and checks it belongs to the company. */
  const tryHome = async (base: string, check: "none" | "strict" | "relaxed") => {
    const host = hostOf(base);
    // A site named in the post is trusted (it may live on a site builder); discovered ones must look like a company's own.
    if (check !== "none" && !isOwnSiteCandidate(host)) return null;
    let page: { url: string; html: string } | null = null;
    // Some sites only answer on www, or only over plain http.
    for (const url of [`https://${host}/`, `https://www.${host}/`, `http://${host}/`]) {
      page = await fetchPage(url);
      if (page || deps.timeLeft() < MIN_PAGE_MS) break;
    }
    if (!page) return null;
    if (check !== "none") {
      const facts = extractPageFacts(page, hostOf(page.url), company.country);
      const verdict = siteMatchesCompany(
        company.name,
        { host: hostOf(page.url), title: facts.title, siteName: facts.siteName, orgNames: facts.orgNames, text: facts.lines.join(" ") },
        { relaxed: check === "relaxed" },
      );
      if (!verdict.match) {
        notes.push(`${host}: ${verdict.why}`);
        return null;
      }
      return { page, facts };
    }
    return { page, facts: extractPageFacts(page, hostOf(page.url), company.country) };
  };

  const runSearch = async (need: { website: boolean; people: boolean }, website: string | null) => {
    if (searchUsed || !deps.search || !deps.settings.web_search || deps.timeLeft() < 15_000) return null;
    searchUsed = true;
    try {
      const found = await deps.search({ companyName: company.name, country: company.country, city: company.city, website, need });
      searches += found.searches;
      searchPeople = found.people;
      return found;
    } catch (err) {
      notes.push(`web search: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
      return null;
    }
  };

  // 1. Website.
  let home: { page: { url: string; html: string }; facts: PageFacts } | null = null;
  let via: WebsiteVia | null = null;
  const known = company.website ?? (company.domain ? `https://${company.domain}` : null);
  if (known) {
    home = await tryHome(known, "none");
    via = "known";
    if (!home) {
      return finish({ status: "unreachable", website: known, domain: company.domain ?? hostOf(known), via, facts: [], notes, pagesRead, searches, companyName: company.name });
    }
  }
  if (!home) {
    const fromSource = sourceLooksLikeOwnSite(hints.sourceUrl, company.name);
    if (fromSource) {
      home = await tryHome(fromSource, "strict");
      if (home) via = "source";
    }
  }
  if (!home) {
    for (const domain of candidateDomains(company.name, company.country)) {
      if (deps.timeLeft() < MIN_PAGE_MS * 2) break;
      if (!(await deps.hostResolves(domain)) && !(await deps.hostResolves(`www.${domain}`))) continue;
      home = await tryHome(`https://${domain}`, "strict");
      if (home) {
        via = "guess";
        break;
      }
    }
  }
  if (!home) {
    const found = await runSearch({ website: true, people: true }, null);
    if (found?.website) {
      home = await tryHome(found.website, "relaxed");
      if (home) via = "search";
    }
  }
  if (!home) {
    notes.push("no website found");
    return finish({ status: "no_website", website: null, domain: null, via: null, facts: [], notes, pagesRead, searches, people: searchPeople, companyName: company.name });
  }

  // 2. Contact / team / about pages.
  const domain = hostOf(home.page.url);
  const website = `https://${new URL(home.page.url).hostname.toLowerCase()}`;
  pagesRead.push(home.page.url);
  const facts: PageFacts[] = [home.facts];
  let followUps = pickFollowUpPages(home.facts.links, home.page.url, deps.settings.max_pages_per_site - 1);
  const guessedPaths = followUps.length === 0;
  if (guessedPaths) {
    // Menus built by JavaScript hide their links: try the usual paths ("/contact-us" only if "/contact" failed).
    followUps = ["/contact", "/contact-us", "/about", "/about-us"].map((p) => new URL(p, home.page.url).toString());
  }
  const gotKind = new Set<string>();
  for (const url of followUps.slice(0, Math.max(0, deps.settings.max_pages_per_site - 1))) {
    const kind = isContactPage(url) ? "contact" : "about";
    if (guessedPaths && gotKind.has(kind)) continue;
    const page = await fetchPage(url);
    if (!page || hostOf(page.url) !== domain) continue;
    gotKind.add(kind);
    pagesRead.push(page.url);
    facts.push(extractPageFacts(page, domain, company.country));
  }

  // 3. People: schema.org + team cards, then Claude on the team/about pages, then a web search.
  const found: FoundPerson[] = facts.flatMap((f) => f.people);
  if (deps.peopleAi && deps.settings.ai_people && deps.timeLeft() > 8_000) {
    const pages = facts
      .filter((f) => isPeoplePage(f.url) || f === home.facts)
      .filter((f) => f.lines.some((l) => /founder|owner|ceo|director|managing|partner|president|principal|head of|chief/i.test(l)))
      .slice(0, 2)
      .map((f) => ({ url: f.url, text: f.lines.join("\n").slice(0, 7000) }));
    if (pages.length) {
      try {
        const aiPeople = await deps.peopleAi({ companyName: company.name, pages });
        found.push(...aiPeople);
      } catch (err) {
        notes.push(`AI people reader: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
      }
    }
  }
  if (mergePeople(found).length === 0) await runSearch({ website: false, people: true }, website);
  found.push(...searchPeople);

  const mx = await deps.mx(domain).catch(() => "unknown" as const);
  return finish({ status: "enriched", website, domain, via, facts, notes, pagesRead, searches, people: found, mx, companyName: company.name, guess: deps.settings.guess_emails });
}

function finish(input: {
  status: EnrichResult["status"];
  website: string | null;
  domain: string | null;
  via: WebsiteVia | null;
  facts: PageFacts[];
  notes: string[];
  pagesRead: string[];
  searches: number;
  people?: FoundPerson[];
  mx?: "valid" | "none" | "unknown";
  companyName?: string;
  guess?: boolean;
}): EnrichResult {
  const { facts, domain } = input;
  // Contact pages first: their details are the ones the company wants used.
  const ordered = [...facts].sort((a, b) => Number(isContactPage(b.url)) - Number(isContactPage(a.url)));
  const fields: EnrichResult["fields"] = {};
  const set = (field: CompanyField, value: string | null | undefined, url: string) => {
    if (value && !fields[field]) fields[field] = { value, url, source: "company website" };
  };

  const allEmails = domain ? rankEmails(ordered.flatMap((f) => f.emails), domain) : [];
  const emailPage = (email: string) => ordered.find((f) => f.emails.includes(email))?.url ?? ordered[0]?.url ?? "";

  const people = mergePeople(input.people ?? []);
  const personal = new Map<string, string>();
  for (const p of people) {
    const own = allEmails.find((e) => detectEmailPattern(e, p.name) !== null);
    if (own) personal.set(p.name, own);
  }
  const companyEmail = allEmails.find((e) => ![...personal.values()].includes(e)) ?? allEmails[0];
  if (companyEmail) set("email", companyEmail, emailPage(companyEmail));

  for (const f of ordered) {
    set("phone", f.phones[0], f.url);
    set("whatsapp", f.whatsapp[0], f.url);
    set("address", f.address, f.url);
    set("country", f.country, f.url);
    set("city", f.city, f.url);
  }
  // Social links: the homepage footer is the canonical place.
  for (const f of facts) {
    set("linkedin_url", f.socials.linkedin, f.url);
    set("x_url", f.socials.x, f.url);
    set("instagram_url", f.socials.instagram, f.url);
    set("facebook_url", f.socials.facebook, f.url);
  }
  const description = facts[0]?.description;
  if (description && description.length >= 20) set("description", description.slice(0, 300), facts[0].url);

  const pattern = people.length ? companyEmailPattern([...personal.entries()].map(([name, email]) => ({ name, email }))) : null;
  const profiles = facts.flatMap((f) => f.linkedinProfiles);

  const enriched: EnrichedPerson[] = people.map((p) => {
    const sourceFacts = facts.find((f) => f.url === p.sourceUrl);
    const exact = matchLinkedinProfile(p.name, profiles) ?? (sourceFacts ? profileNearName(p.name, sourceFacts) : null);
    const published = personal.get(p.name) ?? null;
    let email = published;
    let emailStatus: EmailStatus | null = published ? "public" : null;
    if (!email && input.guess && domain && pattern && input.mx !== "none") {
      email = guessEmail(p.name, domain, pattern.pattern);
      if (email) emailStatus = input.mx === "valid" ? "mx_valid" : "guessed";
    }
    const search = linkedinPeopleSearchUrl(p.name, input.companyName ?? null);
    return {
      name: p.name,
      role: p.role,
      rank: decisionMakerRank(p.role) ?? 9,
      email,
      emailStatus,
      linkedinUrl: exact ?? search,
      linkedinConfidence: exact ? "exact" : search ? "search" : null,
      sourceUrl: p.sourceUrl,
      dataSource: p.via === "search" ? "public press (found by web search)" : `company website (${pathOf(p.sourceUrl)})`,
    };
  });

  return {
    status: input.status,
    website: input.website,
    domain,
    websiteVia: input.via,
    fields,
    people: enriched,
    emailPattern: pattern,
    mx: input.mx ?? null,
    pagesRead: input.pagesRead,
    notes: input.notes.slice(0, 12),
    searches: input.searches,
  };
}
