import { z } from "zod";
import { expectOk, HttpError } from "./http";
import { cleanBody, cleanTitle, parseDate } from "./text";
import { ConnectorConfigError, type Connector, type ConnectorContext, type RawSignal } from "./types";

/**
 * Reddit, through the official Data API only (OAuth "application-only" grant against oauth.reddit.com).
 * No HTML scraping, no .json/RSS endpoints on www.reddit.com, no logged-in personal account.
 *
 * Reddit's Data API terms require an approved app, and commercial use needs a separate agreement with
 * Reddit. The connector therefore stays OFF and refuses to run until REDDIT_CLIENT_ID and
 * REDDIT_CLIENT_SECRET (from an approved app) are set.
 */

export const redditConfigSchema = z.object({
  subreddits: z
    .array(z.string().trim().regex(/^[A-Za-z0-9_]{2,21}$/, "Subreddit names are letters, numbers and _ only"))
    .max(40)
    .default([]),
  /** In r/forhire, only keep posts tagged [Hiring] (skip people offering services). */
  forhire_hiring_only: z.boolean().default(true),
  include_new_posts: z.boolean().default(true),
  max_per_subreddit: z.number().int().min(5).max(100).default(25),
  requires_approval: z.boolean().default(true),
});
export type RedditConfig = z.infer<typeof redditConfigSchema>;

const redditPostSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  selftext: z.string().optional().default(""),
  author: z.string().optional().default("[deleted]"),
  permalink: z.string(),
  created_utc: z.number(),
  subreddit: z.string(),
  link_flair_text: z.string().nullable().optional(),
  over_18: z.boolean().optional().default(false),
  stickied: z.boolean().optional().default(false),
  removed_by_category: z.string().nullable().optional(),
});
type RedditPost = z.infer<typeof redditPostSchema>;

const listingSchema = z.object({
  data: z.object({
    children: z.array(z.object({ kind: z.string(), data: z.unknown() })),
  }),
});

export function redditUserAgent(username: string | undefined): string {
  const by = username && /^[A-Za-z0-9_-]{3,20}$/.test(username) ? ` (by /u/${username})` : "";
  return `web:madvert-lead-portal:v1.0${by}`;
}

/** Keeps public posts that could be intent; drops stickies, NSFW, removed posts and service offers in r/forhire. */
export function mapRedditPost(post: RedditPost, config: Pick<RedditConfig, "forhire_hiring_only">, now: Date): RawSignal | null {
  if (post.stickied || post.over_18 || post.removed_by_category) return null;
  if (post.author === "[deleted]" && !post.selftext) return null;
  const isForHire = post.subreddit.toLowerCase() === "forhire";
  if (isForHire && config.forhire_hiring_only) {
    const tag = `${post.link_flair_text ?? ""} ${post.title}`.toLowerCase();
    if (!/\bhiring\b/.test(tag) || /for hire/.test(tag)) return null;
  }
  const author = post.author && post.author !== "[deleted]" ? post.author : null;
  return {
    sourceKind: "reddit",
    externalId: post.name,
    url: `https://www.reddit.com${post.permalink}`,
    title: cleanTitle(post.title),
    body: cleanBody(post.selftext),
    author: author ? `u/${author}` : null,
    authorUrl: author ? `https://www.reddit.com/user/${author}` : null,
    postedAt: parseDate(post.created_utc, now),
    extra: { subreddit: post.subreddit, flair: post.link_flair_text ?? null },
  };
}

async function getAppToken(ctx: ConnectorContext, clientId: string, secret: string, userAgent: string): Promise<string> {
  const res = await ctx.http.request("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    robots: false, // official OAuth endpoint, governed by the Data API terms
    userAgent,
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
  });
  if (res.status === 401 || res.status === 403) {
    throw new ConnectorConfigError("Reddit rejected the app credentials. Check REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET.");
  }
  expectOk(res, "Reddit sign-in");
  const token = z.object({ access_token: z.string().min(10) }).safeParse(JSON.parse(res.text));
  if (!token.success) throw new HttpError("Reddit sign-in returned no access token", res.status, res.url);
  return token.data.access_token;
}

export const redditConnector: Connector<RedditConfig> = {
  kind: "reddit",
  label: "Reddit (official API)",
  description: "New posts in the subreddits you choose, read through Reddit's official Data API.",
  compliance:
    "Official OAuth API only, within Reddit's published rate limits. Reddit requires an approved app and a written agreement for commercial use, so this stays off until you have both.",
  requiredEnv: ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"],
  scheduled: true,
  configSchema: redditConfigSchema,
  setupProblem: (config) => (config.subreddits.length === 0 ? "Add at least one subreddit in Edit, then switch it on." : null),
  async fetch(config, ctx) {
    const clientId = ctx.env.REDDIT_CLIENT_ID;
    const secret = ctx.env.REDDIT_CLIENT_SECRET;
    if (!clientId || !secret) {
      throw new ConnectorConfigError(
        "Reddit is not connected. It needs an approved Reddit app (REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET). See README → step 6.6.",
      );
    }
    if (config.subreddits.length === 0) throw new ConnectorConfigError("Add at least one subreddit.");

    const userAgent = redditUserAgent(ctx.env.REDDIT_USERNAME);
    const token = await getAppToken(ctx, clientId, secret, userAgent);
    const out: RawSignal[] = [];

    for (const sub of config.subreddits) {
      const res = await ctx.http.request(
        `https://oauth.reddit.com/r/${encodeURIComponent(sub)}/new?limit=${config.max_per_subreddit}&raw_json=1`,
        { robots: false, userAgent, headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
      );
      if (res.status === 403 || res.status === 404) {
        ctx.log("warn", `r/${sub}: not available (HTTP ${res.status}) — private, banned or misspelled`);
        continue;
      }
      expectOk(res, `r/${sub}`);
      const listing = listingSchema.safeParse(JSON.parse(res.text));
      if (!listing.success) {
        ctx.log("warn", `r/${sub}: unexpected response shape`);
        continue;
      }
      let kept = 0;
      for (const child of listing.data.data.children) {
        if (child.kind !== "t3") continue;
        const post = redditPostSchema.safeParse(child.data);
        if (!post.success) continue;
        const signal = mapRedditPost(post.data, config, ctx.now);
        if (signal) {
          out.push(signal);
          kept++;
        }
      }
      ctx.log("info", `r/${sub}: ${listing.data.data.children.length} posts, ${kept} kept`);

      // Stay well inside Reddit's limits: stop early when the remaining budget is low.
      const remaining = Number(res.headers.get("x-ratelimit-remaining") ?? "NaN");
      if (Number.isFinite(remaining) && remaining < 10) {
        ctx.log("warn", `Reddit rate limit nearly used (${remaining} left); stopping until the next run`);
        break;
      }
    }
    return out;
  },
};
