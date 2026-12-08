import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { ensureStarterData } from "@/lib/setup/starter";
import { collectDueSources, type SourceRunResult } from "./collect";
import { currentAiMode, loadPipelineContext, processSignals, type SignalOutcome } from "./process";
import { AI_MODE_LABEL } from "./settings";

export type TickSummary = {
  trigger: string;
  durationMs: number;
  sources: SourceRunResult[];
  processed: Record<SignalOutcome["status"], number>;
  aiMode: string;
  purged: { signals: number; runs: number } | null;
};

const DAY_MS = 86_400_000;

/**
 * One scheduler tick: collect from due sources, then process the queue, then housekeeping.
 * Collection gets at most ~60% of the time so the queue always moves.
 */
export async function runTick(options: { trigger: string; budgetMs?: number; sourceId?: string }): Promise<TickSummary> {
  const started = Date.now();
  const deadline = started + (options.budgetMs ?? 50_000);
  const db = createSupabaseAdminClient();

  // A fresh database gets the starter ICPs/sources/settings before anything runs.
  await ensureStarterData(db);
  const sources = await collectDueSources(db, {
    deadline: started + Math.round((deadline - started) * 0.6),
    hardDeadline: deadline - 3_000,
    sourceId: options.sourceId,
  });

  const ctx = await loadPipelineContext(db);
  const processed: TickSummary["processed"] = { accepted: 0, rejected: 0, duplicate: 0, error: 0 };
  // Keep claiming small batches while there is time and work.
  for (let round = 0; round < 8 && deadline - Date.now() > 12_000; round++) {
    const { outcomes, released } = await processSignals(db, { limit: 10, deadline, ctx });
    for (const o of outcomes) processed[o.status]++;
    if (outcomes.length === 0 || released > 0) break;
  }

  // Housekeeping once a day: drop rejected/duplicate signals older than 30 days.
  const heartbeatRow = await db.from("settings").select("value").eq("key", "scheduler_heartbeat").maybeSingle();
  const previous = (heartbeatRow.data?.value ?? {}) as { last_purge_at?: string };
  let purged: TickSummary["purged"] = null;
  if (!previous.last_purge_at || Date.now() - Date.parse(previous.last_purge_at) > DAY_MS) {
    const res = await db.rpc("purge_stale_signals", { p_days: 30 });
    if (!res.error) purged = res.data as { signals: number; runs: number };
  }

  const mode = currentAiMode(ctx);
  const aiMode = mode.mode === "ai" ? `AI (${ctx.ai.classify_model})` : AI_MODE_LABEL[mode.reason];

  const summary: TickSummary = {
    trigger: options.trigger,
    durationMs: Date.now() - started,
    sources,
    processed,
    aiMode,
    purged,
  };

  await db.from("settings").upsert(
    {
      key: "scheduler_heartbeat",
      value: {
        last_tick_at: new Date().toISOString(),
        trigger: options.trigger,
        duration_ms: summary.durationMs,
        sources_run: sources.length,
        sources_failed: sources.filter((s) => s.status === "error").length,
        new_signals: sources.reduce((n, s) => n + s.inserted, 0),
        processed,
        ai_mode: aiMode,
        last_purge_at: purged ? new Date().toISOString() : (previous.last_purge_at ?? null),
      },
      description: "Written by every collection run (read-only).",
    },
    { onConflict: "key" },
  );

  log.info("tick.done", { ...summary, sources: sources.map((s) => ({ kind: s.kind, status: s.status, inserted: s.inserted })) });
  return summary;
}
