import { describe, expect, it } from "vitest";
import {
  contactabilityFactor,
  DEFAULT_SCORING,
  freshnessFactor,
  icpFitFactor,
  scoreLead,
  scoringConfigSchema,
  tierForScore,
} from "./scoring";

const now = new Date("2026-12-08T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("freshnessFactor", () => {
  it("is 1 for a brand-new signal and halves every half-life", () => {
    expect(freshnessFactor(now, now)).toBe(1);
    expect(freshnessFactor(hoursAgo(72), now)).toBeCloseTo(0.5, 5);
  });
  it("never drops below the configured floor", () => {
    expect(freshnessFactor(hoursAgo(24 * 60), now)).toBe(DEFAULT_SCORING.min_freshness);
  });
  it("treats future timestamps (clock skew) as fresh", () => {
    expect(freshnessFactor(hoursAgo(-5), now)).toBe(1);
  });
  it("assumes a few days old when the post date is unknown", () => {
    expect(freshnessFactor(null, now)).toBe(0.75);
  });
});

describe("icpFitFactor", () => {
  it("rewards the right geography and penalises the wrong one", () => {
    expect(icpFitFactor("US", ["US"])).toBe(1);
    expect(icpFitFactor("us", ["US"])).toBe(1);
    expect(icpFitFactor("GB", ["US"])).toBe(0.4);
    expect(icpFitFactor(null, ["US"])).toBe(0.85);
    expect(icpFitFactor("GB", [])).toBe(1);
  });
});

describe("contactabilityFactor", () => {
  it("grows with each reachable channel up to the cap", () => {
    expect(contactabilityFactor(0)).toBeCloseTo(0.55);
    expect(contactabilityFactor(3)).toBeCloseTo(0.85);
    expect(contactabilityFactor(10)).toBe(1);
    expect(contactabilityFactor(-2)).toBeCloseTo(0.55);
  });
});

describe("scoreLead", () => {
  it("multiplies intent × freshness × fit × contactability", () => {
    const result = scoreLead({ intentScore: 90, postedAt: now, now, country: "US", icpCountries: ["US"], reachableChannels: 3 });
    expect(result.score).toBe(77); // 90 × 1 × 1 × 0.85 = 76.5
    expect(result.tier).toBe("hot");
    expect(result).toMatchObject({ intent: 90, freshness: 1, icp_fit: 1, contactability: 0.85 });
  });

  it("a strong signal from the wrong country is not hot", () => {
    const result = scoreLead({ intentScore: 95, postedAt: now, now, country: "GB", icpCountries: ["AE"], reachableChannels: 5 });
    expect(result.tier).toBe("cold");
  });

  it("clamps out-of-range intent scores", () => {
    expect(scoreLead({ intentScore: 140, postedAt: now, now, country: "US", icpCountries: ["US"], reachableChannels: 9 }).score).toBe(100);
    expect(scoreLead({ intentScore: -5, postedAt: now, now, country: "US", icpCountries: ["US"], reachableChannels: 9 }).score).toBe(0);
  });

  it("old signals decay out of the hot tier", () => {
    const fresh = scoreLead({ intentScore: 92, postedAt: hoursAgo(1), now, country: "AE", icpCountries: ["AE"], reachableChannels: 4 });
    const stale = scoreLead({ intentScore: 92, postedAt: hoursAgo(96), now, country: "AE", icpCountries: ["AE"], reachableChannels: 4 });
    expect(fresh.tier).toBe("hot");
    expect(stale.score).toBeLessThan(fresh.score / 2 + 1);
  });
});

describe("tiers and config", () => {
  it("uses inclusive thresholds", () => {
    expect(tierForScore(75)).toBe("hot");
    expect(tierForScore(74)).toBe("warm");
    expect(tierForScore(50)).toBe("warm");
    expect(tierForScore(49)).toBe("cold");
  });
  it("default config matches the settings schema seeded in the database", () => {
    expect(scoringConfigSchema.parse(DEFAULT_SCORING)).toEqual(DEFAULT_SCORING);
  });
});
