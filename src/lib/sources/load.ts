import "server-only";

import { connection } from "next/server";
import { z } from "zod";
import { connectorInfo, notReadyReason } from "@/connectors/registry";
import { requireMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { parseEnrichmentSettings } from "@/lib/enrich/settings";
import { AI_MODE_LABEL, chooseAiMode, parseAiSettings } from "@/lib/pipeline/settings";
import { ensureStarterData } from "@/lib/setup/starter";
import { BUILT_IN_SOURCES } from "@/lib/setup/starter-data";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { EnrichmentView, RunView, SchedulerView, SourcesData, SourceView } from "./types";

const sourceRow = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string(),
  config: z.record(z.string(), z.unknown()).catch({}),
  is_enabled: z.boolean(),
  run_every_minutes: z.number(),
  last_run_at: z.string().nullable(),
  last_success_at: z.string().nullable(),
  last_status: z.enum(["never", "running", "ok", "error"]).catch("never"),
  last_items_found: z.number(),
  total_items_found: z.number(),
  last_error: z.string().nullable(),
  consecutive_failures: z.number(),
});

const SOURCE_COLUMNS =
  "id, kind, name, config, is_enabled, run_every_minutes, last_run_at, last_success_at, last_status, last_items_found, total_items_found, last_error, consecutive_failures";

const runRow = z.object({
  id: z.number(),
  source_id: z.string(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  status: z.enum(["running", "ok", "error"]).catch("error"),
  items_fetched: z.number(),
  items_new: z.number(),
  error: z.string().nullable(),
  log: z.array(z.object({ at: z.string(), level: z.string(), message: z.string() })).catch([]),
});

const KIND_ORDER = ["ai_search", "ai_jobs", "google_alerts", "rss", "reddit", "manual", "ats", "hackernews", "x"];

function toView(row: z.infer<typeof sourceRow>): SourceView {
  const info = connectorInfo(row.kind);
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    label: info?.label ?? row.name,
    description: info?.description ?? "",
    compliance: info?.compliance ?? "",
    available: info?.available ?? false,
    scheduled: info?.scheduled ?? false,
    usesAi: info?.usesAi ?? false,
    isEnabled: row.is_enabled,
    runEveryMinutes: row.run_every_minutes,
    config: row.config,
    lastRunAt: row.last_run_at,
    lastSuccessAt: row.last_success_at,
    lastStatus: row.last_status,
    lastItemsFound: row.last_items_found,
    totalItemsFound: row.total_items_found,
    lastError: row.last_error,
    consecutiveFailures: row.consecutive_failures,
    missingEnv: (info?.requiredEnv ?? []).filter((name) => !process.env[name]),
    setupProblem: notReadyReason(row.kind, row.config, process.env),
  };
}

const rank = (kind: string) => {
  const i = KIND_ORDER.indexOf(kind);
  return i === -1 ? KIND_ORDER.length : i;
};
const byKind = (a: { kind: string }, b: { kind: string }) => rank(a.kind) - rank(b.kind);

