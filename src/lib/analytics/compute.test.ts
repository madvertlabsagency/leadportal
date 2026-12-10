import { describe, expect, it } from "vitest";
import {
  computeAnalytics,
  dayKey,
  formatHours,
  formatPercent,
  median,
  rangeBounds,
  SERIES_COLORS,
  OTHER_COLOR,
  type AnalyticsLeadRow,
  type AnalyticsMessageRow,
  type AnalyticsRaw,
} from "./compute";
import type { IcpSummary } from "@/lib/leads/types";
import type { MemberOption } from "@/lib/outreach/types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 10 Dec 2026, 12:00 in Dubai (08:00 UTC)
const NOW = Date.parse("2026-12-10T08:00:00Z");
const TZ = "Asia/Dubai";

const icps: IcpSummary[] = [
  { id: "icp-a", slug: "a", name: "Real estate", color: "#111111" },
  { id: "icp-b", slug: "b", name: "Clinics", color: "#222222" },
];
const team: MemberOption[] = [
  { id: "u1", name: "Ali", role: "admin", isActive: true },
  { id: "u2", name: "Sara", role: "sdr", isActive: true },
  { id: "u3", name: "Gone", role: "sdr", isActive: false },
];

let seq = 0;
function lead(patch: Partial<AnalyticsLeadRow> & { ageHours: number }): AnalyticsLeadRow {
  const { ageHours, ...rest } = patch;
  return {
    id: `l${++seq}`,
    createdAt: new Date(NOW - ageHours * HOUR).toISOString(),
    sourceKind: "reddit",
    icpId: "icp-a",
    leadScore: 60,
    scoreTier: "warm",
    status: "new",
    ownerId: null,
    firstTouchAt: null,
    outcome: null,
    outcomePlatform: null,
    lastOutreachPlatform: null,
    isSample: false,
    ...rest,
  };
}

function message(l: AnalyticsLeadRow, patch: Partial<AnalyticsMessageRow> & { ageHours: number }): AnalyticsMessageRow {
  const { ageHours, ...rest } = patch;
  return {
    leadId: l.id,
    sentBy: "u1",
    platform: "linkedin",
    sentAt: new Date(NOW - ageHours * HOUR).toISOString(),
    lead: {
      status: l.status,
      outcome: l.outcome,
      outcomePlatform: l.outcomePlatform,
      lastOutreachPlatform: l.lastOutreachPlatform,
      icpId: l.icpId,
      isSample: l.isSample,
    },
    ...rest,
  };
}

function run(raw: Partial<AnalyticsRaw>, opts: { days?: 7 | 30 | 90; icpFilter?: string | null; includeSamples?: boolean } = {}) {
  return computeAnalytics({
    raw: { leads: [], messages: [], statusEvents: [], truncated: false, ...raw },
    days: opts.days ?? 7,
    now: NOW,
    timezone: TZ,
    icps,
    team,
    icpFilter: opts.icpFilter ?? null,
    includeSamples: opts.includeSamples ?? false,
  });
}

const kpi = (data: ReturnType<typeof run>, key: string) => data.kpis.find((k) => k.key === key)!;

describe("helpers", () => {
  it("median handles empty, odd and even lists", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("dayKey uses the team's time zone", () => {
    // 21:30 UTC on 9 Dec is already 10 Dec in Dubai (UTC+4)
    expect(dayKey("2026-12-09T21:30:00Z", "Asia/Dubai")).toBe("2026-12-10");
    expect(dayKey("2026-12-09T21:30:00Z", "UTC")).toBe("2026-12-09");
  });

  it("rangeBounds gives this period and the one before", () => {
    const b = rangeBounds(7, NOW);
    expect(b.to - b.from).toBe(7 * DAY);
    expect(b.from - b.previousFrom).toBe(7 * DAY);
  });

  it("formatHours picks a readable unit", () => {
    expect(formatHours(null)).toBe("—");
    expect(formatHours(0.25)).toBe("15 min");
    expect(formatHours(0.001)).toBe("1 min");
    expect(formatHours(3.26)).toBe("3.3 h");
    expect(formatHours(30)).toBe("30 h");
    expect(formatHours(72)).toBe("3 days");
    expect(formatHours(24 * 12.4)).toBe("12 days");
  });

  it("formatPercent rounds and shows a dash for no data", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(0.236)).toBe("24%");
  });
});

