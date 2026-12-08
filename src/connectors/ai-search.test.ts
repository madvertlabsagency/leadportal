import { describe, expect, it } from "vitest";
import { TEST_ICPS } from "@/lib/pipeline/__fixtures__/icps";
import type { IcpRule } from "@/lib/pipeline/types";
import { STARTER_ICPS } from "@/lib/setup/starter-data";
import { icpShares, planRun, weightedCycle } from "@/lib/sources/ai-search-plan";
import { aiSearchMonthlyCostUsd, aiSearchRunCostUsd } from "@/lib/sources/cost";
import {
  AI_SEARCH_BLOCKED_DOMAINS,
  aiSearchConfigSchema,
  aiSearchConnector,
  buildSearchPrompt,
  citiesForPlan,
  extractFindings,
  parseRelativeAge,
  planSearch,
  runSlot,
} from "./ai-search";
import { PoliteHttp } from "./http";
import { ConnectorConfigError, type ConnectorContext, type WebSearchBlock, type WebSearchRequest } from "./types";

const NOW = new Date("2026-12-08T12:00:00Z");
const config = aiSearchConfigSchema.parse({});
const PLAYBOOK: IcpRule[] = STARTER_ICPS.map((icp) => ({ ...icp, id: `id-${icp.slug}`, is_active: true }));
const bySlug = (slug: string) => PLAYBOOK.find((i) => i.slug === slug)!;

function tally<T>(items: T[]): Map<T, number> {
  const out = new Map<T, number>();
  for (const item of items) out.set(item, (out.get(item) ?? 0) + 1);
  return out;
}

const RESULTS: WebSearchBlock = {
  type: "results",
  results: [
    { url: "https://forum.solarinstallers.example/t/need-leads-az", title: "Need more residential leads in AZ", pageAge: "2 days ago" },
    { url: "https://www.contractortalk.example/threads/solar-marketing?utm_source=x", title: "Solar marketing agency recs?", pageAge: "December 1, 2026" },
    { url: "https://news.example.com/solar-industry-2026", title: "Solar outlook 2026", pageAge: "2026-11-30" },
    { url: "https://old.example.org/2023-thread", title: "Old thread", pageAge: "2023-04-01" },
  ],
};

function answer(items: unknown[], citations: { url: string; citedText: string }[] = []): WebSearchBlock[] {
  return [
    RESULTS,
    { type: "text", text: "Here is what I found:\n```json\n" + JSON.stringify(items).slice(0, 40), citations: [] },
    {
      type: "text",
      text: JSON.stringify(items).slice(40) + "\n```",
      citations: citations.map((c) => ({ ...c, title: null })),
    },
  ];
}