export async function loadSources(): Promise<SourcesData> {
  const me = await requireMember();
  await connection();
  if (isDemoMode) return demoSources(me.role);

  const supabase = await createSupabaseServerClient();
  const canManage = me.role === "admin" || me.role === "manager";
  const [sourcesRes, runsRes, statsRes, spendRes, aiRes, icpRes, schedRes, enrichment] = await Promise.all([
    supabase.from("sources").select(SOURCE_COLUMNS),
    supabase
      .from("source_runs")
      .select("id, source_id, started_at, finished_at, status, items_fetched, items_new, error, log")
      .order("started_at", { ascending: false })
      .limit(25),
    supabase.rpc("signal_stats"),
    supabase.rpc("ai_spend_summary"),
    supabase.from("settings").select("value").eq("key", "ai").maybeSingle(),
    supabase.from("icps").select("slug, name").eq("is_active", true).order("sort_order"),
    canManage ? supabase.rpc("collector_schedule_status") : Promise.resolve({ data: null, error: null }),
    loadEnrichmentView(supabase),
  ]);
  if (sourcesRes.error) throw new Error(`Couldn't load sources: ${sourcesRes.error.message}`);

  let rows = sourcesRes.data ?? [];
  let icpRows = icpRes.data ?? [];
  // A new built-in source (e.g. AI web search) and, on a fresh database, the starter ICPs appear without anyone running SQL.
  const missingBuiltIn = BUILT_IN_SOURCES.some((b) => !rows.some((r) => r.kind === b.kind && r.name === b.name));
  if ((missingBuiltIn || (!icpRes.error && icpRows.length === 0)) && hasAdminCredentials()) {
    const added = await ensureStarterData(createSupabaseAdminClient());
    const [again, icpsAgain] = await Promise.all([
      supabase.from("sources").select(SOURCE_COLUMNS),
      added.icpsAdded > 0 ? supabase.from("icps").select("slug, name").eq("is_active", true).order("sort_order") : null,
    ]);
    if (!again.error && again.data) rows = again.data;
    if (icpsAgain && !icpsAgain.error && icpsAgain.data) icpRows = icpsAgain.data;
  }
  const sources = z.array(sourceRow).parse(rows).map(toView).sort(byKind);
  const names = new Map(sources.map((s) => [s.id, s]));
  const runs: RunView[] = z
    .array(runRow)
    .catch([])
    .parse(runsRes.data ?? [])
    .map((r) => ({
      id: r.id,
      sourceId: r.source_id,
      sourceName: names.get(r.source_id)?.label ?? "Unknown source",
      sourceKind: names.get(r.source_id)?.kind ?? "unknown",
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      status: r.status,
      itemsFetched: r.items_fetched,
      itemsNew: r.items_new,
      error: r.error,
      log: r.log,
    }));

  const stats = z
    .array(z.object({ status: z.string(), total: z.number(), recent: z.number() }))
    .catch([])
    .parse(statsRes.data ?? []);
  const stat = (s: string) => stats.find((x) => x.status === s);
  const spend = z
    .array(z.object({ cost_usd: z.coerce.number(), calls: z.number() }))
    .catch([])
    .parse(spendRes.data ?? [])[0] ?? { cost_usd: 0, calls: 0 };
  const ai = parseAiSettings(aiRes.data?.value);
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const mode = chooseAiMode({ hasKey, settings: ai, monthSpendUsd: spend.cost_usd });

  // PGRST202 = function not in the schema cache → supabase/migrations/…_pipeline.sql not applied.
  const needsMigration = [statsRes.error, spendRes.error].some(
    (e) => e && (e.code === "PGRST202" || /Could not find the function/i.test(e.message)),
  );

  return {
    mode: "live",
    renderedAt: Date.now(),
    needsMigration,
    canManage,
    isAdmin: me.role === "admin",
    canRunNow: canManage && hasAdminCredentials(),
    sources,
    runs,
    queue: {
      pending: (stat("pending")?.total ?? 0) + (stat("processing")?.total ?? 0),
      error: stat("error")?.total ?? 0,
      accepted24h: stat("accepted")?.recent ?? 0,
      rejected24h: stat("rejected")?.recent ?? 0,
      duplicate24h: stat("duplicate")?.recent ?? 0,
    },
    ai: {
      mode: mode.mode,
      label: mode.mode === "ai" ? `Claude (${ai.classify_model})` : AI_MODE_LABEL[mode.reason],
      model: ai.classify_model,
      spendUsd: spend.cost_usd,
      budgetUsd: ai.monthly_budget_usd,
      calls: spend.calls,
      hasKey,
    },
    scheduler: canManage ? parseScheduler(schedRes.data) : null,
    icps: z.array(z.object({ slug: z.string(), name: z.string() })).catch([]).parse(icpRows),
    enrichment,
  };
}

/** Head counts only: cheap even with many companies. A failed count shows as 0 rather than breaking the page. */
async function loadEnrichmentView(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>): Promise<EnrichmentView> {
  const today = new Date().toISOString().slice(0, 10);
  const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0, () => 0);
  const companies = () => supabase.from("companies").select("id", { count: "exact", head: true });
  const [settingsRow, enriched, waiting, noWebsite, withEmail, withPhone, decisionMakers, searchesToday] = await Promise.all([
    supabase.from("settings").select("value").eq("key", "enrichment").maybeSingle(),
    count(companies().eq("enrichment->>status", "enriched")),
    count(supabase.from("companies").select("id, leads!inner(id)", { count: "exact", head: true }).is("enriched_at", null).eq("leads.is_dnc", false)),
    count(companies().eq("enrichment->>status", "no_website")),
    count(companies().not("enriched_at", "is", null).not("email", "is", null)),
    count(companies().not("enriched_at", "is", null).not("phone", "is", null)),
    count(supabase.from("contacts").select("id", { count: "exact", head: true }).eq("is_decision_maker", true)),
    count(companies().eq("enrichment->>searched_on", today)),
  ]);
  const settings = parseEnrichmentSettings(settingsRow.data?.value);
  return {
    enabled: settings.enabled,
    enriched,
    waiting,
    noWebsite,
    withEmail,
    withPhone,
    decisionMakers,
    searchesToday,
    maxSearchesPerDay: settings.max_searches_per_day,
    webSearch: settings.web_search,
    aiPeople: settings.ai_people,
    guessEmails: settings.guess_emails,
  };
}

