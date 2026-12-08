import type { z } from "zod";
import type { IcpRule } from "@/lib/pipeline/types";
import type { PoliteHttp } from "./http";

/**
 * What every connector returns: one public post / item / job, before any AI or dedupe.
 * Only public content is ever collected; personal contact details are not extracted here.
 */
export type RawSignal = {
  sourceKind: string;
  /** The source's own id (Reddit fullname, feed guid…), used with sourceKind for dedupe. */
  externalId: string | null;
  url: string;
  title: string | null;
  body: string | null;
  /** Public display name / handle as the source shows it. */
  author: string | null;
  authorUrl: string | null;
  postedAt: Date | null;
  /** Small extras worth keeping (feed label, subreddit, ICP hint). Never secrets. */
  extra: Record<string, string | number | boolean | null>;
};

export type ConnectorLogEntry = {
  at: string;
  level: "info" | "warn" | "error";
  message: string;
};

/** One Claude web search conversation, normalised so connectors never touch SDK types. */
export type WebSearchRequest = {
  system: string;
  prompt: string;
  maxSearches: number;
  /** Sites the search must skip. Ignored when allowedDomains is set (the API takes one or the other). */
  blockedDomains: string[];
  /** Search only these sites (and their subdomains). */
  allowedDomains?: string[];
  /** ISO country code to bias results towards (approximate user location). */
  country: string | null;
};

export type WebSearchBlock =
  | { type: "text"; text: string; citations: { url: string; title: string | null; citedText: string }[] }
  | { type: "results"; results: { url: string; title: string; pageAge: string | null }[] };

export type WebSearchResponse = {
  /** Set when the search provider didn't support the requested country, so the search ran without a location. */
  droppedCountry?: string | null;
  blocks: WebSearchBlock[];
  searches: number;
  costUsd: number;
  stopReason: string | null;
};

export type ConnectorAi = {
  webSearch(request: WebSearchRequest): Promise<WebSearchResponse>;
  /** Monthly AI budget left, in USD. */
  remainingBudgetUsd: number;
};

export type ConnectorContext = {
  http: PoliteHttp;
  now: Date;
  log: (level: ConnectorLogEntry["level"], message: string) => void;
  env: Record<string, string | undefined>;
  /** Active ICPs; given to connectors that search on the ICPs' behalf (usesAi). */
  icps?: IcpRule[];
  /** Claude, when the connector usesAi and AI is available (key set, budget left, not rules-only). */
  ai?: ConnectorAi | null;
  /** Why ai is missing, in words for the run log. */
  aiUnavailableReason?: string | null;
  /** The source's own schedule, for connectors that rotate work across runs. */
  runEveryMinutes?: number;
  /** Started with "Run now" rather than by the schedule. */
  manual?: boolean;
};

/** A configuration problem the user must fix (missing credentials, bad feed URL…). */
export class ConnectorConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectorConfigError";
  }
}

export type ConnectorInfo = {
  kind: string;
  label: string;
  description: string;
  /** Shown on Source health so nobody has to guess about compliance. */
  compliance: string;
  /** Env vars that must exist before the connector can run. */
  requiredEnv?: string[];
  /** false for manual capture (it never runs on a schedule). */
  scheduled: boolean;
  /** Calls Claude (gets ctx.ai and ctx.icps); its spend counts towards the monthly AI budget. */
  usesAi?: boolean;
  /** Longest a single run may take, if more than the default 25 s. */
  timeBudgetMs?: number;
};

export interface Connector<Config = unknown> extends ConnectorInfo {
  configSchema: z.ZodType<Config>;
  /** What must be added before this source can run (e.g. "Add at least one feed"), or null when it is ready. */
  setupProblem?(config: Config): string | null;
  fetch(config: Config, ctx: ConnectorContext): Promise<RawSignal[]>;
}
