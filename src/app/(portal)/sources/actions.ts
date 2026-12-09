"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { HttpError, PoliteHttp, RobotsDisallowedError } from "@/connectors/http";
import { parseFeed } from "@/connectors/feed-parser";
import { getConnector, notReadyReason } from "@/connectors/registry";
import { feedEntrySchema } from "@/connectors/rss";
import { getCurrentMember, type CurrentMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { log } from "@/lib/log";
import { runTick } from "@/lib/pipeline/tick";
import { hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstIssue, type ActionResult } from "@/lib/team/schemas";

const DEMO: ActionResult = { ok: false, error: "Demo mode: connect Supabase to manage real sources." };

type Guard = { ok: true; me: CurrentMember } | { ok: false; result: ActionResult };

async function guard(role: "manager" | "admin"): Promise<Guard> {
  if (isDemoMode) return { ok: false, result: DEMO };
  const me = await getCurrentMember();
  const allowed = role === "admin" ? me?.role === "admin" : me?.role === "admin" || me?.role === "manager";
  if (!me || !allowed) {
    return { ok: false, result: { ok: false, error: role === "admin" ? "Only admins can do this." : "Only managers and admins can do this." } };
  }
  return { ok: true, me };
}

const idSchema = z.uuid("Unknown source");

export async function setSourceEnabled(input: { id: string; enabled: boolean }): Promise<ActionResult> {
  const parsed = z.object({ id: idSchema, enabled: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const g = await guard("manager");
  if (!g.ok) return g.result;

  const supabase = await createSupabaseServerClient();
  const { data: source } = await supabase.from("sources").select("kind, name, config").eq("id", parsed.data.id).maybeSingle();
  if (!source) return { ok: false, error: "Source not found." };
  const connector = getConnector(source.kind as string);
  if (parsed.data.enabled && (!connector || !connector.scheduled) && source.kind !== "manual") {
    return { ok: false, error: "This source has no collector yet, so it can't be switched on." };
  }
  const notReady = parsed.data.enabled ? notReadyReason(source.kind as string, source.config, process.env) : null;
  if (notReady) return { ok: false, error: notReady };
  const { error } = await supabase
    .from("sources")
    .update({ is_enabled: parsed.data.enabled, ...(parsed.data.enabled ? { consecutive_failures: 0 } : {}) })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: "Couldn't save. Please try again." };
  log.info("sources.toggled", { by: g.me.id, kind: source.kind, enabled: parsed.data.enabled });
  refresh();
  return { ok: true, message: `${source.name} is ${parsed.data.enabled ? "on" : "off"}.` };
}

const updateConfigSchema = z.object({
  id: idSchema,
  runEveryMinutes: z.number().int().min(5).max(1440),
  config: z.record(z.string(), z.unknown()),
});

export async function updateSourceConfig(input: z.input<typeof updateConfigSchema>): Promise<ActionResult> {
  const parsed = updateConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const g = await guard("manager");
  if (!g.ok) return g.result;

  const supabase = await createSupabaseServerClient();
  const { data: source } = await supabase.from("sources").select("kind, config").eq("id", parsed.data.id).maybeSingle();
  if (!source) return { ok: false, error: "Source not found." };
  const connector = getConnector(source.kind as string);
  if (!connector) return { ok: false, error: "This source has no settings yet." };

  // Validate with the connector's own schema; keep unknown keys that were already stored.
  const merged = { ...(source.config as Record<string, unknown>), ...parsed.data.config };
  const valid = connector.configSchema.safeParse(merged);
  if (!valid.success) {
    const issue = valid.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join(" → ")})` : "";
    return { ok: false, error: `${issue?.message ?? "Invalid settings"}${where}` };
  }
  const { error } = await supabase
    .from("sources")
    .update({ config: { ...merged, ...(valid.data as Record<string, unknown>) }, run_every_minutes: parsed.data.runEveryMinutes })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: "Couldn't save. Please try again." };
  log.info("sources.config_updated", { by: g.me.id, kind: source.kind });
  refresh();
  return { ok: true, message: "Saved." };
}

export type FeedTestResult =
  | { ok: true; title: string | null; items: number; recent: number; sample: string[] }
  | { ok: false; error: string };

/** Fetches a feed once (politely, robots.txt included) so people can check a URL before saving it. */
export async function testFeed(input: { url: string }): Promise<FeedTestResult> {
  const parsed = z.object({ url: feedEntrySchema.shape.url }).safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const g = await guard("manager");
  if (!g.ok) return { ok: false, error: g.result.ok ? "" : g.result.error };
  try {
    const http = new PoliteHttp({ deadline: Date.now() + 20_000, retries: 1 });
    const res = await http.get(parsed.data.url);
    if (res.status < 200 || res.status >= 300) return { ok: false, error: `The address returned HTTP ${res.status}.` };
    const feed = parseFeed(res.text);
    const fortnight = Date.now() - 14 * 86_400_000;
    return {
      ok: true,
      title: feed.title,
      items: feed.items.length,
      recent: feed.items.filter((i) => !i.publishedAt || i.publishedAt.getTime() >= fortnight).length,
      sample: feed.items.slice(0, 3).map((i) => i.title ?? "(untitled)"),
    };
  } catch (err) {
    if (err instanceof RobotsDisallowedError) return { ok: false, error: "This site's robots.txt does not allow automated readers, so we won't use it." };
    if (err instanceof HttpError) return { ok: false, error: err.message };
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't read that feed." };
  }
}

export type RunNowResult =
  | { ok: true; message: string; fetched: number; inserted: number; accepted: number; rejected: number }
  | { ok: false; error: string };

/** "Run now": collect one source immediately, then process whatever is waiting. */
export async function runSourceNow(input: { id?: string }): Promise<RunNowResult> {
  const parsed = z.object({ id: idSchema.optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const g = await guard("manager");
  if (!g.ok) return { ok: false, error: g.result.ok ? "" : g.result.error };
  if (!hasAdminCredentials()) return { ok: false, error: "Running collectors needs SUPABASE_SECRET_KEY on the server (see README)." };

  try {
    const summary = await runTick({ trigger: `manual:${g.me.id}`, sourceId: parsed.data.id, budgetMs: 50_000 });
    const run = summary.sources[0];
    refresh();
    if (parsed.data.id && !run) return { ok: false, error: "That source is already running. Try again in a minute." };
    if (run?.status === "error") return { ok: false, error: run.error ?? "The run failed." };
    const fetched = summary.sources.reduce((n, s) => n + s.fetched, 0);
    const inserted = summary.sources.reduce((n, s) => n + s.inserted, 0);
    const researched = summary.enrichment?.attempted ?? 0;
    const contacts = researched ? ` Researched ${researched} compan${researched === 1 ? "y" : "ies"} for contacts.` : "";
    return {
      ok: true,
      message:
        (run
          ? `${run.name}: ${fetched} items, ${inserted} new. ${summary.processed.accepted} new lead${summary.processed.accepted === 1 ? "" : "s"}.`
          : `Processed the queue: ${summary.processed.accepted} new lead${summary.processed.accepted === 1 ? "" : "s"}, ${summary.processed.rejected} filtered out.`) +
        contacts,
      fetched,
      inserted,
      accepted: summary.processed.accepted,
      rejected: summary.processed.rejected,
    };
  } catch (err) {
    log.error("sources.run_now_failed", { by: g.me.id, error: err instanceof Error ? err.message : String(err) });
    return { ok: false, error: err instanceof Error ? err.message : "The run failed." };
  }
}

const scheduleSchema = z.object({
  appUrl: z.url({ protocol: /^https$/, message: "The portal address must start with https://" }),
  everyMinutes: z.number().int().min(5).max(60),
});

export async function enableAutomaticCollection(input: z.input<typeof scheduleSchema>): Promise<ActionResult> {
  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const g = await guard("admin");
  if (!g.ok) return g.result;
  const origin = new URL(parsed.data.appUrl).origin;
  if (/localhost|127\.0\.0\.1/.test(origin)) {
    return { ok: false, error: "Supabase can't reach localhost. Turn this on from your live portal address." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("schedule_collectors", { p_app_url: origin, p_every_minutes: parsed.data.everyMinutes });
  if (error) {
    log.error("sources.schedule_failed", { by: g.me.id, code: error.code, message: error.message });
    if (error.message.includes("MADVERT_SCHEDULER_UNAVAILABLE")) {
      return { ok: false, error: "Enable the pg_cron and pg_net extensions in Supabase (Database → Extensions), then try again." };
    }
    if (error.code === "PGRST202") return { ok: false, error: "Run the Phase 2 database update first (README → step 6.1)." };
    return { ok: false, error: error.message };
  }
  log.info("sources.scheduled", { by: g.me.id, origin, every: parsed.data.everyMinutes });
  refresh();
  return { ok: true, message: `Automatic collection is on: every ${parsed.data.everyMinutes} minutes.` };
}

export async function disableAutomaticCollection(): Promise<ActionResult> {
  const g = await guard("admin");
  if (!g.ok) return g.result;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("unschedule_collectors");
  if (error) return { ok: false, error: error.message };
  log.info("sources.unscheduled", { by: g.me.id });
  refresh();
  return { ok: true, message: "Automatic collection is off. Use Run now to collect by hand." };
}
