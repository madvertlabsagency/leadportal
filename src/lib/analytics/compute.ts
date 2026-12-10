import { sourceLabel, STATUS_LABELS } from "@/lib/leads/format";
import type { IcpSummary, LeadStatus } from "@/lib/leads/types";
import { OUTCOME_INFO, PLATFORM_LABELS, PLATFORMS, type Outcome, type Platform } from "@/lib/outreach/constants";
import type { MemberOption } from "@/lib/outreach/types";

/**
 * Analytics, computed from plain rows so the same maths runs on Supabase data and demo data,
 * and is unit-tested. Every number is for the leads FOUND in the chosen period (a cohort),
 * except activity numbers (messages sent), which count what happened in the period.
 */

export const ANALYTICS_RANGES = [7, 30, 90] as const;
export type AnalyticsRangeDays = (typeof ANALYTICS_RANGES)[number];

export type AnalyticsLeadRow = {
  id: string;
  createdAt: string;
  sourceKind: string;
  icpId: string | null;
  leadScore: number;
  scoreTier: "hot" | "warm" | "cold";
  status: LeadStatus;
  ownerId: string | null;
  firstTouchAt: string | null;
  outcome: Outcome | null;
  outcomePlatform: Platform | null;
  lastOutreachPlatform: Platform | null;
  isSample: boolean;
};
/** What a message needs to know about its lead (which may have been found before the period). */
export type AnalyticsMessageLead = {
  status: LeadStatus;
  outcome: Outcome | null;
  outcomePlatform: Platform | null;
  lastOutreachPlatform: Platform | null;
  icpId: string | null;
  isSample: boolean;
};
export type AnalyticsMessageRow = { leadId: string; sentBy: string | null; platform: Platform; sentAt: string; lead: AnalyticsMessageLead };
export type AnalyticsStatusEvent = { leadId: string; toValue: string };
export type AnalyticsRaw = {
  leads: AnalyticsLeadRow[];
  messages: AnalyticsMessageRow[];
  statusEvents: AnalyticsStatusEvent[];
  /** True when a safety cap stopped the download (the numbers then cover the newest rows only). */
  truncated: boolean;
};

export type Kpi = {
  key: "found" | "contacted" | "replyRate" | "meetings" | "won" | "firstTouch";
  label: string;
  value: number | null;
  previous: number | null;
  format: "count" | "percent" | "hours";
  /** Whether a higher number is good news (time to first touch: lower is better). */
  upIsGood: boolean;
  hint: string;
};
export type DaySeries = { key: string; label: string; color: string; values: number[] };
export type ScoreBin = { from: number; to: number; count: number; tier: "hot" | "warm" | "cold" };
export type FunnelStep = { key: string; label: string; count: number; pctOfFound: number | null; pctOfPrevious: number | null };
export type ChannelRow = { platform: Platform; label: string; contacted: number; replied: number; rate: number | null };
export type RepRow = {
  id: string;
  name: string;
  role: string;
  leadsOwned: number;
  messages: number;
  contacted: number;
  replied: number;
  rate: number | null;
  meetings: number;
  won: number;
  medianFirstTouchHours: number | null;
};
export type SourceRow = { kind: string; label: string; leads: number; avgScore: number | null; hotShare: number | null; contacted: number; replied: number; won: number };

export type AnalyticsData = {
  days: AnalyticsRangeDays;
  from: string;
  to: string;
  timezone: string;
  kpis: Kpi[];
  perDay: { days: string[]; bySource: DaySeries[]; byIcp: DaySeries[] };
  scoreBins: ScoreBin[];
  funnel: FunnelStep[];
  channels: ChannelRow[];
  reps: RepRow[];
  sources: SourceRow[];
  firstTouch: { buckets: { label: string; count: number }[]; medianHours: number | null; touched: number };
  samplesHidden: number;
  truncated: boolean;
};

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Categorical slots (validated: adjacent pairs clear CVD ΔE 8 on white). Fixed per source, never by rank. */
export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] as const;
export const OTHER_COLOR = "#9aa3b2";
const SOURCE_SLOT: Record<string, number> = {
  ai_search: 0,
  google_alerts: 1,
  manual: 2,
  ats: 3,
  reddit: 4,
  rss: 5,
  ai_jobs: 6,
  outreach: 7,
};

/** Stage order for the funnel. Lost / Not a fit are endings, not stages. */
const STAGE_RANK: Partial<Record<LeadStatus, number>> = {
  new: 0,
  researching: 1,
  contacted: 2,
  connected: 3,
  replied: 4,
  meeting_booked: 5,
  proposal: 6,
  won: 7,
};

