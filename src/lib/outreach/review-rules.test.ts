import { describe, expect, it } from "vitest";
import { fillTemplate, hardRules, reviewWithRules, verdictFor } from "./review-rules";

const ctx = {
  platform: "linkedin" as const,
  step: 1,
  companyName: "Pinnacle Gate Realty",
  personName: "Elena Petrova",
  icpName: "Real Estate — UAE",
  signal: "Asking which Dubai agencies deliver real estate buyer leads",
};

describe("message checker (rules)", () => {
  it("scores a personal, relevant, short note with a clear ask highly", () => {
    const review = reviewWithRules(
      "Hi Elena, saw your post about finding buyer leads for the new launch. We helped a Dubai brokerage cut cost per lead by 38% with Meta ads. Open to a quick look?",
      ctx,
    );
    expect(review.score).toBeGreaterThanOrEqual(80);
    expect(review.mode).toBe("rules");
    expect(review.checks.every((c) => c.score >= 0 && c.score <= 10)).toBe(true);
  });

  it("scores a generic blast low", () => {
    const review = reviewWithRules("Dear Sir, we are the best agency. We guarantee 100% results. Buy now!!!", ctx);
    expect(review.score).toBeLessThan(50);
    expect(review.issues.length).toBeGreaterThan(0);
  });

  it("caps LinkedIn notes over 300 characters and monitoring language", () => {
    expect(hardRules("x".repeat(320), ctx).cap).toBeLessThanOrEqual(55);
    expect(hardRules("We have been monitoring your posts and tracking your company", ctx).cap).toBeLessThanOrEqual(50);
  });

  it("asks cold emails for an opt-out line", () => {
    const email = { ...ctx, platform: "email" as const, subject: "Buyer leads for Pinnacle Gate" };
    const without = hardRules("Hi Elena, quick idea about buyer leads for your launch. Worth a call?", email);
    const withOptOut = hardRules("Hi Elena, quick idea about buyer leads for your launch. Worth a call? If this isn't relevant, just reply no.", email);
    expect(without.cap).toBeLessThan(withOptOut.cap);
  });

  it("gives plain-English verdicts", () => {
    expect(verdictFor(85)).toMatch(/Ready/);
    expect(verdictFor(40)).toMatch(/Rewrite/);
  });
});

describe("fillTemplate", () => {
  it("fills placeholders and falls back gracefully", () => {
    const text = fillTemplate("Hi {first_name}, saw {company} in {city}. {their_problem}", {
      personName: "Dana Reyes",
      companyName: "Acme",
      city: null,
      problem: "buyer leads",
    });
    expect(text).toBe("Hi Dana, saw Acme in your area. buyer leads");
    expect(fillTemplate("Hi {first_name}", {})).toBe("Hi there");
  });
});
