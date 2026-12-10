import { createSign } from "node:crypto";
import { fetchWithRetry, HttpError, type FetchLike } from "@/lib/http/retry";
import type { SheetsConfig } from "./config";

/**
 * Minimal Google Sheets API v4 client for a service account (official API, free quota:
 * 300 requests a minute per project). Signs a JWT with node:crypto, swaps it for an access
 * token, and writes values with valueInputOption=RAW so nothing is ever run as a formula.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

export type SheetCell = string | number;

const b64url = (input: string | Buffer) => Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

export function signServiceAccountJwt(config: Pick<SheetsConfig, "clientEmail" | "privateKey">, nowSeconds: number): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: config.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(config.privateKey))}`;
}

/** Explains Google's errors in plain words. */
export function explainGoogleError(status: number, body: string): string {
  let message = "";
  try {
    const json = JSON.parse(body) as { error?: { message?: string; status?: string } | string; error_description?: string };
    message = typeof json.error === "string" ? (json.error_description ?? json.error) : (json.error?.message ?? "");
  } catch {
    message = body.slice(0, 200);
  }
  if (status === 403 || /permission|caller does not have/i.test(message)) return "The service account can't edit this sheet. Share the sheet with the service account's email as Editor.";
  if (status === 404) return "Sheet not found. Check GOOGLE_SHEET_ID.";
  if (/invalid_grant|invalid jwt|signature/i.test(message)) return "Google rejected the service account key. Paste the key again (GOOGLE_PRIVATE_KEY or GOOGLE_SERVICE_ACCOUNT_JSON).";
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(message)) return "Turn on the Google Sheets API for the service account's Google Cloud project.";
  if (status === 429) return "Google is rate-limiting the sheet. It will retry on the next run.";
  return `Google Sheets error ${status}${message ? `: ${message}` : ""}`;
}

let tokenCache: { key: string; token: string; expiresAt: number } | null = null;

export class SheetsClient {
  constructor(
    private readonly config: SheetsConfig,
    private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init),
    private readonly now: () => number = Date.now,
  ) {}

  private async token(): Promise<string> {
    const cacheKey = `${this.config.clientEmail}`;
    if (tokenCache && tokenCache.key === cacheKey && tokenCache.expiresAt - 60_000 > this.now()) return tokenCache.token;
    const assertion = signServiceAccountJwt(this.config, Math.floor(this.now() / 1000));
    const res = await fetchWithRetry(
      TOKEN_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      },
      { fetch: this.fetchImpl },
    );
    const body = await res.text();
    if (!res.ok) throw new HttpError(explainGoogleError(res.status, body), res.status, body);
    const json = JSON.parse(body) as { access_token?: string; expires_in?: number };
    if (!json.access_token) throw new Error("Google didn't return an access token.");
    tokenCache = { key: cacheKey, token: json.access_token, expiresAt: this.now() + (json.expires_in ?? 3600) * 1000 };
    return json.access_token;
  }

  private async call<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<T> {
    const token = await this.token();
    const res = await fetchWithRetry(
      `${API}/${encodeURIComponent(this.config.spreadsheetId)}${path}`,
      {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { fetch: this.fetchImpl, timeoutMs: 30_000 },
    );
    const text = await res.text();
    if (!res.ok) throw new HttpError(explainGoogleError(res.status, text), res.status, text);
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** The tab's id and grid size, or null if it doesn't exist yet. */
  async findTab(title: string): Promise<{ sheetId: number; rowCount: number; columnCount: number } | null> {
    const meta = await this.call<{ sheets?: { properties: { sheetId: number; title: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[] }>(
      "GET",
      "?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))",
    );
    const tab = meta.sheets?.find((s) => s.properties.title === title);
    if (!tab) return null;
    return { sheetId: tab.properties.sheetId, rowCount: tab.properties.gridProperties?.rowCount ?? 0, columnCount: tab.properties.gridProperties?.columnCount ?? 0 };
  }

  async batchUpdate(requests: unknown[]): Promise<{ replies?: { addSheet?: { properties: { sheetId: number } } }[] }> {
    return this.call("POST", ":batchUpdate", { requests });
  }

  async writeValues(range: string, values: SheetCell[][]): Promise<void> {
    await this.call("PUT", `/values/${encodeURIComponent(range)}?valueInputOption=RAW`, { range, majorDimension: "ROWS", values });
  }

  async clearValues(range: string): Promise<void> {
    await this.call("POST", `/values/${encodeURIComponent(range)}:clear`, {});
  }
}

/** 'Leads'!A1 — the tab name quoted, with apostrophes doubled. */
export function a1(tab: string, range: string): string {
  return `'${tab.replace(/'/g, "''")}'!${range}`;
}

export function columnName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Replaces the tab's contents with `values` (header first): creates the tab if needed, grows the
 * grid, styles and freezes the header, writes, then clears any rows left from a longer run.
 */
export async function mirrorToSheet(client: SheetsClient, tab: string, values: SheetCell[][]): Promise<{ sheetId: number }> {
  const rows = Math.max(values.length, 2);
  const cols = Math.max(values[0]?.length ?? 1, 1);
  let found = await client.findTab(tab);
  let sheetId: number;
  if (!found) {
    const res = await client.batchUpdate([{ addSheet: { properties: { title: tab, gridProperties: { rowCount: rows, columnCount: cols, frozenRowCount: 1 } } } }]);
    sheetId = res.replies?.[0]?.addSheet?.properties.sheetId ?? 0;
    found = { sheetId, rowCount: rows, columnCount: cols };
  } else {
    sheetId = found.sheetId;
  }
  await client.batchUpdate([
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { rowCount: Math.max(found.rowCount, rows), columnCount: Math.max(found.columnCount, cols), frozenRowCount: 1 } },
        fields: "gridProperties(rowCount,columnCount,frozenRowCount)",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
        cell: { userEnteredFormat: { backgroundColor: { red: 0.043, green: 0.071, blue: 0.125 }, textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } } } },
        fields: "userEnteredFormat(backgroundColor,textFormat)",
      },
    },
  ]);
  await client.writeValues(a1(tab, "A1"), values);
  if (found.rowCount > values.length) {
    await client.clearValues(a1(tab, `A${values.length + 1}:${columnName(Math.max(found.columnCount, cols) - 1)}${found.rowCount}`));
  }
  return { sheetId };
}
