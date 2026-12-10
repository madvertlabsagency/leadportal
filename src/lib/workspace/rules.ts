import { z } from "zod";
import { AI_MODELS, AI_PRICING_PER_MTOK } from "@/config/ai";
import { scoreLead, scoringConfigSchema, type ScoringConfig } from "@/lib/leads/scoring";
import { dailyLimitsSchema } from "@/lib/outreach/constants";

/**
 * The editable workspace rules behind Settings: what each form accepts, checked with zod both
 * in the browser (for instant messages) and again in the server action.
 */

const factor = (label: string) => z.number({ error: `${label}: enter a number` }).min(0, `${label}: use 0 to 1`).max(1, `${label}: use 0 to 1`);

export const scoringInputSchema = scoringConfigSchema
  .extend({
    tiers: z.object({
      hot: z.number().int().min(1, "Hot: 1 to 100").max(100, "Hot: 1 to 100"),
      warm: z.number().int().min(0, "Warm: 0 to 99").max(99, "Warm: 0 to 99"),
    }),
    freshness_half_life_hours: z.number().int("Half-life: whole hours").min(6, "Half-life: 6 hours to 60 days").max(1440, "Half-life: 6 hours to 60 days"),
    min_freshness: factor("Lowest freshness"),
    contactability: z.object({ none: factor("No channels"), per_channel: factor("Per channel"), max: factor("Maximum") }),
    icp_fit: z.object({ exact_geo: factor("Right country"), unknown_geo: factor("Unknown country"), wrong_geo: factor("Other country") }),
    min_intent_score: z.number().int().min(0, "Minimum intent: 0 to 100").max(100, "Minimum intent: 0 to 100"),
  })
  .refine((s) => s.tiers.warm < s.tiers.hot, { message: "The Warm threshold must be below Hot", path: ["tiers", "warm"] })
  .refine((s) => s.contactability.none <= s.contactability.max, { message: "No channels can't be above the maximum", path: ["contactability", "none"] });
export type ScoringInput = z.infer<typeof scoringInputSchema>;

/** Three sample leads so the Scoring tab can show what a change does before saving. */
export const SCORE_EXAMPLES = [
  { label: "Fresh post, right country, 4 ways to reach them", intentScore: 92, ageHours: 2, countryMatch: "exact", channels: 4 },
  { label: "Two-day-old post, country unknown, 1 channel", intentScore: 75, ageHours: 48, countryMatch: "unknown", channels: 1 },
  { label: "Week-old job ad, other country, no channels", intentScore: 70, ageHours: 168, countryMatch: "wrong", channels: 0 },
] as const;

export function previewScores(cfg: ScoringConfig, now = new Date("2026-01-15T12:00:00Z")) {
  return SCORE_EXAMPLES.map((ex) => {
    const result = scoreLead(
      {
        intentScore: ex.intentScore,
        postedAt: new Date(now.getTime() - ex.ageHours * 3_600_000),
        now,
        country: ex.countryMatch === "unknown" ? null : ex.countryMatch === "exact" ? "AE" : "US",
        icpCountries: ["AE"],
        reachableChannels: ex.channels,
      },
      cfg,
    );
    return { ...ex, ...result };
  });
}

export const outreachRulesSchema = z.object({
  followUpDays: z
    .array(z.number().int().min(1, "Follow-ups: 1 to 60 days").max(60, "Follow-ups: 1 to 60 days"))
    .min(1, "Add at least one follow-up day")
    .max(6, "Up to 6 follow-ups")
    .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
  dailyLimits: dailyLimitsSchema,
  assignment: z.object({
    mode: z.enum(["manual", "round_robin"]),
    lock_minutes: z.number().int().min(0, "Lock: 0 to 1,440 minutes").max(1440, "Lock: 0 to 1,440 minutes"),
  }),
  brand: z.object({
    name: z.string().trim().min(2, "Add your brand name").max(60),
    tagline: z.string().trim().max(120).default(""),
    voice: z.string().trim().min(20, "Describe your brand voice in a sentence or two").max(1200, "Keep the brand voice under 1,200 characters"),
  }),
});
export type OutreachRulesInput = z.input<typeof outreachRulesSchema>;

/** Models the AI tab offers. Prices come from config/ai.ts. */
export const MODEL_CHOICES = Object.keys(AI_PRICING_PER_MTOK);

export const aiSettingsInputSchema = z.object({
  monthly_budget_usd: z.number().min(0, "Budget: $0 to $10,000").max(10_000, "Budget: $0 to $10,000"),
  rules_only_mode: z.boolean(),
  classify_model: z.string().refine((m) => MODEL_CHOICES.includes(m), "Pick a model from the list"),
  draft_model: z.string().refine((m) => MODEL_CHOICES.includes(m), "Pick a model from the list"),
});
export type AiSettingsInput = z.infer<typeof aiSettingsInputSchema>;

export const DEFAULT_MODELS = { classify: AI_MODELS.classify, draft: AI_MODELS.draft };

// ---------------------------------------------------------------------------
// AI spend

export type AiSpendRow = { model: string; purpose: string; calls: number; costUsd: number };
export type AiSpendSummary = {
  monthLabel: string;
  spentUsd: number;
  calls: number;
  budgetUsd: number;
  /** Straight-line estimate for the whole month from the days so far. */
  projectedUsd: number;
  byPurpose: { purpose: string; label: string; calls: number; costUsd: number }[];
  byModel: { model: string; calls: number; costUsd: number }[];
};

export const PURPOSE_LABELS: Record<string, string> = {
  classify: "Checking posts (is it a lead?)",
  enrich: "Finding contacts and web searches",
  draft: "Outreach drafts and message scores",
  other: "Other",
};

export function summariseSpend(rows: AiSpendRow[], budgetUsd: number, now = new Date()): AiSpendSummary {
  const spentUsd = rows.reduce((n, r) => n + r.costUsd, 0);
  const calls = rows.reduce((n, r) => n + r.calls, 0);
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const dayFraction = (now.getUTCDate() - 1 + (now.getUTCHours() * 60 + now.getUTCMinutes()) / 1440) / daysInMonth;
  const projectedUsd = dayFraction > 0.03 ? spentUsd / dayFraction : spentUsd;
  const group = <K extends "purpose" | "model">(key: K) => {
    const map = new Map<string, { calls: number; costUsd: number }>();
    for (const r of rows) {
      const g = map.get(r[key]) ?? { calls: 0, costUsd: 0 };
      g.calls += r.calls;
      g.costUsd += r.costUsd;
      map.set(r[key], g);
    }
    return [...map.entries()].sort((a, b) => b[1].costUsd - a[1].costUsd);
  };
  return {
    monthLabel: now.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
    spentUsd,
    calls,
    budgetUsd,
    projectedUsd,
    byPurpose: group("purpose").map(([purpose, g]) => ({ purpose, label: PURPOSE_LABELS[purpose] ?? purpose, ...g })),
    byModel: group("model").map(([model, g]) => ({ model, ...g })),
  };
}
