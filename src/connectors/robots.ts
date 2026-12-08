/**
 * robots.txt support (RFC 9309): user-agent groups, Allow/Disallow with `*` and `$`,
 * longest match wins, Allow wins a tie. Crawl-delay is honoured as a politeness hint.
 */

type Rule = { allow: boolean; pattern: string; regex: RegExp; length: number };

export type RobotsRules = {
  rules: Rule[];
  crawlDelaySeconds: number | null;
};

export const ALLOW_ALL: RobotsRules = { rules: [], crawlDelaySeconds: null };
export const DISALLOW_ALL: RobotsRules = {
  rules: [{ allow: false, pattern: "/", regex: /^\//, length: 1 }],
  crawlDelaySeconds: null,
};

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}${anchored ? "$" : ""}`);
}

/**
 * Picks the group for `productToken` (e.g. "MadvertLabsLeadPortal"), falling back to `*`.
 * Groups that name the same agent are merged, as the RFC requires.
 */
export function parseRobots(text: string, productToken: string): RobotsRules {
  const token = productToken.toLowerCase();
  type Group = { agents: string[]; rules: Rule[]; crawlDelay: number | null };
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;

    if (field === "allow" || field === "disallow") {
      if (!value) continue; // "Disallow:" with no path allows everything
      const pattern = value.startsWith("/") || value.startsWith("*") ? value : `/${value}`;
      current.rules.push({
        allow: field === "allow",
        pattern,
        regex: patternToRegex(pattern),
        length: pattern.replace(/\*/g, "").length,
      });
    } else if (field === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.crawlDelay = n;
    }
  }

  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && a === token));
  const chosen = specific.length > 0 ? specific : groups.filter((g) => g.agents.includes("*"));
  if (chosen.length === 0) return ALLOW_ALL;
  const delays = chosen.map((g) => g.crawlDelay).filter((d): d is number => d !== null);
  return {
    rules: chosen.flatMap((g) => g.rules),
    crawlDelaySeconds: delays.length ? Math.max(...delays) : null,
  };
}

/** `pathAndQuery` is e.g. "/alerts/feeds/123/456?x=1". */
export function isAllowed(robots: RobotsRules, pathAndQuery: string): boolean {
  const path = pathAndQuery || "/";
  if (path === "/robots.txt") return true;
  let best: Rule | null = null;
  for (const rule of robots.rules) {
    if (!rule.regex.test(path)) continue;
    if (!best || rule.length > best.length || (rule.length === best.length && rule.allow && !best.allow)) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}
