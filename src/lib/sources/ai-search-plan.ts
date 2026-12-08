/**
 * Which ICP and which market an AI web search run covers. Pure and client-safe (the source
 * editor shows the same shares the scheduler uses).
 *
 * Runs follow a fixed, evenly spread sequence built from the weights (smooth weighted round-robin),
 * so over time each ICP gets its share of runs, and each ICP's visits cycle through its markets
 * by the market weights. Weights are defaults from the Madvert ICP playbook and are editable per source.
 */

/** Default share of runs per ICP slug (the playbook priorities). ICPs not listed get DEFAULT_ICP_WEIGHT. */
export const DEFAULT_ICP_WEIGHTS: Record<string, number> = {
  "real-estate": 30,
  "interior-design": 30,
  solar: 20,
  "hvac-home-services": 10,
  "service-businesses": 5,
  "ecommerce-dtc": 5,
};
export const DEFAULT_ICP_WEIGHT = 10;

export type MarketId = "gcc" | "us" | "uk" | "other";

/** Markets group an ICP's countries; each run searches one market. */
export const MARKETS: Record<MarketId, { label: string; countries: string[] | null }> = {
  gcc: { label: "UAE & GCC", countries: ["AE", "SA", "QA", "KW", "BH", "OM"] },
  us: { label: "USA", countries: ["US"] },
  uk: { label: "UK", countries: ["GB"] },
  /** Any country outside the three main markets. */
  other: { label: "Other countries", countries: null },
};
export const MARKET_IDS = Object.keys(MARKETS) as MarketId[];

/** Default market split (the playbook's geographic focus). */
export const DEFAULT_MARKET_WEIGHTS: Record<MarketId, number> = { gcc: 50, us: 30, uk: 20, other: 10 };

export function marketOf(country: string): MarketId {
  const code = country.toUpperCase();
  return (MARKET_IDS.find((id) => MARKETS[id].countries?.includes(code)) ?? "other") as MarketId;
}

/**
 * Smooth weighted round-robin: one full cycle in which every item appears in proportion to its
 * weight, spread out (30/30/20 → A B C A B A B C…, not A A A B B B…). Weights are reduced by their
 * common divisor so the cycle stays short. Items with weight 0 never appear.
 */
export function weightedCycle<T>(items: { item: T; weight: number }[]): T[] {
  const live = items.filter((i) => i.weight > 0).map((i) => ({ ...i, weight: Math.round(i.weight) })).filter((i) => i.weight > 0);
  if (live.length === 0) return [];
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = live.reduce((g, i) => gcd(g, i.weight), live[0].weight);
  const weights = live.map((i) => i.weight / divisor);
  const total = weights.reduce((a, b) => a + b, 0);
  const current = weights.map(() => 0);
  const out: T[] = [];
  for (let step = 0; step < total; step++) {
    let best = 0;
    for (let i = 0; i < weights.length; i++) {
      current[i] += weights[i];
      if (current[i] > current[best]) best = i;
    }
    current[best] -= total;
    out.push(live[best].item);
  }
  return out;
}

export type PlanIcp = { slug: string; name: string; countries: string[] };

export function icpWeight(slug: string, weights: Record<string, number> | undefined): number {
  return weights?.[slug] ?? DEFAULT_ICP_WEIGHTS[slug] ?? DEFAULT_ICP_WEIGHT;
}

/** Share of runs (0–1) each ICP gets with these weights. */
export function icpShares(icps: { slug: string }[], weights: Record<string, number> | undefined): Map<string, number> {
  const total = icps.reduce((n, icp) => n + Math.max(0, icpWeight(icp.slug, weights)), 0);
  return new Map(icps.map((icp) => [icp.slug, total > 0 ? Math.max(0, icpWeight(icp.slug, weights)) / total : 0]));
}

/** The ICP's countries grouped into markets (an ICP with no countries is searched worldwide, as "other"). */
export function marketsFor(icp: PlanIcp): { id: MarketId; countries: string[] }[] {
  const groups = new Map<MarketId, string[]>();
  for (const country of icp.countries) {
    const id = marketOf(country);
    groups.set(id, [...(groups.get(id) ?? []), country.toUpperCase()]);
  }
  if (groups.size === 0) return [{ id: "other", countries: [] }];
  return MARKET_IDS.filter((id) => groups.has(id)).map((id) => ({ id, countries: groups.get(id)! }));
}

export type RunPlan<T extends PlanIcp> = {
  icp: T;
  market: MarketId;
  marketLabel: string;
  /** ISO-2 codes this run targets. Empty = anywhere. */
  countries: string[];
};

/**
 * The plan for run number `slot` (any integer; consecutive slots walk the cycle).
 * Each ICP's n-th visit uses its n-th market in that ICP's market cycle, so markets rotate per ICP.
 */
export function planRun<T extends PlanIcp>(
  icps: T[],
  slot: number,
  options: { icpWeights?: Record<string, number>; marketWeights?: Partial<Record<MarketId, number>> } = {},
): RunPlan<T> | null {
  const cycle = weightedCycle(icps.map((icp) => ({ item: icp, weight: icpWeight(icp.slug, options.icpWeights) })));
  if (cycle.length === 0) return null;
  const n = Math.max(0, Math.floor(slot));
  const position = n % cycle.length;
  const icp = cycle[position];

  // How many times this ICP came up before this slot: full cycles plus earlier positions in this one.
  const perCycle = cycle.filter((x) => x === icp).length;
  const visit = Math.floor(n / cycle.length) * perCycle + cycle.slice(0, position).filter((x) => x === icp).length;

  const markets = marketsFor(icp);
  const marketCycle = weightedCycle(
    markets.map((m) => ({ item: m, weight: options.marketWeights?.[m.id] ?? DEFAULT_MARKET_WEIGHTS[m.id] })),
  );
  // Every market weighted 0: fall back to all of the ICP's countries at once.
  const market = marketCycle.length ? marketCycle[visit % marketCycle.length] : { id: "other" as const, countries: icp.countries };
  return {
    icp,
    market: market.id,
    marketLabel: marketCycle.length ? MARKETS[market.id].label : "All its countries",
    countries: market.countries,
  };
}
