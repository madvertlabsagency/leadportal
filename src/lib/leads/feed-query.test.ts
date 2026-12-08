import { describe, expect, it, vi } from "vitest";
import { mapFeedRow, mapFeedRows } from "./feed-query";

const baseRow = {
  id: "lead-1",
  created_at: "2026-12-08T10:00:00+00:00",
  company_name: "SunPeak Solar",
  person_name: "Mike Alvarez",
  person_role: "Owner",
  country: "US",
  city: "Phoenix",
  intent_type: "looking_for_agency",
  intent_score: 91,
  urgency: "high",
  lead_score: 82,
  score_tier: "hot",
  summary: "Wants Meta ads",
  evidence_quote: "Need more solar leads",
  source_kind: "reddit",
  source_url: "https://reddit.com/r/solar/comments/abc",
  signal_posted_at: null,
  status: "new",
  owner_id: null,
  is_sample: false,
  icp: { id: "icp-1", slug: "solar-usa", name: "Solar — USA", color: "#e8a400" },
  company: { website: "sunpeak.com", email: "hi@sunpeak.com", phone: null },
  contact: null,
};

describe("mapFeedRow", () => {
  it("maps a PostgREST row with embeds into a feed lead", () => {
    const lead = mapFeedRow(baseRow);
    expect(lead).toMatchObject({ id: "lead-1", companyName: "SunPeak Solar", scoreTier: "hot", intentType: "looking_for_agency" });
    expect(lead.icp?.slug).toBe("solar-usa");
    expect(lead.channels.email?.value).toBe("hi@sunpeak.com");
    expect(lead.channels.post?.href).toBe("https://reddit.com/r/solar/comments/abc");
    expect(lead.channels.linkedin?.note).toBe("LinkedIn search");
  });

  it("accepts to-one embeds returned as arrays", () => {
    const lead = mapFeedRow({ ...baseRow, icp: [baseRow.icp], company: [] });
    expect(lead.icp?.id).toBe("icp-1");
    expect(lead.channels.website).toBeNull();
  });

  it("falls back safely on unknown enum values from newer schema versions", () => {
    const lead = mapFeedRow({ ...baseRow, intent_type: "brand_new_type", score_tier: "lukewarm", status: "archived" });
    expect(lead).toMatchObject({ intentType: "other", scoreTier: "cold", status: "new" });
  });

  it("skips malformed rows instead of breaking the feed", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const leads = mapFeedRows([baseRow, { id: 42 }, { ...baseRow, id: "lead-2" }]);
    expect(leads.map((l) => l.id)).toEqual(["lead-1", "lead-2"]);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});
