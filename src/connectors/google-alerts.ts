import { z } from "zod";
import { collectFeeds, feedEntrySchema, feedsConfigSchema, mapFeedItem, type FeedsConfig } from "./rss";
import type { Connector } from "./types";

/**
 * Google Alerts can deliver any alert as an RSS (Atom) feed:
 * google.com/alerts → Show options → Deliver to: RSS feed → copy the feed link.
 * Each entry links through a google.com/url redirect; we store the real article URL.
 */

const GOOGLE_HOSTS = /^(www\.)?google\.[a-z.]{2,6}$/;

export function isGoogleAlertsFeed(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && GOOGLE_HOSTS.test(url.hostname) && url.pathname.startsWith("/alerts/feeds/");
  } catch {
    return false;
  }
}

/** https://www.google.com/url?rct=j&sa=t&url=https://example.com/a&ct=ga… → https://example.com/a */
export function unwrapGoogleRedirect(raw: string): string {
  try {
    const url = new URL(raw);
    if (GOOGLE_HOSTS.test(url.hostname) && url.pathname === "/url") {
      const target = url.searchParams.get("url") ?? url.searchParams.get("q");
      if (target && /^https?:\/\//i.test(target)) return target;
    }
  } catch {
    // fall through
  }
  return raw;
}

const googleAlertsConfigSchema = feedsConfigSchema.extend({
  feeds: z
    .array(
      feedEntrySchema.refine((f) => isGoogleAlertsFeed(f.url), {
        message: "Use the RSS link from google.com/alerts (it starts with https://www.google.com/alerts/feeds/)",
        path: ["url"],
      }),
    )
    .max(100)
    .default([]),
});

const mapItem = mapFeedItem("google_alerts");

export const googleAlertsConnector: Connector<FeedsConfig> = {
  kind: "google_alerts",
  label: "Google Alerts",
  description: "Google Alerts delivered as RSS: web pages, news and forums matching your phrases.",
  compliance:
    "Uses the RSS delivery option Google offers for alerts you create in your own Google account. robots.txt is checked before every fetch; if Google disallows it, the run stops and says so.",
  scheduled: true,
  configSchema: googleAlertsConfigSchema,
  setupProblem: (config) => (config.feeds.length === 0 ? "No alerts yet. Add at least one Google Alert feed in Edit, then switch it on." : null),
  fetch: (config, ctx) =>
    collectFeeds(config, ctx, (item, feed) => {
      const signal = mapItem(item, feed);
      if (!signal) return null;
      return { ...signal, url: unwrapGoogleRedirect(signal.url), author: null };
    }),
};
