import { describe, expect, it } from "vitest";
import { generateDemoBacklog } from "@/lib/demo/generator";
import { computeStats, matchesFilter, toStatPoint, upsertLead } from "./filter";
import { DEFAULT_FILTER } from "./types";

const now = new Date("2026-12-08T12:00:00Z");
const leads = generateDemoBacklog(12, 3, now);

describe("matchesFilter", () => {
  it("passes everything with the default filter", () => {
    expect(leads.every((l) => matchesFilter(l, DEFAULT_FILTER))).toBe(true);
  });
  it("filters by ICP, tier and every search word", () => {
    const lead = leads[0];
    expect(matchesFilter(lead, { ...DEFAULT_FILTER, icpId: lead.icp!.id })).toBe(true);
    expect(matchesFilter(lead, { ...DEFAULT_FILTER, icpId: "other" })).toBe(false);
    expect(matchesFilter(lead, { ...DEFAULT_FILTER, tier: lead.scoreTier })).toBe(true);
    const word = lead.companyName!.split(" ")[0].toUpperCase();
    expect(matchesFilter(lead, { ...DEFAULT_FILTER, query: ` ${word} ` })).toBe(true);
    expect(matchesFilter(lead, { ...DEFAULT_FILTER, query: `${word} zzzz` })).toBe(false);
  });
});

describe("computeStats", () => {
  it("only counts the last 24 hours", () => {
    const points = [
      { id: "a", createdAt: "2026-12-08T11:00:00Z", score: 80, tier: "hot" as const, contactable: true },
      { id: "b", createdAt: "2026-12-08T01:00:00Z", score: 60, tier: "warm" as const, contactable: false },
      { id: "c", createdAt: "2026-12-06T11:00:00Z", score: 99, tier: "hot" as const, contactable: true },
    ];
    expect(computeStats(points, now.getTime())).toEqual({ total: 2, hot: 1, avgScore: 70, contactablePct: 50 });
    expect(computeStats([], now.getTime())).toEqual({ total: 0, hot: 0, avgScore: 0, contactablePct: 0 });
  });
  it("derives stat points from leads", () => {
    expect(toStatPoint(leads[0])).toMatchObject({ id: leads[0].id, score: leads[0].leadScore });
  });
});

describe("upsertLead", () => {
  it("keeps newest first and never duplicates", () => {
    const [newest, ...rest] = leads;
    const list = upsertLead(rest, newest);
    expect(list[0].id).toBe(newest.id);
    expect(upsertLead(list, { ...newest, leadScore: 1 })).toHaveLength(list.length);
    expect(upsertLead(list, { ...newest, leadScore: 1 })[0].leadScore).toBe(1);
  });
});
