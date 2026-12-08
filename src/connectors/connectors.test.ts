import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseFeed, FeedParseError } from "./feed-parser";
import { googleAlertsConnector, isGoogleAlertsFeed, unwrapGoogleRedirect } from "./google-alerts";
import { ForbiddenHostError, HttpError, PoliteHttp, retryAfterMs } from "./http";
import { isAllowedFeedUrl, isForbiddenHost } from "./policy";
import { mapRedditPost, redditConnector, redditUserAgent } from "./reddit";
import { notReadyReason } from "./registry";
import { isAllowed, parseRobots } from "./robots";
import { feedsConfigSchema, rssConnector } from "./rss";
import { cleanBody, decodeEntities, parseDate, stripHtml, truncate } from "./text";
import { ConnectorConfigError, type ConnectorContext } from "./types";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-08T12:00:00Z");

type Route = (init: RequestInit) => Response | Promise<Response>;

/** A fetch stand-in: maps exact URLs to responses and records every call. */
function fakeFetch(routes: Record<string, Route | Route[]>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const counters = new Map<string, number>();
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes[url];
    if (!route) return new Response("not found", { status: 404 });
    if (Array.isArray(route)) {
      const n = counters.get(url) ?? 0;
      counters.set(url, n + 1);
      return route[Math.min(n, route.length - 1)](init);
    }
    return route(init);
  }) as typeof fetch;
  return { impl, calls };
}

function ctxWith(http: PoliteHttp, env: Record<string, string> = {}): ConnectorContext & { logs: string[] } {
  const logs: string[] = [];
  return { http, now: NOW, env, logs, log: (level, message) => logs.push(`${level}: ${message}`) };
}

const noSleep = { sleep: async () => {}, minIntervalMs: 0 };

describe("text helpers", () => {
  it("strips tags and decodes double-encoded HTML", () => {
    expect(stripHtml("&lt;p&gt;Hello &lt;b&gt;solar&lt;/b&gt; &amp;amp; ads&lt;/p&gt;")).toBe("Hello solar & ads");
    expect(stripHtml("<script>alert(1)</script><p>One</p><p>Two</p>")).toBe("One\nTwo");
    expect(decodeEntities("&#x1F600; &#39;quoted&#39; &unknown;")).toBe("😀 'quoted' &unknown;");
  });
  it("truncates on a word boundary", () => {
    expect(truncate("one two three four five", 12)).toBe("one two…");
    expect(cleanBody("x".repeat(10), 20)).toBe("x".repeat(10));
  });
  it("parses dates and rejects nonsense", () => {
    expect(parseDate("Mon, 07 Dec 2026 15:04:00 GMT", NOW)?.toISOString()).toBe("2026-12-07T15:04:00.000Z");
    expect(parseDate(1796710800, NOW)?.toISOString()).toBe("2026-12-08T06:20:00.000Z");
    expect(parseDate("2030-01-01", NOW)).toBeNull();
    expect(parseDate("not a date", NOW)).toBeNull();
  });
});

describe("robots.txt", () => {
  const robots = `
User-agent: *
Disallow: /private/
Allow: /private/public-feed$
Disallow: /*.pdf$
Crawl-delay: 2

User-agent: MadvertLabsLeadPortal
Disallow: /no-madvert/

User-agent: OtherBot
Disallow: /
`;
  it("uses our own group when one exists", () => {
    const rules = parseRobots(robots, "MadvertLabsLeadPortal");
    expect(isAllowed(rules, "/no-madvert/page")).toBe(false);
    expect(isAllowed(rules, "/private/x")).toBe(true); // only our group applies
  });
  it("falls back to * with longest-match and $ anchors", () => {
    const rules = parseRobots(robots, "SomeoneElse");
    expect(isAllowed(rules, "/private/x")).toBe(false);
    expect(isAllowed(rules, "/private/public-feed")).toBe(true);
    expect(isAllowed(rules, "/private/public-feed/2")).toBe(false);
    expect(isAllowed(rules, "/docs/a.pdf")).toBe(false);
    expect(isAllowed(rules, "/docs/a.pdf?x=1")).toBe(true);
    expect(rules.crawlDelaySeconds).toBe(2);
  });
  it("treats an empty Disallow as allow-all and always allows /robots.txt", () => {
    const rules = parseRobots("User-agent: *\nDisallow:\n", "MadvertLabsLeadPortal");
    expect(isAllowed(rules, "/anything")).toBe(true);
    expect(isAllowed(parseRobots("User-agent: *\nDisallow: /", "x"), "/robots.txt")).toBe(true);
  });
});

