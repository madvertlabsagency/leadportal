import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentMember } from "@/lib/auth";
import { EXPORT_COLUMNS, exportRows, formatDateTime } from "@/lib/export/table";
import type { FetchLike } from "@/lib/http/retry";
import { log } from "@/lib/log";
import { DEFAULT_LEAD_QUERY } from "@/lib/outreach/lead-query";
import { SupabaseOutreachRepo } from "@/lib/outreach/supabase-repo";
import { sheetsConfigFromEnv } from "./config";
import { mirrorToSheet, SheetsClient, type SheetCell } from "./google";
import { SHEETS_STATE_KEY, SHEETS_SYNC_INTERVAL_MS, sheetsStateSchema, type SheetsState } from "./status";

/** Most leads the mirror holds (newest first). */
export const SHEETS_MAX_ROWS = 10_000;
/** Google allows 50,000 characters per cell; long summaries are cut well before that. */
const MAX_CELL = 5_000;

const SYSTEM: CurrentMember = { id: "00000000-0000-0000-0000-000000000000", email: "system@portal", fullName: "Portal", role: "admin", avatarUrl: null };

export type SheetsSyncResult =
  | { status: "not_configured"; problem: string | null }
  | { status: "skipped"; reason: string }
  | { status: "ok"; rows: number; sheetUrl: string }
  | { status: "error"; error: string };

function baseUrl(): string {
  const configured = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (configured && /^https?:\/\//.test(configured)) return configured;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "";
}

/**
 * One-way mirror of the portal's leads (not sample or do-not-contact ones) into a Google Sheet
 * tab. Runs from the scheduler at most every 15 minutes, or now when someone presses "Sync now".
 * `db` must be able to read every lead (the service-role client).
 */
export async function syncLeadsToSheets(db: SupabaseClient, opts: { trigger: string; force?: boolean; fetch?: FetchLike; now?: () => number }): Promise<SheetsSyncResult> {
  const { config, problem } = sheetsConfigFromEnv();
  if (!config) return { status: "not_configured", problem };
  const now = opts.now ?? Date.now;

  const stored = await db.from("settings").select("value").eq("key", SHEETS_STATE_KEY).maybeSingle();
  const previous: SheetsState = sheetsStateSchema.safeParse(stored.data?.value ?? {}).data ?? {};
  if (!opts.force && previous.last_attempt_at && now() - Date.parse(previous.last_attempt_at) < SHEETS_SYNC_INTERVAL_MS) {
    return { status: "skipped", reason: "synced recently" };
  }

  const started = now();
  const save = async (state: SheetsState) => {
    const { error } = await db
      .from("settings")
      .upsert({ key: SHEETS_STATE_KEY, value: { ...previous, ...state }, description: "Google Sheets mirror status (written by the portal)." }, { onConflict: "key" });
    if (error) log.warn("sheets.status_save_failed", { error: error.message });
  };

  try {
    const repo = new SupabaseOutreachRepo(db);
    const settings = await repo.settings();
    const { rows: leads } = await repo.exportLeads({ ...DEFAULT_LEAD_QUERY, sort: "newest" }, SYSTEM, { ids: null, limit: SHEETS_MAX_ROWS });
    const real = leads.filter((l) => !l.isSample);
    const values: SheetCell[][] = [
      EXPORT_COLUMNS.map((c) => c.header),
      ...exportRows(real, { baseUrl: baseUrl() }).map((row) =>
        row.map((value, i) => {
          if (value === null) return "";
          if (EXPORT_COLUMNS[i].kind === "date" && typeof value === "string") return formatDateTime(value, settings.timezone);
          return typeof value === "string" && value.length > MAX_CELL ? `${value.slice(0, MAX_CELL)}…` : value;
        }),
      ),
    ];
    const client = new SheetsClient(config, opts.fetch);
    const { sheetId } = await mirrorToSheet(client, config.tab, values);
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/edit#gid=${sheetId}`;
    await save({ last_attempt_at: new Date(started).toISOString(), last_success_at: new Date(now()).toISOString(), rows: real.length, error: null, sheet_url: sheetUrl, duration_ms: now() - started, trigger: opts.trigger });
    log.info("sheets.synced", { rows: real.length, ms: now() - started, trigger: opts.trigger });
    return { status: "ok", rows: real.length, sheetUrl };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await save({ last_attempt_at: new Date(started).toISOString(), error: message.slice(0, 300), duration_ms: now() - started, trigger: opts.trigger });
    log.error("sheets.sync_failed", { error: message, trigger: opts.trigger });
    return { status: "error", error: message };
  }
}
