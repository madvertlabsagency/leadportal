import { z } from "zod";
import { sheetsConfigFromEnv } from "./config";

/** What the portal shows about the Google Sheets mirror. */
export type SheetsStatus = {
  configured: boolean;
  /** Why it isn't working: a missing or wrong setting. */
  problem: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  rows: number | null;
  error: string | null;
  sheetUrl: string | null;
};

/** Stored in settings under "sheets_sync" by each run. */
export const sheetsStateSchema = z
  .object({
    last_attempt_at: z.string().nullable(),
    last_success_at: z.string().nullable(),
    rows: z.number().int().nonnegative().nullable(),
    error: z.string().nullable(),
    sheet_url: z.string().nullable(),
    duration_ms: z.number().nullable(),
    trigger: z.string().nullable(),
  })
  .partial();
export type SheetsState = z.infer<typeof sheetsStateSchema>;

export const SHEETS_STATE_KEY = "sheets_sync";
export const SHEETS_SYNC_INTERVAL_MS = 15 * 60_000;

export function sheetsStatus(stored: unknown, env: Record<string, string | undefined> = process.env): SheetsStatus {
  const { config, problem } = sheetsConfigFromEnv(env);
  const state = sheetsStateSchema.safeParse(stored ?? {});
  const s = state.success ? state.data : {};
  return {
    configured: config !== null,
    problem,
    lastAttemptAt: s.last_attempt_at ?? null,
    lastSuccessAt: s.last_success_at ?? null,
    rows: s.rows ?? null,
    error: s.error ?? null,
    sheetUrl: s.sheet_url ?? (config ? `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/edit` : null),
  };
}

export type SheetsTone = "off" | "ok" | "error" | "waiting";

/** Green when the last run worked, red when it failed (or a setting is wrong), amber before the first run. */
export function sheetsTone(status: SheetsStatus): SheetsTone {
  if (!status.configured) return status.problem ? "error" : "off";
  if (status.error && (!status.lastSuccessAt || (status.lastAttemptAt ?? "") > status.lastSuccessAt)) return "error";
  return status.lastSuccessAt ? "ok" : "waiting";
}