export function isReplyOutcome(outcome: Outcome | null): boolean {
  return outcome !== null && OUTCOME_INFO[outcome].isReply;
}

function reachedRank(lead: AnalyticsLeadRow, eventRanks: Map<string, number>): number {
  let rank = STAGE_RANK[lead.status] ?? 0;
  rank = Math.max(rank, eventRanks.get(lead.id) ?? 0);
  // Any recorded first touch or answer means the lead was contacted.
  if (lead.firstTouchAt || lead.outcome) rank = Math.max(rank, 2);
  if (isReplyOutcome(lead.outcome) && lead.outcome !== "wrong_contact") rank = Math.max(rank, 4);
  if (lead.outcome === "meeting") rank = Math.max(rank, 5);
  return rank;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function ratio(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

/** "2026-12-10" for a moment, in the team's time zone. */
export function dayKey(at: number | string | Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

export function rangeBounds(days: AnalyticsRangeDays, now: number) {
  const to = now;
  const from = now - days * DAY;
  return { from, to, previousFrom: from - days * DAY };
}

type CohortStats = { found: number; contacted: number; replied: number; meetings: number; won: number; firstTouchHours: number[] };

function cohortStats(leads: AnalyticsLeadRow[], eventRanks: Map<string, number>): CohortStats {
  const stats: CohortStats = { found: leads.length, contacted: 0, replied: 0, meetings: 0, won: 0, firstTouchHours: [] };
  for (const lead of leads) {
    const rank = reachedRank(lead, eventRanks);
    if (rank >= 2) stats.contacted++;
    if (isReplyOutcome(lead.outcome) || rank >= 4) stats.replied++;
    if (rank >= 5) stats.meetings++;
    if (lead.status === "won") stats.won++;
    if (lead.firstTouchAt) {
      const hours = (Date.parse(lead.firstTouchAt) - Date.parse(lead.createdAt)) / HOUR;
      if (hours >= 0) stats.firstTouchHours.push(hours);
    }
  }
  return stats;
}

export function computeAnalytics(input: {
  raw: AnalyticsRaw;
  days: AnalyticsRangeDays;
  now: number;
  timezone: string;
  icps: IcpSummary[];
  team: MemberOption[];
  icpFilter?: string | null;
  includeSamples: boolean;
}): AnalyticsData {
  const { raw, days, now, timezone, icps, team } = input;
  const { from, to, previousFrom } = rangeBounds(days, now);

  const visible = raw.leads.filter((l) => (input.includeSamples || !l.isSample) && (!input.icpFilter || l.icpId === input.icpFilter));
  const samplesHidden = input.includeSamples ? 0 : raw.leads.filter((l) => l.isSample).length;
  const inRange = (iso: string, a: number, b: number) => {
    const t = Date.parse(iso);
    return t >= a && t < b;
  };
  const cohort = visible.filter((l) => inRange(l.createdAt, from, to));
  const previous = visible.filter((l) => inRange(l.createdAt, previousFrom, from));

  const eventRanks = new Map<string, number>();
  for (const e of raw.statusEvents) {
    const rank = STAGE_RANK[e.toValue as LeadStatus];
    if (rank !== undefined && rank > (eventRanks.get(e.leadId) ?? -1)) eventRanks.set(e.leadId, rank);
  }

  const now_ = cohortStats(cohort, eventRanks);
  const prev = cohortStats(previous, eventRanks);
  const replyRate = ratio(now_.replied, now_.contacted);
  const prevReplyRate = ratio(prev.replied, prev.contacted);
  const kpis: Kpi[] = [
    { key: "found", label: "Leads found", value: now_.found, previous: prev.found, format: "count", upIsGood: true, hint: "New leads in this period" },
    { key: "contacted", label: "Contacted", value: now_.contacted, previous: prev.contacted, format: "count", upIsGood: true, hint: "Of those leads, how many got a first message" },
    { key: "replyRate", label: "Reply rate", value: replyRate, previous: prevReplyRate, format: "percent", upIsGood: true, hint: "Contacted leads that answered (any answer)" },
    { key: "meetings", label: "Meetings booked", value: now_.meetings, previous: prev.meetings, format: "count", upIsGood: true, hint: "Leads that reached Meeting booked or later" },
    { key: "won", label: "Won", value: now_.won, previous: prev.won, format: "count", upIsGood: true, hint: "Leads marked Won" },
    {
      key: "firstTouch",
      label: "Time to first touch",
      value: median(now_.firstTouchHours),
      previous: median(prev.firstTouchHours),
      format: "hours",
      upIsGood: false,
      hint: "Median time from finding a lead to the first message",
    },
  ];

  // ---- Leads per day, by source and by ICP
  const dayList: string[] = [];
  for (let t = from + 1; t <= to + 1; t += DAY) {
    const key = dayKey(Math.min(t, to), timezone);
    if (dayList[dayList.length - 1] !== key) dayList.push(key);
  }
  const lastKey = dayKey(to, timezone);
  if (dayList[dayList.length - 1] !== lastKey) dayList.push(lastKey);
  while (dayList.length > days) dayList.shift();
  const dayIndex = new Map(dayList.map((d, i) => [d, i]));

  const sourceCounts = new Map<string, number[]>();
  const icpCounts = new Map<string, number[]>();
  for (const lead of cohort) {
    const i = dayIndex.get(dayKey(lead.createdAt, timezone));
    if (i === undefined) continue;
    const s = SOURCE_SLOT[lead.sourceKind] !== undefined ? lead.sourceKind : "other";
    if (!sourceCounts.has(s)) sourceCounts.set(s, new Array(dayList.length).fill(0));
    sourceCounts.get(s)![i]++;
    const icpKey = lead.icpId ?? "none";
    if (!icpCounts.has(icpKey)) icpCounts.set(icpKey, new Array(dayList.length).fill(0));
    icpCounts.get(icpKey)![i]++;
  }
  const bySource: DaySeries[] = [...sourceCounts.entries()]
    .sort(([a], [b]) => (SOURCE_SLOT[a] ?? 99) - (SOURCE_SLOT[b] ?? 99))
    .map(([key, values]) => ({
      key,
      label: key === "other" ? "Other" : sourceLabel(key),
      color: key === "other" ? OTHER_COLOR : SERIES_COLORS[SOURCE_SLOT[key]],
      values,
    }));
  const icpOrder = new Map(icps.map((icp, i) => [icp.id, i]));
  const byIcp: DaySeries[] = [...icpCounts.entries()]
    .sort(([a], [b]) => (icpOrder.get(a) ?? 99) - (icpOrder.get(b) ?? 99))
    .map(([key, values]) => {
      const icp = icps.find((i) => i.id === key);
      return { key, label: icp?.name ?? "No ICP", color: icp?.color ?? OTHER_COLOR, values };
    });

  // ---- Score distribution (5-point bins so the 50 / 75 tier lines fall on bin edges)
  const scoreBins: ScoreBin[] = Array.from({ length: 20 }, (_, i) => {
    const lo = i * 5;
    return { from: lo, to: i === 19 ? 100 : lo + 4, count: 0, tier: lo >= 75 ? "hot" : lo >= 50 ? "warm" : "cold" };
  });
  for (const lead of cohort) scoreBins[Math.min(19, Math.max(0, Math.floor(lead.leadScore / 5)))].count++;

  // ---- Funnel
  const reached = (min: number) => cohort.filter((l) => reachedRank(l, eventRanks) >= min).length;
  const steps: { key: string; label: string; count: number }[] = [
    { key: "found", label: "Found", count: cohort.length },
    { key: "contacted", label: STATUS_LABELS.contacted, count: reached(2) },
    { key: "replied", label: STATUS_LABELS.replied, count: now_.replied },
    { key: "meeting_booked", label: STATUS_LABELS.meeting_booked, count: reached(5) },
    { key: "proposal", label: STATUS_LABELS.proposal, count: reached(6) },
    { key: "won", label: STATUS_LABELS.won, count: now_.won },
  ];
  const funnel: FunnelStep[] = steps.map((s, i) => ({
    ...s,
    pctOfFound: ratio(s.count, cohort.length),
    pctOfPrevious: i === 0 ? null : ratio(s.count, steps[i - 1].count),
  }));

  // ---- Messages in the period (activity), for channels and reps. Leads found earlier count too.
  const periodMessages = raw.messages.filter(
    (m) =>
      (input.includeSamples || !m.lead.isSample) &&
      (!input.icpFilter || m.lead.icpId === input.icpFilter) &&
      inRange(m.sentAt, from, to),
  );
  const messageLead = new Map(periodMessages.map((m) => [m.leadId, m.lead]));
  const answered = (id: string) => isReplyOutcome(messageLead.get(id)?.outcome ?? null);

  const channelLeads = new Map<Platform, Set<string>>();
  for (const m of periodMessages) {
    if (!channelLeads.has(m.platform)) channelLeads.set(m.platform, new Set());
    channelLeads.get(m.platform)!.add(m.leadId);
  }
  const channels: ChannelRow[] = PLATFORMS.filter((p) => channelLeads.has(p)).map((platform) => {
    const ids = [...channelLeads.get(platform)!];
    const replied = ids.filter((id) => {
      const lead = messageLead.get(id);
      if (!lead || !isReplyOutcome(lead.outcome)) return false;
      // Credit the channel they answered on; records without one use the last channel used.
      return (lead.outcomePlatform ?? lead.lastOutreachPlatform) === platform;
    }).length;
    return { platform, label: PLATFORM_LABELS[platform], contacted: ids.length, replied, rate: ratio(replied, ids.length) };
  });

  // ---- Reps
  const firstMessageBy = new Map<string, AnalyticsMessageRow>();
  for (const m of [...periodMessages].sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt))) {
    if (!firstMessageBy.has(m.leadId)) firstMessageBy.set(m.leadId, m);
  }
  const reps: RepRow[] = team
    .filter((member) => member.isActive || periodMessages.some((m) => m.sentBy === member.id))
    .map((member) => {
      const mine = periodMessages.filter((m) => m.sentBy === member.id);
      const contactedIds = [...new Set(mine.map((m) => m.leadId))];
      const repliedIds = contactedIds.filter(answered);
      const owned = cohort.filter((l) => l.ownerId === member.id);
      const touchHours = cohort
        .filter((l) => l.firstTouchAt && firstMessageBy.get(l.id)?.sentBy === member.id)
        .map((l) => (Date.parse(l.firstTouchAt!) - Date.parse(l.createdAt)) / HOUR)
        .filter((h) => h >= 0);
      return {
        id: member.id,
        name: member.name,
        role: member.role,
        leadsOwned: owned.length,
        messages: mine.length,
        contacted: contactedIds.length,
        replied: repliedIds.length,
        rate: ratio(repliedIds.length, contactedIds.length),
        meetings: contactedIds.filter((id) => {
          const lead = messageLead.get(id);
          return lead ? (STAGE_RANK[lead.status] ?? 0) >= 5 || lead.outcome === "meeting" || (eventRanks.get(id) ?? 0) >= 5 : false;
        }).length,
        won: contactedIds.filter((id) => messageLead.get(id)?.status === "won").length,
        medianFirstTouchHours: median(touchHours),
      };
    })
    .sort((a, b) => b.messages - a.messages || b.leadsOwned - a.leadsOwned || a.name.localeCompare(b.name));

  // ---- Sources
  const bySourceKind = new Map<string, AnalyticsLeadRow[]>();
  for (const lead of cohort) {
    if (!bySourceKind.has(lead.sourceKind)) bySourceKind.set(lead.sourceKind, []);
    bySourceKind.get(lead.sourceKind)!.push(lead);
  }
  const sources: SourceRow[] = [...bySourceKind.entries()]
    .map(([kind, leads]) => ({
      kind,
      label: sourceLabel(kind),
      leads: leads.length,
      avgScore: leads.length ? Math.round(leads.reduce((n, l) => n + l.leadScore, 0) / leads.length) : null,
      hotShare: ratio(leads.filter((l) => l.scoreTier === "hot").length, leads.length),
      contacted: leads.filter((l) => reachedRank(l, eventRanks) >= 2).length,
      replied: leads.filter((l) => isReplyOutcome(l.outcome) || reachedRank(l, eventRanks) >= 4).length,
      won: leads.filter((l) => l.status === "won").length,
    }))
    .sort((a, b) => b.replied - a.replied || b.leads - a.leads);

  // ---- Time to first touch
  const buckets = [
    { label: "< 1 h", max: 1 },
    { label: "1–4 h", max: 4 },
    { label: "4–24 h", max: 24 },
    { label: "1–3 days", max: 72 },
    { label: "3–7 days", max: 168 },
    { label: "> 7 days", max: Infinity },
  ].map((b) => ({ ...b, count: 0 }));
  for (const hours of now_.firstTouchHours) buckets.find((b) => hours < b.max)!.count++;

  return {
    days,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    timezone,
    kpis,
    perDay: { days: dayList, bySource, byIcp },
    scoreBins,
    funnel,
    channels,
    reps,
    sources,
    firstTouch: { buckets: buckets.map(({ label, count }) => ({ label, count })), medianHours: median(now_.firstTouchHours), touched: now_.firstTouchHours.length },
    samplesHidden,
    truncated: raw.truncated,
  };
}

/** "3 h", "1.5 days", "45 min" */
export function formatHours(hours: number | null): string {
  if (hours === null) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
  const d = hours / 24;
  return `${d < 10 ? Math.round(d * 10) / 10 : Math.round(d)} days`;
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}
