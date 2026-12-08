import { z } from "zod";
import { AI_MODELS } from "@/config/ai";
import { DEFAULT_SCORING, scoringConfigSchema, type ScoringConfig } from "@/lib/leads/scoring";

/** Mirrors the `ai` row in the settings table. Every field falls back to a safe default. */
export const aiSettingsSchema = z.object({
  classify_model: z.string().min(3).catch(AI_MODELS.classify),
  draft_model: z.string().min(3).catch(AI_MODELS.draft),
  monthly_budget_usd: z.number().min(0).max(10_000).catch(25),
  rules_only_mode: z.boolean().catch(false),
  min_intent_score: z.number().int().min(0).max(100).catch(55),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const DEFAULT_AI_SETTINGS: AiSettings = aiSettingsSchema.parse({});

export function parseAiSettings(value: unknown): AiSettings {
  return aiSettingsSchema.parse(value && typeof value === "object" ? value : {});
}

export function parseScoringSettings(value: unknown): ScoringConfig {
  const parsed = scoringConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_SCORING;
}

/**
 * How the next signal will be classified, and why. `reason` is shown on Source health.
 * Estimated cost per call keeps the budget check conservative.
 */
export const EST_CLASSIFY_COST_USD = 0.001;

export type AiMode = { mode: "ai"; reason: null } | { mode: "rules"; reason: "no_key" | "rules_only" | "budget" | "ai_error" };

export function chooseAiMode(input: {
  hasKey: boolean;
  settings: AiSettings;
  monthSpendUsd: number;
  disabledForRun?: boolean;
}): AiMode {
  if (!input.hasKey) return { mode: "rules", reason: "no_key" };
  if (input.settings.rules_only_mode) return { mode: "rules", reason: "rules_only" };
  if (input.monthSpendUsd + EST_CLASSIFY_COST_USD > input.settings.monthly_budget_usd) return { mode: "rules", reason: "budget" };
  if (input.disabledForRun) return { mode: "rules", reason: "ai_error" };
  return { mode: "ai", reason: null };
}

export const AI_MODE_LABEL: Record<AiMode["reason"] & string, string> = {
  no_key: "No ANTHROPIC_API_KEY — using keyword rules",
  rules_only: "Rules-only mode is on (Settings)",
  budget: "Monthly AI budget reached — using keyword rules until next month",
  ai_error: "AI unavailable this run — using keyword rules",
};
