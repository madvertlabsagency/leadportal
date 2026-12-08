/**
 * AI configuration. Model names live here (and can be overridden by the `ai` row in the
 * `settings` table) so they are never scattered through the code.
 * Prices are USD per million tokens (Anthropic first-party API), used for the budget meter.
 */
export const AI_MODELS = {
  /** High-volume classification + extraction. */
  classify: process.env.AI_CLASSIFY_MODEL ?? "claude-haiku-5-5",
  /** Outreach message drafting. */
  draft: process.env.AI_DRAFT_MODEL ?? "claude-sonnet-5-5",
} as const;

export const AI_PRICING_PER_MTOK: Record<string, { input: number; output: number }> = {
  // Haiku 5.5 price applies to prompts up to 100K tokens — classification prompts are far smaller.
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
};

/** Claude's web search tool: $10 per 1,000 searches, on top of tokens. */
export { USD_PER_WEB_SEARCH as WEB_SEARCH_USD_PER_SEARCH } from "@/lib/sources/cost";

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = AI_PRICING_PER_MTOK[model];
  if (!price) return 0;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
