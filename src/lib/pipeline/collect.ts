import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PoliteHttp } from "@/connectors/http";
import { getConnector } from "@/connectors/registry";
import { ConnectorConfigError, type ConnectorLogEntry, type RawSignal } from "@/connectors/types";
import { log } from "@/lib/log";
import { contentHash, urlHash } from "./normalize";
import { simhashString } from "./simhash";

/**
 * Runs the connectors that are due, one at a time, each inside its own time slice.
 * Every run is recorded in source_runs (status, counts, a short log) and summarised on
 * the source row (last run, last error, consecutive failures) for Source health.
 */

const sourceRowSchema = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string(),
  config: z.record(z.string(), z.unknown()).catch({}),
  total_items_found: z.number(),
  consecutive_failures: z.number(),
});

export type SourceRunResult = {
  sourceId: string;
  kind: string;
  name: string;
  status: "ok" | "error";
  fetched: number;
  inserted: number;
  error?: string;
};

/** After this many failed runs in a row, a source switches itself off (and says why). */
export const AUTO_DISABLE_AFTER = 12;

export function toSignalRow(signal: RawSignal, sourceId: string | null) {
  return {
    source_id: sourceId,
    source_kind: signal.sourceKind,
    external_id: signal.externalId,
    url: signal.url,
    url_hash: urlHash(signal.url),
    content_hash: contentHash(signal.title, signal.body),
    simhash: simhashString(signal.title, signal.body),
    author: signal.author,
    author_url: signal.authorUrl,
    title: signal.title,
    body: signal.body,
    posted_at: signal.postedAt?.toISOString() ?? null,
    raw: signal.extra,
    status: "pending" as const,
  };
}

async function runOne(
  db: SupabaseClient,
  source: z.infer<typeof sourceRowSchema>,
  deadline: number,
): Promise<SourceRunResult> {
  const entries: ConnectorLogEntry[] = [];
  const addLog = (level: ConnectorLogEntry["level"], message: string) => {
    if (entries.length < 60) entries.push({ at: new Date().toISOString(), level, message: message.slice(0, 500) });
  };

  const run = await db.from("source_runs").insert({ source_id: source.id, status: "running" }).select("id").single();
  if (run.error) throw new Error(`Could not start run log: ${run.error.message}`);
  const runId = run.data.id as number;
  const started = Date.now();

  let fetched = 0;
  let inserted = 0;
  try {
    const connector = getConnector(source.kind);
    if (!connector || !connector.scheduled) throw new ConnectorConfigError(`"${source.kind}" has no automatic collector yet`);
    const config = connector.configSchema.safeParse(source.config);
    if (!config.success) {
      throw new ConnectorConfigError(`Settings are invalid: ${config.error.issues.map((i) => i.message).join("; ")}`);
    }
    const missing = (connector.requiredEnv ?? []).filter((name) => !process.env[name]);
    if (missing.length) throw new ConnectorConfigError(`Missing ${missing.join(", ")} (see README)`);

    const http = new PoliteHttp({ deadline });
    const signals = await connector.fetch(config.data, { http, now: new Date(), log: addLog, env: process.env });
    fetched = signals.length;

    // One row per canonical URL; the unique url_hash makes re-runs idempotent.
    const rows = [...new Map(signals.map((s) => [urlHash(s.url), toSignalRow(s, source.id)])).values()];
    for (let i = 0; i < rows.length; i += 100) {
      const batch = rows.slice(i, i + 100);
      const res = await db.from("raw_signals").upsert(batch, { onConflict: "url_hash", ignoreDuplicates: true }).select("id");
      if (res.error) throw new Error(`Could not save signals: ${res.error.message}`);
      inserted += res.data?.length ?? 0;
    }
    addLog("info", `Done in ${Math.round((Date.now() - started) / 100) / 10}s: ${fetched} items, ${inserted} new, ${http.requestCount} requests`);

    const now = new Date().toISOString();
    await db.from("source_runs").update({ finished_at: now, status: "ok", items_fetched: fetched, items_new: inserted, log: entries }).eq("id", runId);
    await db
      .from("sources")
      .update({
        last_status: "ok",
        last_success_at: now,
        last_items_found: inserted,
        total_items_found: source.total_items_found + inserted,
        last_error: null,
        consecutive_failures: 0,
      })
      .eq("id", source.id);
    log.info("collect.source_ok", { source: source.kind, name: source.name, fetched, inserted, ms: Date.now() - started });
    return { sourceId: source.id, kind: source.kind, name: source.name, status: "ok", fetched, inserted };
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
    addLog("error", message);
    const failures = source.consecutive_failures + 1;
    const disable = failures >= AUTO_DISABLE_AFTER;
    if (disable) addLog("warn", `Switched off after ${failures} failed runs in a row. Fix the problem, then switch it back on.`);
    await db
      .from("source_runs")
      .update({ finished_at: new Date().toISOString(), status: "error", items_fetched: fetched, items_new: inserted, error: message, log: entries })
      .eq("id", runId);
    await db
      .from("sources")
      .update({
        last_status: "error",
        last_error: message,
        consecutive_failures: failures,
        last_items_found: inserted,
        total_items_found: source.total_items_found + inserted,
        ...(disable ? { is_enabled: false } : {}),
      })
      .eq("id", source.id);
    log.warn("collect.source_failed", { source: source.kind, name: source.name, error: message, failures, config_problem: err instanceof ConnectorConfigError });
    return { sourceId: source.id, kind: source.kind, name: source.name, status: "error", fetched, inserted, error: message };
  }
}

/**
 * Claims due sources one by one (so nothing is claimed that we have no time to run).
 * `sourceId` runs one specific source now, even if it is switched off ("Run now").
 */
export async function collectDueSources(
  db: SupabaseClient,
  options: { deadline: number; sourceId?: string; perSourceMs?: number; maxSources?: number },
): Promise<SourceRunResult[]> {
  const results: SourceRunResult[] = [];
  const perSource = options.perSourceMs ?? 25_000;
  const max = options.sourceId ? 1 : (options.maxSources ?? 10);

  while (results.length < max && options.deadline - Date.now() > 10_000) {
    const claimed = await db.rpc("claim_due_sources", { p_source_id: options.sourceId ?? null, p_limit: 1 });
    if (claimed.error) throw new Error(`Could not claim sources: ${claimed.error.message}`);
    const rows = z.array(sourceRowSchema).parse(claimed.data ?? []);
    if (rows.length === 0) break;
    const source = rows[0];
    results.push(await runOne(db, source, Math.min(options.deadline - 5_000, Date.now() + perSource)));
    if (options.sourceId) break;
  }
  return results;
}
