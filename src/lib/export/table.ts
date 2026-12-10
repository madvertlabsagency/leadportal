import { countryName, INTENT_LABELS, sourceLabel, STATUS_LABELS, TIER_LABELS } from "@/lib/leads/format";
import type { IcpSummary } from "@/lib/leads/types";
import { OUTCOME_INFO, PLATFORM_LABELS } from "@/lib/outreach/constants";
import { HAS_CHANNELS, SORT_LABELS, type LeadQuery } from "@/lib/outreach/lead-query";
import type { LeadListItem, MemberOption } from "@/lib/outreach/types";

export const EXPORT_FORMATS = ["csv", "xlsx", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Most rows one export returns. A PDF is a report to read, so it stops sooner. */
export const EXPORT_LIMITS: Record<ExportFormat, number> = { csv: 5000, xlsx: 5000, pdf: 500 };
/** Most leads one "export selected" can name. */
export const MAX_EXPORT_IDS = 500;

export type ExportValue = string | number | null;
export type ExportColumn = {
  key: string;
  header: string;
  kind: "text" | "number" | "date" | "url";
  /** Spreadsheet column width, in characters. */
  width: number;
  value: (lead: LeadListItem, ctx: ExportContext) => ExportValue;
};
export type ExportContext = { baseUrl: string };

const urgency = { high: "High", medium: "Medium", low: "Low" } as const;

/** Short provenance label for an email: says plainly when it is a pattern guess. */
export function emailType(note: string | undefined): string {
  if (!note) return "Unknown";
  if (note.startsWith("guessed")) return note.includes("accepts mail") ? "Guessed (domain takes mail)" : "Guessed";
  if (note.startsWith("published")) return "Public";
  if (note === "company address") return "Company address";
  if (note === "added by your team") return "Added by team";
  return "Unknown";
}

export const EXPORT_COLUMNS: ExportColumn[] = [
  { key: "company", header: "Company", kind: "text", width: 28, value: (l) => l.companyName },
  { key: "contact", header: "Contact name", kind: "text", width: 22, value: (l) => l.personName },
  { key: "role", header: "Role", kind: "text", width: 20, value: (l) => l.personRole },
  { key: "icp", header: "ICP", kind: "text", width: 18, value: (l) => l.icp?.name ?? null },
  { key: "score", header: "Score", kind: "number", width: 8, value: (l) => l.leadScore },
  { key: "tier", header: "Tier", kind: "text", width: 8, value: (l) => TIER_LABELS[l.scoreTier] },
  { key: "intent", header: "Intent", kind: "text", width: 18, value: (l) => INTENT_LABELS[l.intentType] ?? l.intentType },
  { key: "urgency", header: "Urgency", kind: "text", width: 10, value: (l) => urgency[l.urgency] ?? l.urgency },
  { key: "status", header: "Stage", kind: "text", width: 16, value: (l) => STATUS_LABELS[l.status] },
  { key: "outcome", header: "Response", kind: "text", width: 18, value: (l) => (l.outcome ? OUTCOME_INFO[l.outcome].label : null) },
  { key: "owner", header: "Owner", kind: "text", width: 18, value: (l) => l.owner?.name ?? null },
  { key: "email", header: "Email", kind: "text", width: 28, value: (l) => l.channels.email?.value ?? null },
  { key: "email_type", header: "Email type", kind: "text", width: 16, value: (l) => (l.channels.email ? emailType(l.channels.email.note) : null) },
  { key: "phone", header: "Phone", kind: "text", width: 18, value: (l) => l.channels.phone?.value ?? null },
  { key: "whatsapp", header: "WhatsApp", kind: "text", width: 18, value: (l) => l.channels.whatsapp?.value ?? null },
  { key: "linkedin", header: "LinkedIn", kind: "url", width: 36, value: (l) => l.channels.linkedin?.value ?? null },
  { key: "linkedin_type", header: "LinkedIn type", kind: "text", width: 16, value: (l) => l.channels.linkedin?.note ?? null },
  { key: "website", header: "Website", kind: "url", width: 30, value: (l) => l.channels.website?.value ?? null },
  { key: "country", header: "Country", kind: "text", width: 16, value: (l) => (l.country ? countryName(l.country) : null) },
  { key: "city", header: "City", kind: "text", width: 14, value: (l) => l.city },
  { key: "source", header: "Source", kind: "text", width: 16, value: (l) => sourceLabel(l.sourceKind) },
  { key: "source_url", header: "Source link", kind: "url", width: 36, value: (l) => l.sourceUrl },
  { key: "signal_at", header: "Signal posted", kind: "date", width: 17, value: (l) => l.signalPostedAt },
  { key: "found_at", header: "Found", kind: "date", width: 17, value: (l) => l.createdAt },
  { key: "summary", header: "Summary", kind: "text", width: 60, value: (l) => l.summary },
  { key: "evidence", header: "Evidence", kind: "text", width: 60, value: (l) => l.evidenceQuote },
  { key: "messages", header: "Messages sent", kind: "number", width: 10, value: (l) => l.outreachCount },
  { key: "last_outreach_at", header: "Last outreach", kind: "date", width: 17, value: (l) => l.lastOutreachAt },
  { key: "last_channel", header: "Last channel", kind: "text", width: 14, value: (l) => (l.lastOutreachPlatform ? PLATFORM_LABELS[l.lastOutreachPlatform] : null) },
  { key: "next_follow_up", header: "Next follow-up", kind: "date", width: 17, value: (l) => l.nextFollowUpAt },
  { key: "portal", header: "Portal link", kind: "url", width: 40, value: (l, ctx) => `${ctx.baseUrl}/leads/${l.id}` },
];

export function exportRows(leads: LeadListItem[], ctx: ExportContext, columns: ExportColumn[] = EXPORT_COLUMNS): ExportValue[][] {
  return leads.map((lead) => columns.map((c) => c.value(lead, ctx)));
}

// ---- Dates, in the team's time zone

type WallClock = { year: number; month: number; day: number; hour: number; minute: number };

export function wallClock(iso: string, timeZone: string): WallClock | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/** "2026-12-10 14:05" in the team's time zone. */
export function formatDateTime(iso: string, timeZone: string): string {
  const w = wallClock(iso, timeZone);
  if (!w) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${w.year}-${p(w.month)}-${p(w.day)} ${p(w.hour)}:${p(w.minute)}`;
}

/** "10 Dec 2026" in the team's time zone. */
export function formatDay(iso: string | number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

/** Excel's date serial (days since 1899-12-30) for the moment's wall-clock time in the team's zone. */
export function excelSerial(iso: string, timeZone: string): number | null {
  const w = wallClock(iso, timeZone);
  if (!w) return null;
  const utc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  return (utc - Date.UTC(1899, 11, 30)) / 86_400_000;
}

// ---- What the export contains, in words (for the PDF header and the spreadsheet's About sheet)

const HAS_LABELS: Record<(typeof HAS_CHANNELS)[number], string> = { email: "Has email", phone: "Has phone", linkedin: "Has LinkedIn", whatsapp: "Has WhatsApp" };

export function describeLeadQuery(
  query: LeadQuery,
  ctx: { icps: IcpSummary[]; team: MemberOption[]; meId: string; timeZone: string; selection: number | null },
): { label: string; value: string }[] {
  if (ctx.selection !== null) return [{ label: "Leads", value: `${ctx.selection} selected by hand` }];
  const out: { label: string; value: string }[] = [];
  if (query.q) out.push({ label: "Search", value: `“${query.q}”` });
  if (query.icp) out.push({ label: "ICP", value: ctx.icps.find((i) => i.id === query.icp)?.name ?? "Unknown ICP" });
  if (query.tier) out.push({ label: "Tier", value: TIER_LABELS[query.tier] });
  if (query.status.length) out.push({ label: "Stage", value: query.status.map((s) => STATUS_LABELS[s]).join(", ") });
  if (query.owner !== "all") {
    const owner =
      query.owner === "me" ? "Me" : query.owner === "unassigned" ? "Unassigned" : (ctx.team.find((m) => m.id === query.owner)?.name ?? "A team member");
    out.push({ label: "Owner", value: owner });
  }
  if (query.source) out.push({ label: "Source", value: sourceLabel(query.source) });
  if (query.origin !== "all") out.push({ label: "Origin", value: query.origin === "intent" ? "Found by the portal" : "Outside outreach" });
  if (query.has.length) out.push({ label: "Contact", value: query.has.map((h) => HAS_LABELS[h]).join(", ") });
  if (query.outcome) out.push({ label: "Response", value: query.outcome === "none" ? "No response yet" : OUTCOME_INFO[query.outcome].label });
  if (query.followUp === "due") out.push({ label: "Follow-up", value: "Due now" });
  if (query.country) out.push({ label: "Country", value: countryName(query.country) });
  if (!out.length) out.push({ label: "Filters", value: "None (all leads)" });
  out.push({ label: "Sorted by", value: SORT_LABELS[query.sort] });
  return out;
}

/** The date range a report covers: the filter's, or else the span of the leads in it. */
export function describeDateRange(query: LeadQuery, leads: LeadListItem[], timeZone: string): string {
  const day = (ymd: string) => formatDay(`${ymd}T12:00:00Z`, "UTC");
  if (query.from && query.to) return `${day(query.from)} – ${day(query.to)}`;
  if (query.from) return `From ${day(query.from)}`;
  if (query.to) return `Up to ${day(query.to)}`;
  if (!leads.length) return "All time";
  const times = leads.map((l) => Date.parse(l.createdAt)).filter(Number.isFinite);
  const first = formatDay(Math.min(...times), timeZone);
  const last = formatDay(Math.max(...times), timeZone);
  return first === last ? `Found ${first}` : `Found ${first} – ${last}`;
}

/** "madvert-leads-2026-12-10.csv" */
export function exportFileName(format: ExportFormat, now: number, timeZone: string, selection: boolean): string {
  const w = wallClock(new Date(now).toISOString(), timeZone)!;
  const p = (n: number) => String(n).padStart(2, "0");
  const ext = format === "xlsx" ? "xlsx" : format;
  return `madvert-${selection ? "selected-leads" : "leads"}-${w.year}-${p(w.month)}-${p(w.day)}.${ext}`;
}

export const COMPLIANCE_NOTE =
  "Business contact information only. Emails marked “guessed” are pattern guesses — verify before sending. Honour opt-outs and do-not-contact requests (CAN-SPAM, UAE PDPL).";
