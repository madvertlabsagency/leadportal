import { z } from "zod";
import type { ScoreTier } from "./types";

/** Mirrors the `scoring` row in the settings table (editable from Settings). */
export const scoringConfigSchema = z.object({
  tiers: z.object({ hot: z.number().min(0).max(100), warm: z.number().min(0).max(100) }),
  freshness_half_life_hours: z.number().positive(),
  min_freshness: z.number().min(0).max(1),
  contactability: z.object({
    none: z.number().min(0).max(1),
    per_channel: z.number().min(0).max(1),
    max: z.number().min(0).max(1),
  }),
  icp_fit: z.object({
    exact_geo: z.number().min(0).max(1),
    unknown_geo: z.number().min(0).max(1),
    wrong_geo: z.number().min(0).max(1),
  }),
});
export type ScoringConfig = z.infer<typeof scoringConfigSchema>;

export const DEFAULT_SCORING: ScoringConfig = {
  tiers: { hot: 75, warm: 50 },
  freshness_half_life_hours: 72,
  min_freshness: 0.35,
  contactability: { none: 0.55, per_channel: 0.1, max: 1 },
  icp_fit: { exact_geo: 1, unknown_geo: 0.85, wrong_geo: 0.4 },
};

export type ScoreInput = {
  intentScore: number;
  /** When the original post/job/request was published. */
  postedAt: Date | null;
  now?: Date;
  /** Lead country (ISO-2) vs the ICP's target countries. */
  country: string | null;
  icpCountries: readonly string[];
  /** Reachable channels found (email, phone, WhatsApp, LinkedIn profile, website). */
  reachableChannels: number;
};

export type ScoreBreakdown = {
  intent: number;
  freshness: number;
  icp_fit: number;
  contactability: number;
  score: number;
  tier: ScoreTier;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Exponential decay: a signal loses half its freshness every `half_life` hours. */
export function freshnessFactor(postedAt: Date | null, now: Date, cfg: ScoringConfig = DEFAULT_SCORING): number {
  if (!postedAt) return clamp(0.75, cfg.min_freshness, 1); // unknown age: assume a few days old
  const ageHours = Math.max(0, (now.getTime() - postedAt.getTime()) / 3_600_000);
  return clamp(Math.pow(0.5, ageHours / cfg.freshness_half_life_hours), cfg.min_freshness, 1);
}

export function icpFitFactor(country: string | null, icpCountries: readonly string[], cfg = DEFAULT_SCORING): number {
  if (icpCountries.length === 0) return cfg.icp_fit.exact_geo; // ICP has no geographic limit
  if (!country) return cfg.icp_fit.unknown_geo;
  return icpCountries.includes(country.toUpperCase()) ? cfg.icp_fit.exact_geo : cfg.icp_fit.wrong_geo;
}

export function contactabilityFactor(reachableChannels: number, cfg = DEFAULT_SCORING): number {
  const c = cfg.contactability;
  return clamp(c.none + c.per_channel * Math.max(0, reachableChannels), 0, c.max);
}

export function tierForScore(score: number, cfg = DEFAULT_SCORING): ScoreTier {
  if (score >= cfg.tiers.hot) return "hot";
  if (score >= cfg.tiers.warm) return "warm";
  return "cold";
}

/** Lead Score = intent × freshness × ICP fit × contactability, as 0–100. */
export function scoreLead(input: ScoreInput, cfg: ScoringConfig = DEFAULT_SCORING): ScoreBreakdown {
  const intent = clamp(Math.round(input.intentScore), 0, 100);
  const freshness = freshnessFactor(input.postedAt, input.now ?? new Date(), cfg);
  const fit = icpFitFactor(input.country, input.icpCountries, cfg);
  const contactability = contactabilityFactor(input.reachableChannels, cfg);
  const score = clamp(Math.round(intent * freshness * fit * contactability), 0, 100);
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  return {
    intent,
    freshness: round3(freshness),
    icp_fit: round3(fit),
    contactability: round3(contactability),
    score,
    tier: tierForScore(score, cfg),
  };
}
