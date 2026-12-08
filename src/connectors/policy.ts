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

export function isForbiddenHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return FORBIDDEN_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function forbiddenHostMessage(hostname: string): string {
  return `${hostname} does not allow automated collection, so the portal never fetches it. Paste posts from there into Capture instead.`;
}

/** For zod refinements on user-entered feed URLs. */
export function isAllowedFeedUrl(url: string): boolean {
  try {
    return !isForbiddenHost(new URL(url).hostname);
  } catch {
    return false;
  }
}
