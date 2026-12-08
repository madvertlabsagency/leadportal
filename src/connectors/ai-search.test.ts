import { describe, expect, it } from "vitest";
import { TEST_ICPS } from "@/lib/pipeline/__fixtures__/icps";
import { aiSearchMonthlyCostUsd, aiSearchRunCostUsd } from "@/lib/sources/cost";
import {
  AI_SEARCH_BLOCKED_DOMAINS,
  aiSearchConfigSchema,
  aiSearchConnector,
  buildSearchPrompt,
  extractFindings,
  parseRelativeAge,
  pickIcpForRun,
} from "./ai-search";
import { PoliteHttp } from "./http";
import { ConnectorConfigError, type ConnectorContext, type WebSearchBlock, type WebSearchRequest } from "./types";

const NOW = new Date("2026-12-08T12:00:00Z");
const config = aiSearchConfigSchema.parse({});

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
  it("rotates through the ICPs one per scheduled interval", () => {
    const every = 180;
    const seen = [0, 1, 2, 3].map((i) => pickIcpForRun(TEST_ICPS, new Date(NOW.getTime() + i * every * 60_000), every)?.slug);
    expect(new Set(seen.slice(0, 3)).size).toBe(3);
    expect(seen[3]).toBe(seen[0]);
    expect(pickIcpForRun([], NOW)).toBeNull();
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
    const prompt = buildSearchPrompt(TEST_ICPS[0], { ...config, focus: "Texas and Florida" }, NOW);
    expect(prompt).toContain("Solar — USA");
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
      const signals = await aiSearchConnector.fetch(config, ctx);
      expect(calls).toHaveLength(1);
      expect(calls[0].maxSearches).toBe(3);
      expect(calls[0].blockedDomains).toContain("linkedin.com");
      expect(signals).toHaveLength(1);
      expect(ctx.logs.at(-1)).toMatch(/3 searches \(\$0\.041\): 1 possible leads/);
    });
  });
});
