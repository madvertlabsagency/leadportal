export type SourceStatus = "never" | "running" | "ok" | "error";

export type SourceView = {
  id: string;
  kind: string;
  name: string;
  label: string;
  description: string;
  compliance: string;
  available: boolean;
  scheduled: boolean;
  /** Calls Claude (AI web search, AI job board search): shows AI settings and a cost estimate. */
  usesAi: boolean;
  isEnabled: boolean;
  runEveryMinutes: number;
  config: Record<string, unknown>;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: SourceStatus;
  lastItemsFound: number;
  totalItemsFound: number;
  lastError: string | null;
  consecutiveFailures: number;
  /** Env vars this connector needs that the server does not have. */
  missingEnv: string[];
  /** What must be added before it can run (feeds, server keys…), or null when ready. */
  setupProblem: string | null;
};

export type RunView = {
  id: number;
  sourceId: string;
  sourceName: string;
  sourceKind: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "ok" | "error";
  itemsFetched: number;
  itemsNew: number;
  error: string | null;
  log: { at: string; level: string; message: string }[];
};

export type SchedulerView = {
  available: boolean;
  enabled: boolean;
  everyMinutes: number | null;
  appUrl: string | null;
  lastTickAt: string | null;
  lastTickSummary: string | null;
  missingExtensions: string[];
};

export type SourcesData = {
  mode: "demo" | "live";
  /** Server time when the page was rendered (keeps "4m ago" identical between SSR and hydration). */
  renderedAt: number;
  /** The Phase 2 database update (pipeline.sql) has not been applied yet. */
  needsMigration: boolean;
  canManage: boolean;
  isAdmin: boolean;
  canRunNow: boolean;
  sources: SourceView[];
  runs: RunView[];
  queue: { pending: number; error: number; accepted24h: number; rejected24h: number; duplicate24h: number };
  ai: {
    mode: "ai" | "rules";
    label: string;
    model: string;
    spendUsd: number;
    budgetUsd: number;
    calls: number;
    hasKey: boolean;
  };
  scheduler: SchedulerView | null;
  icps: { slug: string; name: string }[];
  enrichment: EnrichmentView;
};

/** Contact enrichment (Phase 3): companies' public websites read for business contact details. */
export type EnrichmentView = {
  enabled: boolean;
  /** Companies whose website was read. */
  enriched: number;
  /** Companies with a lead, not looked at yet. */
  waiting: number;
  noWebsite: number;
  withEmail: number;
  withPhone: number;
  decisionMakers: number;
  searchesToday: number;
  maxSearchesPerDay: number;
  webSearch: boolean;
  aiPeople: boolean;
  guessEmails: boolean;
};
