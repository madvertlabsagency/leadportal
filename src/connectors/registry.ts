import { z } from "zod";
import { aiJobsConnector } from "./ai-jobs";
import { aiSearchConnector } from "./ai-search";
import { googleAlertsConnector } from "./google-alerts";
import { redditConnector } from "./reddit";
import { rssConnector } from "./rss";
import type { Connector, ConnectorInfo } from "./types";

/** Manual capture: signals are added by people (Capture page / bookmarklet), never fetched. */
export const manualConnector: Connector<Record<string, never>> = {
  kind: "manual",
  label: "Manual capture & bookmarklet",
  description: "Paste a public post you found anywhere (LinkedIn, Facebook groups, forums) and it goes through the same AI checks.",
  compliance:
    "A person chooses what to save; nothing is fetched automatically. Only capture public business posts — never private messages or personal data.",
  scheduled: false,
  configSchema: z.object({}).strict() as z.ZodType<Record<string, never>>,
  fetch: async () => [],
};

const CONNECTORS = [aiSearchConnector, aiJobsConnector, rssConnector, googleAlertsConnector, redditConnector, manualConnector] as Connector<unknown>[];

const BY_KIND = new Map(CONNECTORS.map((c) => [c.kind, c]));

export function getConnector(kind: string): Connector<unknown> | null {
  return BY_KIND.get(kind) ?? null;
}

/** Seeded sources that are deliberately not built (yet), and why. */
export const UNAVAILABLE_SOURCES: Record<string, ConnectorInfo> = {
  x: {
    kind: "x",
    label: "X (Twitter) search",
    description: "Keyword search on X.",
    compliance: "X's API is paid (search needs a paid tier), so this stays off. We never scrape x.com.",
    scheduled: false,
  },
  ats: {
    kind: "ats",
    label: "Public job boards",
    description: "Greenhouse / Lever / Ashby public job-board APIs for companies hiring media buyers.",
    compliance: "Planned: official public job-board APIs only. Until then, AI job board search already finds these companies' public job pages.",
    scheduled: false,
  },
  hackernews: {
    kind: "hackernews",
    label: "Hacker News",
    description: "Hacker News search API.",
    compliance: "Planned: the free public Algolia HN API. Low relevance for the current ICPs, so not built yet.",
    scheduled: false,
  },
};

/**
 * Why a source can't run yet (missing server keys, nothing to read), or null when it is ready.
 * A source that isn't set up is kept switched off instead of failing on every run.
 */
export function notReadyReason(kind: string, rawConfig: unknown, env: Record<string, string | undefined>): string | null {
  const connector = getConnector(kind);
  if (!connector || !connector.scheduled) return null;
  const missing = (connector.requiredEnv ?? []).filter((name) => !env[name]);
  if (missing.length) {
    return kind === "reddit"
      ? `Needs ${missing.join(" and ")} on the server, and Reddit must approve API access first (README step 6.6).`
      : `Needs ${missing.join(" and ")} on the server (see README).`;
  }
  const config = connector.configSchema.safeParse(rawConfig ?? {});
  if (!config.success) return null; // invalid settings are reported by the run itself
  return connector.setupProblem?.(config.data) ?? null;
}

export function connectorInfo(kind: string): (ConnectorInfo & { available: boolean }) | null {
  const c = getConnector(kind);
  if (c) {
    const { kind: k, label, description, compliance, requiredEnv, scheduled, usesAi, timeBudgetMs } = c;
    return { kind: k, label, description, compliance, requiredEnv, scheduled, usesAi, timeBudgetMs, available: true };
  }
  const u = UNAVAILABLE_SOURCES[kind];
  return u ? { ...u, available: false } : null;
}