describe("AI web search", () => {
  it("spreads weighted turns evenly (smooth weighted round-robin)", () => {
    const cycle = weightedCycle([
      { item: "a", weight: 30 },
      { item: "b", weight: 30 },
      { item: "c", weight: 20 },
      { item: "d", weight: 10 },
      { item: "e", weight: 5 },
      { item: "f", weight: 5 },
      { item: "off", weight: 0 },
    ]);
    expect(cycle).toHaveLength(20);
    expect(Object.fromEntries(tally(cycle))).toEqual({ a: 6, b: 6, c: 4, d: 2, e: 1, f: 1 });
    expect(cycle.some((x, i) => i > 0 && x === cycle[i - 1])).toBe(false);
    expect(weightedCycle([{ item: "x", weight: 0 }])).toEqual([]);
  });

  it("gives each playbook ICP its priority share, and rotates each ICP through its markets", () => {
    const plans = Array.from({ length: 200 }, (_, slot) => planSearch(PLAYBOOK, config, 1000 + slot)!);
    const perIcp = tally(plans.map((p) => p.icp.slug));
    expect(Object.fromEntries(perIcp)).toEqual({
      "real-estate": 60,
      "interior-design": 60,
      solar: 40,
      "hvac-home-services": 20,
      "service-businesses": 10,
      "ecommerce-dtc": 10,
    });
    // Real estate (UAE, UK, USA): UAE & GCC 50%, USA 30%, UK 20%.
    const realEstate = tally(plans.filter((p) => p.icp.slug === "real-estate").map((p) => p.market));
    expect(Object.fromEntries(realEstate)).toEqual({ gcc: 30, us: 18, uk: 12 });
    // HVAC is USA & UK only: 30:20.
    const hvac = tally(plans.filter((p) => p.icp.slug === "hvac-home-services").map((p) => p.market));
    expect(Object.fromEntries(hvac)).toEqual({ us: 12, uk: 8 });
    // A GCC run targets every GCC country the ICP lists.
    const gccService = plans.find((p) => p.icp.slug === "service-businesses" && p.market === "gcc");
    expect(gccService?.countries).toEqual(["AE", "SA", "QA", "KW", "BH", "OM"]);
    expect(gccService?.marketLabel).toBe("UAE & GCC");
  });

  it("follows the source's own weights; 0 switches an ICP or a market off", () => {
    const custom = aiSearchConfigSchema.parse({ icp_weights: { solar: 0, "real-estate": 100 }, market_weights: { us: 0, uk: 0 } });
    const plans = Array.from({ length: 100 }, (_, slot) => planSearch(PLAYBOOK, custom, slot)!);
    expect(plans.some((p) => p.icp.slug === "solar")).toBe(false);
    expect(plans.filter((p) => p.icp.slug === "real-estate").every((p) => p.market === "gcc")).toBe(true);
    // An ICP with only switched-off markets is still searched, across all its countries.
    const hvac = plans.find((p) => p.icp.slug === "hvac-home-services");
    expect(hvac?.countries).toEqual(["US", "GB"]);
    expect(planRun(PLAYBOOK, 0, { icpWeights: Object.fromEntries(PLAYBOOK.map((i) => [i.slug, 0])) })).toBeNull();
    expect(planSearch([], config, 0)).toBeNull();
    // Shares shown in the editor.
    expect(icpShares(PLAYBOOK, undefined).get("real-estate")).toBeCloseTo(0.3);
    // ICPs the playbook doesn't know get a middle weight.
    expect(planSearch(TEST_ICPS, config, 0)).not.toBeNull();
  });

  it("advances one step per interval, and every minute for Run now", () => {
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    expect(runSlot(at(180), 180) - runSlot(NOW, 180)).toBe(1);
    expect(runSlot(at(1), 180, true) - runSlot(NOW, 180, true)).toBe(1);
  });

  it("names only the cities in this run's market", () => {
    const realEstate = bySlug("real-estate");
    const gcc = { icp: realEstate, market: "gcc" as const, marketLabel: "UAE & GCC", countries: ["AE"] };
    const uk = { icp: realEstate, market: "uk" as const, marketLabel: "UK", countries: ["GB"] };
    const us = { icp: realEstate, market: "us" as const, marketLabel: "USA", countries: ["US"] };
    expect(citiesForPlan(gcc)).toEqual(["Dubai", "Abu Dhabi", "Sharjah", "Ras Al Khaimah"]);
    expect(citiesForPlan(uk)).toEqual(["London", "Manchester"]);
    expect(citiesForPlan(us)).toEqual([]);
    const prompt = buildSearchPrompt(uk, config, NOW);
    expect(prompt).toContain("This run's market: UK — United Kingdom (GB); cities: London, Manchester");
    expect(prompt.split("\n").find((l) => l.startsWith("This run's market"))).not.toContain("Dubai");
  });

  it("keeps only URLs that came back from the search, with the cited text as evidence", () => {
    const items = [
      { url: "https://forum.solarinstallers.example/t/need-leads-az", title: "Need more residential leads in AZ", business: "SunPeak Solar", date: null, quote: "we need more leads", why: "Installer asking for leads" },
      { url: "https://www.contractortalk.example/threads/solar-marketing", title: "Solar marketing agency recs?", business: null, date: "2026-12-01", quote: "can anyone recommend an agency", why: "Wants an agency" },
      { url: "https://invented.example/post/123", title: "Made up", quote: "x", why: "hallucinated" },
      { url: "https://www.linkedin.com/posts/someone", title: "LinkedIn post", quote: "x" },
      { url: "https://www.reddit.com/r/solar/comments/abc", title: "Reddit post", quote: "x" },
      { url: "https://old.example.org/2023-thread", title: "Old thread", quote: "x" },
      { url: "javascript:alert(1)", title: "bad" },
      "not an object",
    ];
    const { signals, dropped } = extractFindings(
      answer(items, [{ url: "https://forum.solarinstallers.example/t/need-leads-az", citedText: "Our shared leads are junk and we need more leads for Phoenix installs." }]),
      { now: NOW, lookbackDays: 7, icpSlug: "solar-usa" },
    );
    expect(signals.map((s) => s.url)).toEqual([
      "https://forum.solarinstallers.example/t/need-leads-az",
      "https://www.contractortalk.example/threads/solar-marketing?utm_source=x",
    ]);
    // Evidence: the search's own cited text when there is one, otherwise Claude's quote (flagged).
    expect(signals[0].body).toBe("Our shared leads are junk and we need more leads for Phoenix installs.");
    expect(signals[0].extra.quote_verified).toBe(true);
    expect(signals[1].body).toBe("can anyone recommend an agency");
    expect(signals[1].extra.quote_verified).toBe(false);
    expect(signals[0].sourceKind).toBe("ai_search");
    expect(signals[0].author).toBe("SunPeak Solar");
    expect(signals[0].extra.icp_hint).toBe("solar-usa");
    expect(signals[0].postedAt?.toISOString()).toBe("2026-12-06T12:00:00.000Z");
    expect(dropped).toEqual({ notInResults: 1, blocked: 2, old: 1, invalid: 2 });
  });

  it("returns nothing for prose or broken JSON", () => {
    expect(extractFindings([RESULTS, { type: "text", text: "I could not find anything.", citations: [] }], { now: NOW, lookbackDays: 7, icpSlug: "x" }).signals).toEqual([]);
    expect(extractFindings([RESULTS, { type: "text", text: "[{oops", citations: [] }], { now: NOW, lookbackDays: 7, icpSlug: "x" }).signals).toEqual([]);
  });

  it("parses relative ages", () => {
    expect(parseRelativeAge("3 hours ago", NOW)?.toISOString()).toBe("2026-12-08T09:00:00.000Z");
    expect(parseRelativeAge("1 week ago", NOW)?.toISOString()).toBe("2026-12-01T12:00:00.000Z");
    expect(parseRelativeAge("yesterday", NOW)).toBeNull();
  });

  it("builds a prompt from the ICP and blocks forbidden platforms", () => {
    const plan = { icp: TEST_ICPS[0], market: "us" as const, marketLabel: "USA", countries: ["US"] };
    const prompt = buildSearchPrompt(plan, { ...config, focus: "Texas and Florida" }, NOW);
    expect(prompt).toContain("Solar — USA");
    expect(prompt).toContain("This run's market: USA — United States (US)");
    expect(prompt).toContain("last 7 days (today is 2026-12-08)");
    expect(prompt).toContain("Texas and Florida");
    for (const d of ["linkedin.com", "facebook.com", "instagram.com", "upwork.com", "x.com", "reddit.com"]) {
      expect(AI_SEARCH_BLOCKED_DOMAINS).toContain(d);
    }
  });

  it("estimates cost", () => {
    expect(aiSearchRunCostUsd(3)).toBeCloseTo(0.04);
    expect(aiSearchMonthlyCostUsd(3, 180)).toBeCloseTo(9.6);
  });

  describe("connector", () => {
    const base = (extra: Partial<ConnectorContext>): ConnectorContext & { logs: string[] } => {
      const logs: string[] = [];
      return {
        http: new PoliteHttp({ fetchImpl: (async () => new Response("")) as typeof fetch }),
        now: NOW,
        env: {},
        icps: TEST_ICPS,
        runEveryMinutes: 180,
        log: (level, message) => logs.push(`${level}: ${message}`),
        logs,
        ...extra,
      };
    };

    it("needs a key, and pauses (without failing) when the budget is used up", async () => {
      await expect(aiSearchConnector.fetch(config, base({ ai: null }))).rejects.toThrow(ConnectorConfigError);
      const paused = base({ ai: null, aiUnavailableReason: "Monthly AI budget reached" });
      expect(await aiSearchConnector.fetch(config, paused)).toEqual([]);
      expect(paused.logs[0]).toMatch(/Skipped: Monthly AI budget reached/);

      const low = base({ ai: { remainingBudgetUsd: 0.01, webSearch: async () => { throw new Error("must not be called"); } } });
      expect(await aiSearchConnector.fetch(config, low)).toEqual([]);
    });

    it("says clearly why there is nothing to search for", async () => {
      const ai = { remainingBudgetUsd: 20, webSearch: async () => { throw new Error("must not be called"); } };
      await expect(aiSearchConnector.fetch(config, base({ ai, icps: [] }))).rejects.toThrow(/no active ICPs/);
      const off = TEST_ICPS.map((icp) => ({ ...icp, is_active: false }));
      await expect(aiSearchConnector.fetch(config, base({ ai, icps: off }))).rejects.toThrow(/no active ICPs/);
      const picked = aiSearchConfigSchema.parse({ icps: ["not-an-icp"] });
      await expect(aiSearchConnector.fetch(picked, base({ ai }))).rejects.toThrow(/None of the ICPs picked/);
      const zero = aiSearchConfigSchema.parse({ icp_weights: Object.fromEntries(TEST_ICPS.map((i) => [i.slug, 0])) });
      await expect(aiSearchConnector.fetch(zero, base({ ai }))).rejects.toThrow(/share of 0/);
    });

    it("asks Claude for one ICP, with forbidden sites blocked, and returns verified findings", async () => {
      const calls: WebSearchRequest[] = [];
      const ctx = base({
        ai: {
          remainingBudgetUsd: 20,
          webSearch: async (req) => {
            calls.push(req);
            return {
              blocks: answer([{ url: "https://forum.solarinstallers.example/t/need-leads-az", title: "Need leads", quote: "we need more leads" }]),
              searches: 3,
              costUsd: 0.041,
              stopReason: "end_turn",
            };
          },
        },
      });
      const signals = await aiSearchConnector.fetch(config, { ...ctx, icps: PLAYBOOK, manual: true });
      expect(calls).toHaveLength(1);
      expect(calls[0].maxSearches).toBe(3);
      expect(calls[0].blockedDomains).toContain("linkedin.com");
      expect(calls[0].system).toContain("end-to-end customer acquisition");
      // The run names its ICP and market, and Claude's location follows the market.
      const plan = planSearch(PLAYBOOK, config, runSlot(NOW, 180, true))!;
      expect(ctx.logs[0]).toContain(`Searching for ${plan.icp.name} in ${plan.marketLabel}`);
      expect(calls[0].country).toBe(plan.countries[0]);
      expect(calls[0].prompt).toContain(`Target profile: ${plan.icp.name}`);
      expect(signals).toHaveLength(1);
      expect(signals[0].extra).toMatchObject({ icp_hint: plan.icp.slug, market: plan.market });
      expect(ctx.logs.at(-1)).toMatch(/3 searches \(\$0\.041\): 1 possible leads/);
    });
  });
});
