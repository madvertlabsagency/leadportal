import type { z } from "zod";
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

export type ConnectorContext = {
  http: PoliteHttp;
  now: Date;
  log: (level: ConnectorLogEntry["level"], message: string) => void;
  env: Record<string, string | undefined>;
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
};

export interface Connector<Config = unknown> extends ConnectorInfo {
  configSchema: z.ZodType<Config>;
  fetch(config: Config, ctx: ConnectorContext): Promise<RawSignal[]>;
}
