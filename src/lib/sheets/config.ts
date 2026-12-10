import { z } from "zod";

/** Google Sheets mirror settings, from environment variables only (never the database). */
export type SheetsConfig = { clientEmail: string; privateKey: string; spreadsheetId: string; tab: string };

const serviceAccountJson = z.object({ client_email: z.string().email(), private_key: z.string().min(100) });

/** Accepts a bare spreadsheet id or the sheet's full URL. */
export function parseSpreadsheetId(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const fromUrl = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(value)?.[1];
  const id = fromUrl ?? value;
  return /^[A-Za-z0-9_-]{20,}$/.test(id) ? id : null;
}

/** Private keys pasted into env settings often arrive with literal "\n" and surrounding quotes. */
export function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
  return key.replace(/\\n/g, "\n").replace(/\r\n/g, "\n");
}

/**
 * Reads either GOOGLE_SERVICE_ACCOUNT_JSON (the whole key file) or GOOGLE_SERVICE_ACCOUNT_EMAIL +
 * GOOGLE_PRIVATE_KEY, plus GOOGLE_SHEET_ID (id or URL) and optional GOOGLE_SHEET_TAB.
 * Returns null (with the reason) when the mirror isn't set up.
 */
export function sheetsConfigFromEnv(env: Record<string, string | undefined> = process.env): { config: SheetsConfig | null; problem: string | null } {
  const spreadsheetId = parseSpreadsheetId(env.GOOGLE_SHEET_ID);
  let clientEmail = env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  let privateKey = env.GOOGLE_PRIVATE_KEY ? normalizePrivateKey(env.GOOGLE_PRIVATE_KEY) : "";
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()) {
    try {
      const parsed = serviceAccountJson.parse(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON));
      clientEmail = parsed.client_email;
      privateKey = normalizePrivateKey(parsed.private_key);
    } catch {
      return { config: null, problem: "GOOGLE_SERVICE_ACCOUNT_JSON isn't a valid service account key file." };
    }
  }
  if (!clientEmail && !privateKey && !spreadsheetId) return { config: null, problem: null };
  if (!clientEmail) return { config: null, problem: "Add GOOGLE_SERVICE_ACCOUNT_EMAIL (or GOOGLE_SERVICE_ACCOUNT_JSON)." };
  if (!privateKey.includes("-----BEGIN PRIVATE KEY-----")) return { config: null, problem: "GOOGLE_PRIVATE_KEY must be the service account's private key (it starts with -----BEGIN PRIVATE KEY-----)." };
  if (!spreadsheetId) return { config: null, problem: "Add GOOGLE_SHEET_ID: the sheet's URL or the id inside it." };
  const tab = (env.GOOGLE_SHEET_TAB?.trim() || "Leads").slice(0, 90);
  return { config: { clientEmail, privateKey, spreadsheetId, tab }, problem: null };
}
