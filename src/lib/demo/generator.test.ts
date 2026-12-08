import { describe, expect, it } from "vitest";
import { createRng, DEMO_ICPS, generateDemoBacklog, generateSampleLead } from "./generator";

describe("sample lead generator", () => {
  const now = new Date("2026-12-08T12:00:00Z");

  it("is deterministic for a seed", () => {
    expect(generateSampleLead(createRng(42), { now })).toEqual(generateSampleLead(createRng(42), { now }));
  });

  it("produces safe, clearly fictional contact data", () => {
    const rng = createRng(1);
    for (let i = 0; i < 200; i++) {
      const s = generateSampleLead(rng, { now });
      expect(s.company.domain.endsWith(".example")).toBe(true);
      expect(s.lead.is_sample).toBe(true);
      expect(s.lead.evidence_quote.split(/\s+/).length).toBeLessThanOrEqual(25);
      expect(s.lead.evidence_quote).not.toMatch(/\{\w+\}/); // every placeholder filled
      if (s.company.country === "US" && s.company.phone) expect(s.company.phone).toMatch(/555-01\d\d$/);
      for (const url of [s.company.instagram_url, s.company.facebook_url, s.company.x_url, s.lead.source_url]) {
        if (url) expect(new URL(url).hostname).toMatch(/(^|\.)example(\.com)?$/);
      }
      expect(s.lead.lead_score).toBeGreaterThanOrEqual(0);
      expect(s.lead.lead_score).toBeLessThanOrEqual(100);
    }
  });

  it("covers every seeded ICP", () => {
    const rng = createRng(9);
    const slugs = new Set(Array.from({ length: 60 }, () => generateSampleLead(rng, { now }).icpSlug));
    expect([...slugs].sort()).toEqual(DEMO_ICPS.map((i) => i.slug).sort());
  });

  it("builds a newest-first demo backlog", () => {
    const backlog = generateDemoBacklog(10, 7, now);
    expect(backlog).toHaveLength(10);
    const times = backlog.map((l) => Date.parse(l.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(new Set(backlog.map((l) => l.id)).size).toBe(10);
  });
});