describe("feed parser", () => {
  it("reads RSS 2.0 with HTML descriptions", () => {
    const feed = parseFeed(fixture("rss2.xml"), NOW);
    expect(feed.format).toBe("rss");
    expect(feed.items).toHaveLength(3);
    expect(feed.items[0]).toMatchObject({
      id: "post-101",
      title: "Need a Meta ads agency for our solar company in Texas",
      author: "SunPeak Solar",
      link: "https://forum.example.com/t/need-meta-ads-agency?utm_source=rss&utm_medium=feed",
    });
    expect(feed.items[0].body).toBe(
      "We are a residential solar installer in Austin. Our cost per lead is over $180 & we need someone to run Facebook ads.",
    );
    expect(feed.items[1].title).toBe("Old post about panels");
  });
  it("reads Atom, ignores DOCTYPE entities and picks the alternate link", () => {
    const feed = parseFeed(fixture("atom.xml"), NOW);
    expect(feed.format).toBe("atom");
    expect(feed.items[0]).toMatchObject({
      title: "Brokerage hiring a performance marketer",
      link: "https://dubaipros.example.com/jobs/7",
      author: "Gulf Homes Realty",
    });
    expect(feed.items[0].body).toContain("Off-plan specialists in Dubai Marina");
    expect(feed.items[0].body).not.toContain("passwd");
    expect(feed.items[1].publishedAt?.toISOString()).toBe("2026-12-07T12:00:00.000Z");
  });
  it("explains web pages and junk", () => {
    expect(() => parseFeed("<!doctype html><html></html>")).toThrow(/web page/);
    expect(() => parseFeed("{}")).toThrow(FeedParseError);
  });
});

