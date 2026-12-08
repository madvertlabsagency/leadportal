/**
 * Platforms whose terms forbid automated collection. Connectors never request these hosts, even via a
 * redirect: the portal only *links* to them (e.g. a LinkedIn search URL). People may still paste posts
 * they found there into Capture by hand.
 */
export const FORBIDDEN_HOSTS = [
  "linkedin.com",
  "lnkd.in",
  "facebook.com",
  "fb.com",
  "fb.me",
  "messenger.com",
  "instagram.com",
  "threads.net",
  "upwork.com",
  "x.com",
  "twitter.com",
  "t.co",
] as const;

/**
 * Job boards with no public search API whose terms bar bots (Indeed closed its publisher API to new
 * developers). The portal never fetches them either. Their public job posts are only *found* through
 * Claude's web search (Anthropic's search provider), and we keep the link and the quoted snippet.
 */
export const SEARCH_ONLY_HOSTS = [
  "indeed.com",
  "glassdoor.com",
  "glassdoor.co.uk",
  "glassdoor.ae",
  "ziprecruiter.com",
  "simplyhired.com",
  "monster.com",
  "bayt.com",
  "gulftalent.com",
  "naukrigulf.com",
  "laimoon.com",
  "reed.co.uk",
  "totaljobs.com",
  "cv-library.co.uk",
  "jobsite.co.uk",
] as const;

const matchesAny = (hostname: string, domains: readonly string[]) => {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
};

export function isForbiddenHost(hostname: string): boolean {
  return matchesAny(hostname, FORBIDDEN_HOSTS);
}

export function isSearchOnlyHost(hostname: string): boolean {
  return matchesAny(hostname, SEARCH_ONLY_HOSTS);
}

/** Hosts our own HTTP client must never request (forbidden platforms and search-only job boards). */
export function isNoFetchHost(hostname: string): boolean {
  return isForbiddenHost(hostname) || isSearchOnlyHost(hostname);
}

export function forbiddenHostMessage(hostname: string): string {
  if (!isForbiddenHost(hostname) && isSearchOnlyHost(hostname)) {
    return `${hostname} does not allow automated access, so the portal never fetches it. Its public job posts are found through the AI job board search instead.`;
  }
  return `${hostname} does not allow automated collection, so the portal never fetches it. Paste posts from there into Capture instead.`;
}

/** For zod refinements on user-entered feed URLs. */
export function isAllowedFeedUrl(url: string): boolean {
  try {
    return !isNoFetchHost(new URL(url).hostname);
  } catch {
    return false;
  }
}
