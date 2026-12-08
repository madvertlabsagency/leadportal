import { z } from "zod";
import { expectOk } from "./http";
import { parseFeed, type FeedItem } from "./feed-parser";
import { ConnectorConfigError, type Connector, type ConnectorContext, type RawSignal } from "./types";
import { isAllowedFeedUrl } from "./policy";

export const feedEntrySchema = z.object({
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .refine(isAllowedFeedUrl, { error: "That site doesn't allow automated collection. Paste its posts into Capture instead." }),
  label: z.string().trim().max(80).optional(),
  /** Optional hint: which ICP this feed is about (slug). The AI still decides. */
  icp: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(60)
    .optional(),
});
export type FeedEntry = z.infer<typeof feedEntrySchema>;

export const feedsConfigSchema = z.object({
  feeds: z.array(feedEntrySchema).max(100).default([]),
  /** Items older than this are ignored (old news is not intent). */
  max_age_days: z.number().int().min(1).max(60).default(14),
  max_items_per_feed: z.number().int().min(1).max(200).default(50),
});
export type FeedsConfig = z.infer<typeof feedsConfigSchema>;

export const NO_FEEDS = "No feeds yet. Add at least one feed in Edit, then switch it on.";

export type ItemMapper = (item: FeedItem, feed: FeedEntry) => RawSignal | null;

/**
 * Fetches every feed in turn. One broken feed is logged and skipped; the run only
 * fails if every feed failed (so Source health shows a real outage, not one typo).
 */
export async function collectFeeds(config: FeedsConfig, ctx: ConnectorContext, mapItem: ItemMapper): Promise<RawSignal[]> {
  if (config.feeds.length === 0) {
    throw new ConnectorConfigError(NO_FEEDS);
  }
  const oldest = ctx.now.getTime() - config.max_age_days * 86_400_000;
  const out: RawSignal[] = [];
  const failures: string[] = [];

  for (const feed of config.feeds) {
    const name = feed.label || new URL(feed.url).host;
    try {
      const res = expectOk(await ctx.http.get(feed.url), name);
      const parsed = parseFeed(res.text, ctx.now);
      let kept = 0;
      for (const item of parsed.items.slice(0, config.max_items_per_feed)) {
        if (item.publishedAt && item.publishedAt.getTime() < oldest) continue;
        const signal = mapItem(item, feed);
        if (signal) {
          out.push(signal);
          kept++;
        }
      }
      ctx.log("info", `${name}: ${parsed.items.length} items, ${kept} recent`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`${name}: ${message}`);
      ctx.log("error", `${name}: ${message}`);
    }
  }

  if (failures.length === config.feeds.length) {
    throw new Error(failures.length === 1 ? failures[0] : `All ${failures.length} feeds failed. First: ${failures[0]}`);
  }
  return out;
}

export function mapFeedItem(sourceKind: string): ItemMapper {
  return (item, feed) => {
    const url = item.link?.trim();
    if (!url || !/^https?:\/\//i.test(url)) return null;
    if (!item.title && !item.body) return null;
    return {
      sourceKind,
      externalId: item.id ? item.id.slice(0, 500) : null,
      url,
      title: item.title,
      body: item.body,
      author: item.author,
      authorUrl: null,
      postedAt: item.publishedAt,
      extra: { feed: feed.label ?? new URL(feed.url).host, icp_hint: feed.icp ?? null },
    };
  };
}

export const rssConnector: Connector<FeedsConfig> = {
  kind: "rss",
  label: "RSS / Atom feeds",
  description: "Any public RSS or Atom feed: industry news, forums, job boards, press releases.",
  compliance:
    "Public feeds are published for automated readers. We still check each site's robots.txt, identify ourselves and read each feed at most once per run.",
  scheduled: true,
  configSchema: feedsConfigSchema,
  setupProblem: (config) => (config.feeds.length === 0 ? NO_FEEDS : null),
  fetch: (config, ctx) => collectFeeds(config, ctx, mapFeedItem("rss")),
};