describe("Google Alerts", () => {
  it("recognises alert feed URLs and unwraps redirect links", () => {
    expect(isGoogleAlertsFeed("https://www.google.com/alerts/feeds/0000/1234")).toBe(true);
    expect(isGoogleAlertsFeed("https://evil.example.com/alerts/feeds/1")).toBe(false);
    expect(unwrapGoogleRedirect("https://www.google.com/url?rct=j&sa=t&url=https://blog.example.ae/x&ct=ga")).toBe(
      "https://blog.example.ae/x",
    );
    expect(unwrapGoogleRedirect("https://blog.example.ae/y")).toBe("https://blog.example.ae/y");
  });

  it("collects entries with the real article URL (robots.txt checked first)", async () => {
    const feedUrl = "https://www.google.com/alerts/feeds/00000000000000000000/1234567890";
    const { impl, calls } = fakeFetch({
      "https://www.google.com/robots.txt": () => new Response("User-agent: *\nDisallow: /search\n"),
      [feedUrl]: () => new Response(fixture("google-alerts.xml")),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    const config = googleAlertsConnector.configSchema.parse({ feeds: [{ url: feedUrl, icp: "interior-design-uae" }] });
    const signals = await googleAlertsConnector.fetch(config, ctxWith(http));
    expect(calls.map((c) => c.url)).toEqual(["https://www.google.com/robots.txt", feedUrl]);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      sourceKind: "google_alerts",
      url: "https://blog.example.ae/fitout-marketing",
      title: "Fit-out firm in Dubai is looking for a marketing agency",
      author: null,
      extra: { icp_hint: "interior-design-uae" },
    });
  });

  it("refuses to fetch when robots.txt disallows the feed", async () => {
    const feedUrl = "https://www.google.com/alerts/feeds/1/2";
    const { impl, calls } = fakeFetch({
      "https://www.google.com/robots.txt": () => new Response("User-agent: *\nDisallow: /alerts/\n"),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    const config = googleAlertsConnector.configSchema.parse({ feeds: [{ url: feedUrl }] });
    await expect(googleAlertsConnector.fetch(config, ctxWith(http))).rejects.toThrow(/robots\.txt does not allow/);
    expect(calls).toHaveLength(1);
  });

  it("rejects non-alert URLs in its config", () => {
    expect(googleAlertsConnector.configSchema.safeParse({ feeds: [{ url: "https://example.com/feed" }] }).success).toBe(false);
  });
});

describe("RSS connector", () => {
  it("skips items older than max_age_days and items without links; one failing feed does not fail the run", async () => {
    const good = "https://forum.example.com/feed.xml";
    const bad = "https://down.example.com/feed.xml";
    const { impl } = fakeFetch({
      "https://forum.example.com/robots.txt": () => new Response("", { status: 404 }),
      "https://down.example.com/robots.txt": () => new Response("", { status: 404 }),
      [good]: () => new Response(fixture("rss2.xml")),
      [bad]: () => new Response("gone", { status: 410 }),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    const ctx = ctxWith(http);
    const config = rssConnector.configSchema.parse({ feeds: [{ url: good, label: "Forum" }, { url: bad }] });
    const signals = await rssConnector.fetch(config, ctx);
    expect(signals.map((s) => s.externalId)).toEqual(["post-101"]);
    expect(ctx.logs.some((l) => l.startsWith("error: down.example.com: down.example.com returned HTTP 410"))).toBe(true);
  });

  it("asks for a feed when none are configured", async () => {
    const http = new PoliteHttp({ fetchImpl: fakeFetch({}).impl, ...noSleep });
    await expect(rssConnector.fetch(rssConnector.configSchema.parse({}), ctxWith(http))).rejects.toBeInstanceOf(
      ConnectorConfigError,
    );
  });
});

describe("Reddit (official API)", () => {
  const listing = JSON.parse(fixture("reddit-new.json")) as { data: { children: { data: unknown }[] } };

  it("keeps hiring posts and drops [For Hire], stickies and empty deleted posts", () => {
    const posts = listing.data.children.map((c) => c.data as Parameters<typeof mapRedditPost>[0]);
    const kept = posts.map((p) => mapRedditPost(p, { forhire_hiring_only: true }, NOW)).filter(Boolean);
    expect(kept.map((s) => s!.externalId)).toEqual(["t3_a1", "t3_a4"]);
    expect(kept[0]).toMatchObject({
      url: "https://www.reddit.com/r/forhire/comments/a1/hiring_media_buyer/",
      author: "u/sunwise_ops",
      authorUrl: "https://www.reddit.com/user/sunwise_ops",
      extra: { subreddit: "forhire" },
    });
    expect(kept[1]!.author).toBeNull();
  });

  it("refuses to run without approved credentials", async () => {
    const http = new PoliteHttp({ fetchImpl: fakeFetch({}).impl, ...noSleep });
    const config = redditConnector.configSchema.parse({ subreddits: ["solar"] });
    await expect(redditConnector.fetch(config, ctxWith(http))).rejects.toThrow(/approved Reddit app/);
  });

  it("uses OAuth against oauth.reddit.com with Reddit's User-Agent format", async () => {
    const { impl, calls } = fakeFetch({
      "https://www.reddit.com/api/v1/access_token": () => Response.json({ access_token: "token-1234567890", expires_in: 3600 }),
      "https://oauth.reddit.com/r/forhire/new?limit=25&raw_json=1": () =>
        new Response(fixture("reddit-new.json"), { headers: { "x-ratelimit-remaining": "95" } }),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    const config = redditConnector.configSchema.parse({ subreddits: ["forhire"] });
    const signals = await redditConnector.fetch(
      config,
      ctxWith(http, { REDDIT_CLIENT_ID: "id", REDDIT_CLIENT_SECRET: "secret", REDDIT_USERNAME: "madvert_labs" }),
    );
    expect(signals).toHaveLength(2);
    expect(calls.every((c) => !c.url.endsWith("/robots.txt"))).toBe(true);
    const headers = calls[1].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer token-1234567890");
    expect(headers["User-Agent"]).toBe("web:madvert-lead-portal:v1.0 (by /u/madvert_labs)");
    expect(redditUserAgent(undefined)).toBe("web:madvert-lead-portal:v1.0");
  });
});

describe("PoliteHttp", () => {
  it("retries 503 with back-off, honours Retry-After and sends our User-Agent", async () => {
    const sleeps: number[] = [];
    const url = "https://api.example.com/feed";
    const { impl, calls } = fakeFetch({
      "https://api.example.com/robots.txt": () => new Response("", { status: 404 }),
      [url]: [
        () => new Response("busy", { status: 503 }),
        () => new Response("slow down", { status: 429, headers: { "retry-after": "3" } }),
        () => new Response("ok"),
      ],
    });
    const http = new PoliteHttp({
      fetchImpl: impl,
      minIntervalMs: 0,
      retries: 2,
      random: () => 0.5,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      userAgent: "MadvertLabsLeadPortal/1.0 (+test)",
    });
    const res = await http.get(url);
    expect(res.text).toBe("ok");
    expect(sleeps).toEqual([500, 3000]);
    expect((calls[1].init.headers as Record<string, string>)["User-Agent"]).toBe("MadvertLabsLeadPortal/1.0 (+test)");
  });

  it("gives up after the retry budget with a readable error", async () => {
    const url = "https://flaky.example.com/x";
    const { impl } = fakeFetch({
      "https://flaky.example.com/robots.txt": () => new Response("", { status: 404 }),
      [url]: () => {
        throw new TypeError("fetch failed");
      },
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep, retries: 1 });
    await expect(http.get(url)).rejects.toThrow(HttpError);
    await expect(http.get(url)).rejects.toThrow(/Could not reach flaky\.example\.com/);
  });

  it("treats an unreachable robots.txt (5xx) as disallowed", async () => {
    const { impl } = fakeFetch({
      "https://down.example.com/robots.txt": () => new Response("err", { status: 500 }),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep, retries: 0 });
    await expect(http.get("https://down.example.com/feed")).rejects.toThrow(/robots\.txt does not allow/);
  });

  it("refuses oversized responses and non-http schemes", async () => {
    const url = "https://big.example.com/huge";
    const { impl } = fakeFetch({
      "https://big.example.com/robots.txt": () => new Response("", { status: 404 }),
      [url]: () => new Response("x".repeat(2000)),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    await expect(http.request(url, { maxBytes: 1000 })).rejects.toThrow(/too large/);
    await expect(http.get("file:///etc/passwd")).rejects.toThrow(/Unsupported URL scheme/);
  });

  it("never requests LinkedIn, Facebook, Instagram, Upwork or X, not even its robots.txt", async () => {
    const { impl, calls } = fakeFetch({});
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    for (const url of [
      "https://www.linkedin.com/feed/",
      "https://m.facebook.com/groups/x",
      "https://instagram.com/p/abc",
      "https://www.upwork.com/jobs/rss",
      "https://x.com/search?q=solar",
      "https://LNKD.IN/abc",
    ]) {
      await expect(http.get(url)).rejects.toThrow(ForbiddenHostError);
    }
    expect(calls).toHaveLength(0);
  });

  it("checks every redirect hop against robots.txt and the host policy", async () => {
    const { impl, calls } = fakeFetch({
      "https://a.example.com/robots.txt": () => new Response("", { status: 404 }),
      "https://a.example.com/feed": () => new Response("", { status: 301, headers: { location: "https://b.example.com/rss" } }),
      "https://b.example.com/robots.txt": () => new Response("User-agent: *\nDisallow: /rss", { status: 200 }),
      "https://a.example.com/to-linkedin": () => new Response("", { status: 302, headers: { location: "https://www.linkedin.com/x" } }),
      "https://a.example.com/ok": () => new Response("", { status: 302, headers: { location: "/final" } }),
      "https://a.example.com/final": () => new Response("<rss/>"),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    await expect(http.get("https://a.example.com/feed")).rejects.toThrow(/robots\.txt does not allow/);
    await expect(http.get("https://a.example.com/to-linkedin")).rejects.toThrow(ForbiddenHostError);
    const res = await http.get("https://a.example.com/ok");
    expect(res.text).toBe("<rss/>");
    expect(res.url).toBe("https://a.example.com/final");
    expect(calls.some((c) => new URL(c.url).hostname.endsWith("linkedin.com"))).toBe(false);
    expect(calls.every((c) => c.init.redirect === "manual")).toBe(true);
  });

  it("follows a redirected robots.txt (RFC 9309)", async () => {
    const { impl } = fakeFetch({
      "https://example.org/robots.txt": () => new Response("", { status: 301, headers: { location: "https://www.example.org/robots.txt" } }),
      "https://www.example.org/robots.txt": () => new Response("User-agent: MadvertLabsLeadPortal\nDisallow: /private"),
    });
    const http = new PoliteHttp({ fetchImpl: impl, ...noSleep });
    const rules = await http.robotsFor("https://example.org");
    expect(isAllowed(rules, "/private/feed")).toBe(false);
    expect(isAllowed(rules, "/feed")).toBe(true);
  });

  it("host policy matches subdomains only, and feed settings reject forbidden sites", () => {
    expect(isForbiddenHost("business.linkedin.com")).toBe(true);
    expect(isForbiddenHost("notlinkedin.com")).toBe(false);
    expect(isForbiddenHost("t.co")).toBe(true);
    expect(isForbiddenHost("www.reddit.com")).toBe(false);
    expect(isAllowedFeedUrl("https://www.facebook.com/feeds/page.php")).toBe(false);
    expect(isAllowedFeedUrl("https://news.example.com/rss")).toBe(true);
    const bad = feedsConfigSchema.safeParse({ feeds: [{ url: "https://www.upwork.com/ab/feed/jobs/rss" }] });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toMatch(/doesn't allow automated collection/);
  });

  it("parses Retry-After seconds and dates", () => {
    expect(retryAfterMs("5")).toBe(5000);
    expect(retryAfterMs("999")).toBe(60_000);
    expect(retryAfterMs(new Date(Date.now() + 2000).toUTCString())).toBeGreaterThan(0);
    expect(retryAfterMs(null)).toBeNull();
  });
});

describe("setup checks", () => {
  const feed = { feeds: [{ url: "https://news.example.com/rss" }] };

  it("says what is missing before a source can run", () => {
    expect(notReadyReason("rss", { feeds: [] }, {})).toMatch(/No feeds yet/);
    expect(notReadyReason("rss", feed, {})).toBeNull();
    expect(notReadyReason("google_alerts", {}, {})).toMatch(/No alerts yet/);
    expect(notReadyReason("reddit", { subreddits: ["solar"] }, {})).toMatch(/REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET/);
    const keys = { REDDIT_CLIENT_ID: "id", REDDIT_CLIENT_SECRET: "secret" };
    expect(notReadyReason("reddit", { subreddits: [] }, keys)).toMatch(/at least one subreddit/);
    expect(notReadyReason("reddit", { subreddits: ["solar"] }, keys)).toBeNull();
    expect(notReadyReason("ai_search", {}, {})).toMatch(/ANTHROPIC_API_KEY/);
    expect(notReadyReason("ai_search", {}, { ANTHROPIC_API_KEY: "k" })).toBeNull();
  });

  it("ignores sources that never run on a schedule or have no collector", () => {
    expect(notReadyReason("manual", {}, {})).toBeNull();
    expect(notReadyReason("x", {}, {})).toBeNull();
    expect(notReadyReason("nope", {}, {})).toBeNull();
  });
});