const schedulerStatus = z.object({
  pg_cron: z.boolean(),
  pg_net: z.boolean(),
  job: z.object({ schedule: z.string(), active: z.boolean() }).nullable().catch(null),
  config: z
    .object({ enabled: z.boolean().optional(), app_url: z.string().optional(), every_minutes: z.number().optional() })
    .nullable()
    .catch(null),
  heartbeat: z
    .object({
      last_tick_at: z.string().optional(),
      new_signals: z.number().optional(),
      sources_run: z.number().optional(),
      processed: z.record(z.string(), z.number()).optional(),
    })
    .nullable()
    .catch(null),
});

function parseScheduler(raw: unknown): SchedulerView | null {
  const parsed = schedulerStatus.safeParse(raw);
  if (!parsed.success) return null;
  const s = parsed.data;
  const hb = s.heartbeat;
  const accepted = hb?.processed?.accepted ?? 0;
  return {
    available: s.pg_cron && s.pg_net,
    enabled: Boolean(s.job?.active && s.config?.enabled !== false),
    everyMinutes: s.config?.every_minutes ?? null,
    appUrl: s.config?.app_url ?? null,
    lastTickAt: hb?.last_tick_at ?? null,
    lastTickSummary: hb
      ? `${hb.sources_run ?? 0} source${hb.sources_run === 1 ? "" : "s"} run · ${hb.new_signals ?? 0} new signals · ${accepted} new lead${accepted === 1 ? "" : "s"}`
      : null,
    missingExtensions: [!s.pg_cron ? "pg_cron" : null, !s.pg_net ? "pg_net" : null].filter((x): x is string => x !== null),
  };
}

