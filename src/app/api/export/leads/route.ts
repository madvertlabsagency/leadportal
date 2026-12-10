import { z } from "zod";
import { getCurrentMember } from "@/lib/auth";
import { pdfAssets } from "@/lib/export/assets";
import { toCsv } from "@/lib/export/csv";
import { toPdf } from "@/lib/export/pdf";
import {
  describeDateRange,
  describeLeadQuery,
  EXPORT_COLUMNS,
  EXPORT_FORMATS,
  EXPORT_LIMITS,
  exportFileName,
  exportRows,
  COMPLIANCE_NOTE,
  MAX_EXPORT_IDS,
  formatDay,
} from "@/lib/export/table";
import { toXlsx } from "@/lib/export/xlsx";
import { log } from "@/lib/log";
import { parseLeadQuery } from "@/lib/outreach/lead-query";
import { idSchema } from "@/lib/outreach/schemas";
import { getOutreachRepo } from "@/lib/outreach/server";

/**
 * Downloads the Leads view (same filters and sort as the table) or the selected leads as
 * CSV, Excel or a branded PDF report: GET /api/export/leads?format=pdf&tier=hot…[&ids=a,b,c]
 * Signed-in team members only; row-level security decides which leads they can see.
 */
export const maxDuration = 60;

const formatSchema = z.enum(EXPORT_FORMATS);
const idsSchema = z.array(idSchema).min(1).max(MAX_EXPORT_IDS);

const CONTENT_TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

function problem(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function baseUrl(request: Request): string {
  const configured = process.env.APP_URL?.trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (/^https?:\/\/[^\s/]+$/.test(configured.replace(/\/$/, ""))) return configured.replace(/\/$/, "");
  return new URL(request.url).origin;
}

export async function GET(request: Request) {
  const member = await getCurrentMember();
  if (!member) return problem(401, "Please sign in again to export leads.");

  const url = new URL(request.url);
  const format = formatSchema.safeParse(url.searchParams.get("format"));
  if (!format.success) return problem(400, "Pick CSV, Excel or PDF.");
  const rawIds = url.searchParams.get("ids");
  let ids: string[] | null = null;
  if (rawIds !== null) {
    const parsed = idsSchema.safeParse(rawIds.split(",").filter(Boolean));
    if (!parsed.success) return problem(400, `Select between 1 and ${MAX_EXPORT_IDS} leads to export.`);
    ids = [...new Set(parsed.data)];
  }
  const query = parseLeadQuery(url.searchParams);
  const started = Date.now();

  try {
    const repo = await getOutreachRepo();
    const [settings, icps, team] = await Promise.all([repo.settings(), repo.icps(), repo.team()]);
    const timeZone = settings.timezone;
    const { rows: leads, total } = await repo.exportLeads(query, member, { ids, limit: EXPORT_LIMITS[format.data] });
    const now = Date.now();
    const ctx = { baseUrl: baseUrl(request) };
    const filters = describeLeadQuery(query, { icps, team, meId: member.id, timeZone, selection: ids ? ids.length : null });
    const dateRange = describeDateRange(query, leads, timeZone);
    const generatedBy = member.fullName || member.email;
    const fileName = exportFileName(format.data, now, timeZone, Boolean(ids));

    let body: Uint8Array | string;
    if (format.data === "csv") {
      body = toCsv(EXPORT_COLUMNS, exportRows(leads, ctx), timeZone);
    } else if (format.data === "xlsx") {
      body = toXlsx({
        columns: EXPORT_COLUMNS,
        rows: exportRows(leads, ctx),
        timeZone,
        createdAt: new Date(now),
        about: {
          title: "Madvert Labs — lead export",
          lines: [
            { label: "Generated", value: `${formatDay(now, timeZone)} by ${generatedBy} (times in ${timeZone})` },
            { label: "Leads", value: total > leads.length ? `${leads.length} of ${total} (export limit reached)` : String(leads.length) },
            { label: "Date range", value: dateRange },
            ...filters,
            { label: "Note", value: COMPLIANCE_NOTE },
          ],
        },
      });
    } else {
      body = await toPdf({
        leads,
        total,
        title: ids ? "Selected leads" : "Lead report",
        filters,
        dateRange,
        generatedAt: now,
        generatedBy,
        timeZone,
        baseUrl: ctx.baseUrl,
        assets: await pdfAssets(),
      });
    }

    log.info("export.leads", { format: format.data, rows: leads.length, total, selection: Boolean(ids), member: member.id, ms: Date.now() - started });
    return new Response(typeof body === "string" ? body : new Blob([body as BlobPart]), {
      headers: {
        "Content-Type": CONTENT_TYPES[format.data],
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
        "X-Export-Rows": String(leads.length),
        "X-Export-Total": String(total),
      },
    });
  } catch (error) {
    log.error("export.leads_failed", { format: format.data, error: error instanceof Error ? error.message : String(error) });
    return problem(500, error instanceof Error ? error.message : "The export failed. Please try again.");
  }
}