describe("computeAnalytics", () => {
  it("returns empty but well-formed data with no leads", () => {
    const data = run({});
    expect(data.perDay.days).toHaveLength(7);
    expect(data.perDay.days.at(-1)).toBe("2026-12-10");
    expect(data.perDay.bySource).toEqual([]);
    expect(data.scoreBins).toHaveLength(20);
    expect(data.funnel.map((s) => s.count)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(kpi(data, "replyRate").value).toBeNull();
    expect(kpi(data, "firstTouch").value).toBeNull();
    expect(data.firstTouch.touched).toBe(0);
  });

  it("splits this period from the previous one for KPIs", () => {
    const data = run({
      leads: [
        lead({ ageHours: 2 }),
        lead({ ageHours: 30 }),
        lead({ ageHours: 24 * 8 }), // previous period
        lead({ ageHours: 24 * 20 }), // too old for either
      ],
    });
    expect(kpi(data, "found").value).toBe(2);
    expect(kpi(data, "found").previous).toBe(1);
  });

  it("counts leads per day by source with fixed colors, folding unknown sources into Other", () => {
    const data = run({
      leads: [
        lead({ ageHours: 1, sourceKind: "reddit" }),
        lead({ ageHours: 1, sourceKind: "reddit" }),
        lead({ ageHours: 1, sourceKind: "hackernews" }),
        lead({ ageHours: 49, sourceKind: "manual" }),
      ],
    });
    const reddit = data.perDay.bySource.find((s) => s.key === "reddit")!;
    expect(reddit.values.at(-1)).toBe(2);
    expect(reddit.color).toBe(SERIES_COLORS[4]);
    const other = data.perDay.bySource.find((s) => s.key === "other")!;
    expect(other.color).toBe(OTHER_COLOR);
    expect(other.label).toBe("Other");
    const manual = data.perDay.bySource.find((s) => s.key === "manual")!;
    expect(manual.values.reduce((a, b) => a + b, 0)).toBe(1);
    // Series order follows the fixed slot order, not the counts.
    expect(data.perDay.bySource.map((s) => s.key)).toEqual(["manual", "reddit", "other"]);
  });

  it("colors ICP series with the ICP's own color", () => {
    const data = run({ leads: [lead({ ageHours: 1, icpId: "icp-b" }), lead({ ageHours: 1, icpId: null })] });
    expect(data.perDay.byIcp.find((s) => s.key === "icp-b")).toMatchObject({ label: "Clinics", color: "#222222" });
    expect(data.perDay.byIcp.find((s) => s.key === "none")).toMatchObject({ label: "No ICP", color: OTHER_COLOR });
  });

  it("bins scores in 5-point steps with tiers on the 50 and 75 edges", () => {
    const data = run({
      leads: [lead({ ageHours: 1, leadScore: 49 }), lead({ ageHours: 1, leadScore: 50 }), lead({ ageHours: 1, leadScore: 75 }), lead({ ageHours: 1, leadScore: 100 })],
    });
    const bin = (score: number) => data.scoreBins.find((b) => score >= b.from && score <= b.to)!;
    expect(bin(49)).toMatchObject({ count: 1, tier: "cold" });
    expect(bin(50)).toMatchObject({ count: 1, tier: "warm" });
    expect(bin(75)).toMatchObject({ count: 1, tier: "hot" });
    expect(bin(100)).toMatchObject({ count: 1, tier: "hot" });
  });

  it("builds a funnel that never grows from one step to the next", () => {
    const data = run({
      leads: [
        lead({ ageHours: 5 }), // found only
        lead({ ageHours: 5, status: "contacted", firstTouchAt: new Date(NOW - 4 * HOUR).toISOString() }),
        lead({ ageHours: 5, status: "replied", outcome: "positive" }),
        lead({ ageHours: 5, status: "won", outcome: "meeting" }),
        // "Wrong person" is not a reply, but the lead was still contacted.
        lead({ ageHours: 5, status: "new", outcome: "wrong_contact" }),
        // Moved back to "contacted" later, but the event log shows it reached a meeting.
        lead({ id: "rolled-back", ageHours: 5, status: "contacted" }),
      ],
      statusEvents: [{ leadId: "rolled-back", toValue: "meeting_booked" }],
    });
    const counts = Object.fromEntries(data.funnel.map((s) => [s.key, s.count]));
    expect(counts).toEqual({ found: 6, contacted: 5, replied: 3, meeting_booked: 2, proposal: 1, won: 1 });
    for (let i = 1; i < data.funnel.length; i++) expect(data.funnel[i].count).toBeLessThanOrEqual(data.funnel[i - 1].count);
    expect(data.funnel[1].pctOfFound).toBeCloseTo(5 / 6);
    expect(data.funnel[0].pctOfPrevious).toBeNull();
    expect(kpi(data, "replyRate").value).toBeCloseTo(3 / 5);
  });

  it("credits replies to the channel they answered on", () => {
    const viaWhatsApp = lead({ ageHours: 50, outcome: "positive", outcomePlatform: "whatsapp", lastOutreachPlatform: "whatsapp" });
    const noOutcomePlatform = lead({ ageHours: 50, outcome: "later", lastOutreachPlatform: "email" });
    const silent = lead({ ageHours: 50 });
    const data = run({
      leads: [viaWhatsApp, noOutcomePlatform, silent],
      messages: [
        message(viaWhatsApp, { ageHours: 48, platform: "linkedin" }),
        message(viaWhatsApp, { ageHours: 24, platform: "whatsapp" }),
        message(noOutcomePlatform, { ageHours: 40, platform: "email" }),
        message(silent, { ageHours: 40, platform: "linkedin" }),
      ],
    });
    const byPlatform = Object.fromEntries(data.channels.map((c) => [c.platform, c]));
    expect(byPlatform.linkedin).toMatchObject({ contacted: 2, replied: 0, rate: 0 });
    expect(byPlatform.whatsapp).toMatchObject({ contacted: 1, replied: 1, rate: 1 });
    expect(byPlatform.email).toMatchObject({ contacted: 1, replied: 1 });
    expect(data.channels.map((c) => c.platform)).toEqual(["linkedin", "email", "whatsapp"]);
  });

  it("counts messages from older leads in the period's channel and rep numbers", () => {
    const old = lead({ ageHours: 24 * 40, outcome: "positive", outcomePlatform: "email" });
    const data = run({ leads: [old], messages: [message(old, { ageHours: 3, platform: "email", sentBy: "u2" })] });
    expect(kpi(data, "found").value).toBe(0);
    expect(data.channels).toHaveLength(1);
    expect(data.reps.find((r) => r.id === "u2")).toMatchObject({ messages: 1, contacted: 1, replied: 1, rate: 1 });
  });

  it("gives each rep their messages, replies and first-touch speed; hides inactive reps with no activity", () => {
    const fast = lead({ ageHours: 10, ownerId: "u1", firstTouchAt: new Date(NOW - 9.5 * HOUR).toISOString(), status: "meeting_booked", outcome: "meeting" });
    const slow = lead({ ageHours: 60, ownerId: "u2", firstTouchAt: new Date(NOW - 30 * HOUR).toISOString(), status: "contacted" });
    const data = run({
      leads: [fast, slow],
      messages: [
        message(fast, { ageHours: 9.5, sentBy: "u1" }),
        message(fast, { ageHours: 2, sentBy: "u1", platform: "email" }),
        message(slow, { ageHours: 30, sentBy: "u2" }),
      ],
    });
    expect(data.reps.map((r) => r.id)).toEqual(["u1", "u2"]);
    expect(data.reps[0]).toMatchObject({ messages: 2, contacted: 1, replied: 1, meetings: 1, leadsOwned: 1, medianFirstTouchHours: 0.5 });
    expect(data.reps[1]).toMatchObject({ messages: 1, contacted: 1, replied: 0, rate: 0, medianFirstTouchHours: 30 });
    expect(kpi(data, "firstTouch").value).toBe(15.25);
    expect(data.firstTouch.buckets.find((b) => b.label === "< 1 h")!.count).toBe(1);
    expect(data.firstTouch.buckets.find((b) => b.label === "1–3 days")!.count).toBe(1);
  });

  it("ranks sources by replies and reports score and hot share", () => {
    const data = run({
      leads: [
        lead({ ageHours: 1, sourceKind: "rss", leadScore: 80, scoreTier: "hot" }),
        lead({ ageHours: 1, sourceKind: "rss", leadScore: 60 }),
        lead({ ageHours: 1, sourceKind: "manual", leadScore: 70, outcome: "positive" }),
      ],
    });
    expect(data.sources.map((s) => s.kind)).toEqual(["manual", "rss"]);
    expect(data.sources[1]).toMatchObject({ leads: 2, avgScore: 70, hotShare: 0.5, replied: 0 });
  });

  it("filters by ICP and hides sample leads unless asked", () => {
    const leads = [lead({ ageHours: 1, icpId: "icp-a" }), lead({ ageHours: 1, icpId: "icp-b" }), lead({ ageHours: 1, icpId: "icp-a", isSample: true })];
    expect(kpi(run({ leads }), "found").value).toBe(2);
    expect(run({ leads }).samplesHidden).toBe(1);
    expect(kpi(run({ leads }, { includeSamples: true }), "found").value).toBe(3);
    expect(kpi(run({ leads }, { icpFilter: "icp-b" }), "found").value).toBe(1);
  });

  it("covers every day of a 90-day range once", () => {
    const data = run({}, { days: 90 });
    expect(data.perDay.days).toHaveLength(90);
    expect(new Set(data.perDay.days).size).toBe(90);
  });
});