// ---------------------------------------------------------------------------
// Demo data (no Supabase): shows what a healthy setup looks like.
// ---------------------------------------------------------------------------
function demoSources(role: string): SourcesData {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const make = (
    id: string,
    kind: string,
    name: string,
    extra: Partial<SourceView> & { config?: Record<string, unknown> },
  ): SourceView => {
    const info = connectorInfo(kind);
    return {
      id,
      kind,
      name,
      label: info?.label ?? name,
      description: info?.description ?? "",
      compliance: info?.compliance ?? "",
      available: info?.available ?? false,
      scheduled: info?.scheduled ?? false,
      usesAi: info?.usesAi ?? false,
      isEnabled: false,
      runEveryMinutes: 30,
      config: {},
      lastRunAt: null,
      lastSuccessAt: null,
      lastStatus: "never",
      lastItemsFound: 0,
      totalItemsFound: 0,
      lastError: null,
      consecutiveFailures: 0,
      missingEnv: [],
      setupProblem: null,
      ...extra,
    };
  };
  const sources = [
    make("00000000-0000-4000-8000-0000000000a0", "ai_search", "AI web search", {
      isEnabled: true,
      runEveryMinutes: 180,
      lastRunAt: ago(52),
      lastSuccessAt: ago(52),
      lastStatus: "ok",
      lastItemsFound: 4,
      totalItemsFound: 61,
      config: { searches_per_run: 3, lookback_days: 7, icps: [], focus: "" },
    }),
    make("00000000-0000-4000-8000-0000000000a7", "ai_jobs", "AI job board search", {
      isEnabled: true,
      runEveryMinutes: 360,
      lastRunAt: ago(130),
      lastSuccessAt: ago(130),
      lastStatus: "ok",
      lastItemsFound: 2,
      totalItemsFound: 18,
      config: { searches_per_run: 3, lookback_days: 14, icps: [], focus: "", extra_sites: [] },
    }),
    make("00000000-0000-4000-8000-0000000000a1", "google_alerts", "Google Alerts", {
      isEnabled: true,
      runEveryMinutes: 15,
      lastRunAt: ago(4),
      lastSuccessAt: ago(4),
      lastStatus: "ok",
      lastItemsFound: 3,
      totalItemsFound: 214,
      config: {
        feeds: [
          { url: "https://www.google.com/alerts/feeds/00000000000000000000/1111111111111111111", label: "Solar: need leads", icp: "solar-usa" },
          { url: "https://www.google.com/alerts/feeds/00000000000000000000/2222222222222222222", label: "Dubai fit-out marketing", icp: "interior-design-uae" },
        ],
      },
    }),
    make("00000000-0000-4000-8000-0000000000a2", "rss", "Custom RSS / Atom feeds", {
      isEnabled: true,
      lastRunAt: ago(17),
      lastSuccessAt: ago(47),
      lastStatus: "error",
      lastError: "dubai-property-forum.example: robots.txt does not allow automated access",
      consecutiveFailures: 1,
      totalItemsFound: 96,
      config: { feeds: [{ url: "https://news.example.com/real-estate/rss", label: "UAE property news", icp: "real-estate-uae" }] },
    }),
    make("00000000-0000-4000-8000-0000000000a3", "reddit", "Reddit — ICP subreddits", {
      runEveryMinutes: 15,
      missingEnv: ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"],
      setupProblem: notReadyReason("reddit", {}, {}),
      config: { subreddits: ["solar", "smallbusiness", "realtors", "dubai"], forhire_hiring_only: true, requires_approval: true },
    }),
    make("00000000-0000-4000-8000-0000000000a4", "manual", "Manual capture & bookmarklet", {
      isEnabled: true,
      runEveryMinutes: 1440,
      totalItemsFound: 12,
    }),
    make("00000000-0000-4000-8000-0000000000a5", "ats", "Public job boards (Greenhouse / Lever / Ashby)", { runEveryMinutes: 120 }),
    make("00000000-0000-4000-8000-0000000000a6", "x", "X (Twitter) search — paid API", {}),
  ];
  const runs: RunView[] = [
    {
      id: 4,
      sourceId: sources[0].id,
      sourceName: sources[0].label,
      sourceKind: "ai_search",
      startedAt: ago(52),
      finishedAt: ago(52),
      status: "ok",
      itemsFetched: 5,
      itemsNew: 4,
      error: null,
      log: [
        { at: ago(52), level: "info", message: "Searching for Solar — USA in USA (up to 3 searches, last 7 days)" },
        { at: ago(52), level: "info", message: "3 searches ($0.041): 5 possible leads; dropped 1 not in the search results" },
      ],
    },
    { id: 3, sourceId: sources[1].id, sourceName: sources[1].label, sourceKind: "google_alerts", startedAt: ago(4), finishedAt: ago(4), status: "ok", itemsFetched: 18, itemsNew: 3, error: null, log: [{ at: ago(4), level: "info", message: "Solar: need leads: 10 items, 2 recent" }] },
    { id: 2, sourceId: sources[2].id, sourceName: sources[2].label, sourceKind: "rss", startedAt: ago(17), finishedAt: ago(17), status: "error", itemsFetched: 0, itemsNew: 0, error: "robots.txt does not allow automated access", log: [] },
    { id: 1, sourceId: sources[1].id, sourceName: sources[1].label, sourceKind: "google_alerts", startedAt: ago(19), finishedAt: ago(19), status: "ok", itemsFetched: 15, itemsNew: 1, error: null, log: [] },
  ];
  const canManage = role === "admin" || role === "manager";
  return {
    mode: "demo",
    renderedAt: Date.now(),
    needsMigration: false,
    canManage,
    isAdmin: role === "admin",
    canRunNow: false,
    sources,
    runs,
    queue: { pending: 2, error: 0, accepted24h: 9, rejected24h: 41, duplicate24h: 6 },
    ai: { mode: "ai", label: "Claude (claude-haiku-5-5)", model: "claude-haiku-5-5", spendUsd: 0.42, budgetUsd: 25, calls: 812, hasKey: true },
    scheduler: canManage
      ? { available: true, enabled: true, everyMinutes: 10, appUrl: "https://leads.example.com", lastTickAt: ago(4), lastTickSummary: "2 sources run · 3 new signals · 1 new lead", missingExtensions: [] }
      : null,
    icps: [
      { slug: "solar-usa", name: "Solar — USA" },
      { slug: "interior-design-uae", name: "Interior Design — UAE" },
      { slug: "real-estate-uae", name: "Real Estate — UAE" },
    ],
    enrichment: {
      enabled: true,
      enriched: 38,
      waiting: 2,
      noWebsite: 5,
      withEmail: 31,
      withPhone: 35,
      decisionMakers: 27,
      searchesToday: 3,
      maxSearchesPerDay: 10,
      webSearch: true,
      aiPeople: true,
      guessEmails: true,
    },
  };
}
