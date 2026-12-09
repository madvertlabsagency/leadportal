import { describe, expect, it } from "vitest";
import { DRAFT_CHANNELS, DRAFT_CHANNEL_INFO } from "./schemas";
import { rulesDrafts } from "./drafts-rules";

const facts = {
  personName: "Elena Petrova",
  companyName: "Pinnacle Gate Realty",
  icpName: "Real Estate — UAE",
  intentType: "asking_recommendation",
  summary: "Asking which Dubai agencies deliver buyer leads",
  city: "Dubai",
  brandName: "Madvert Labs",
};

describe("built-in drafts", () => {
  for (const tone of ["friendly", "professional", "direct", "casual"] as const) {
    it(`writes every channel within limits (${tone})`, () => {
      const drafts = rulesDrafts(facts, tone);
      expect(drafts.map((d) => d.channel).sort()).toEqual([...DRAFT_CHANNELS].sort());
      for (const d of drafts) {
        const max = DRAFT_CHANNEL_INFO[d.channel].maxChars;
        if (max) expect(d.body.length).toBeLessThanOrEqual(max);
        expect(d.body).not.toMatch(/\{\w+\}/);
        expect(d.body).not.toMatch(/monitor|track(ed|ing) you|scrap/i);
      }
    });
  }

  it("uses their first name, and gives emails a subject and an opt-out", () => {
    const drafts = rulesDrafts(facts, "friendly");
    expect(drafts.find((d) => d.channel === "linkedin_note")?.body).toMatch(/Elena/);
    const email = drafts.find((d) => d.channel === "email")!;
    expect(email.subject).toBeTruthy();
    expect(email.body).toMatch(/won't follow up|reply "no"/i);
  });
});
