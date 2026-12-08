/** Cost estimates shown in the UI (safe to import in the browser). Claude web search: $10 per 1,000 searches. */
export const USD_PER_WEB_SEARCH = 0.01;
/** Tokens for one AI web search run (Haiku, a few search results), roughly. */
const TOKENS_USD_PER_RUN = 0.01;

export function aiSearchRunCostUsd(searchesPerRun: number): number {
  return searchesPerRun * USD_PER_WEB_SEARCH + TOKENS_USD_PER_RUN;
}

export function aiSearchMonthlyCostUsd(searchesPerRun: number, everyMinutes: number): number {
  const runsPerMonth = (1440 / Math.max(5, everyMinutes)) * 30;
  return aiSearchRunCostUsd(searchesPerRun) * runsPerMonth;
}
