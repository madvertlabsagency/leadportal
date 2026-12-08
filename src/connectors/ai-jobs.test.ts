import { describe, expect, it } from "vitest";
import type { IcpRule } from "@/lib/pipeline/types";
import { STARTER_ICPS } from "@/lib/setup/starter-data";
import { aiJobsConfigSchema, aiJobsConnector, buildJobsPrompt, jobSitesFor, JOBS_SYSTEM_PROMPT } from "./ai-jobs";
import { planSearch, runSlot } from "./ai-search";
import { ForbiddenHostError, PoliteHttp } from "./http";
import { isAllowedFeedUrl, isNoFetchHost, isSearchOnlyHost } from "./policy";
import type { ConnectorContext, WebSearchBlock, WebSearchRequest } from "./types";

const NOW = new Date("2026-12-08T12:00:00Z");
const PLAYBOOK: IcpRule[] = STARTER_ICPS.map((icp) => ({ ...icp, id: `id-${icp.slug}`, is_active: true }));
const config = aiJobsConfigSchema.parse({});

describe("AI job board search", () => {
  it("searches the job sites of the run's market, including Indeed and company careers pages", () => {
    const gcc = jobSitesFor("gcc");
    expect(gcc).toEqual(expect.arrayContaining(["indeed.com", "bayt.com", "gulftalent.com", "naukrigulf.com", "jobs.lever.co"]));
    expect(jobSitesFor("uk")).toEqual(expect.arrayContaining(["indeed.com", "reed.co.uk", "totaljobs.com"]));
    expect(jobSitesFor("us")).toEqual(expect.arrayContaining(["indeed.com", "ziprecruiter.com"]));
    expect(jobSitesFor("gcc", ["indeed.com", "dubizzle.com"]).filter((d) => d === "indeed.com")).toHaveLength(1);
    expect(jobSitesFor("gcc", Array.from({ length: 30 }, (_, i) => `site${i}.example`)).length).toBeLessThanOrEqual(20);
    for (const market of ["gcc", "us", "uk", "other"] as const) {
      expect(jobSitesFor(market).some((d) => d.includes("linkedin"))).toBe(false);
    }
  });

  it("cleans extra sites and refuses excluded platforms", () => {
    expect(aiJobsConfigSchema.parse({ extra_sites: ["https://www.Dubizzle.com/"] }).extra_sites).toEqual(["dubizzle.com"]);
    expect(aiJobsConfigSchema.safeParse({ extra_sites: ["linkedin.com/jobs"] }).success).toBe(false);
    expect(aiJobsConfigSchema.safeParse({ extra_sites: ["not a site"] }).success).toBe(false);
    expect(config.lookback_days).toBe(14);
  });

  it("asks for single job ads from the ICP's own businesses", () => {
    const plan = planSearch(PLAYBOOK, config, 0)!;
    const prompt = buildJobsPrompt(plan, config, NOW);
    expect(prompt).toContain(`Target profile (the employer): ${plan.icp.name}`);
    expect(prompt).toContain("indeed.com");
    expect(prompt).toContain("posted in the last 14 days");
    expect(JOBS_SYSTEM_PROMPT).toContain("media buyer");
    expect(JOBS_SYSTEM_PROMPT).toMatch(/agencies hiring/);
  });

  it("limits the search to job sites and returns verified job ads as ai_jobs signals", async () => {
    const calls: WebSearchRequest[] = [];
    const plan = planSearch(PLAYBOOK, config, runSlot(NOW, 360, true))!;
    const adUrl = "https://ae.indeed.com/viewjob?jk=abc123";
    const blocks: WebSearchBlock[] = [
      { type: "results", results: [{ url: adUrl, title: "Performance Marketing Manager - Example Realty", pageAge: "3 days ago" }] },
      {
        type: "text",
        text: JSON.stringify([{ url: adUrl, title: "Performance Marketing Manager", business: "Example Realty", quote: "manage Meta and Google ads for off-plan launches" }]),
        citations: [{ url: adUrl, title: null, citedText: "We are hiring a Performance Marketing Manager to run Meta and Google ads for our off-plan launches." }],
      },
    ];
    const logs: string[] = [];
    const ctx: ConnectorContext = {
      http: new PoliteHttp({ fetchImpl: (async () => new Response("")) as typeof fetch }),
      now: NOW,
      env: {},
      icps: PLAYBOOK,
      runEveryMinutes: 360,
      manual: true,
      log: (level, message) => logs.push(`${level}: ${message}`),
      ai: {
        remainingBudgetUsd: 20,
        webSearch: async (req) => {
          calls.push(req);
          return { blocks, searches: 2, costUsd: 0.03, stopReason: "end_turn" };
        },
      },
    };
    const signals = await aiJobsConnector.fetch(config, ctx);
    expect(calls[0].system).toBe(JOBS_SYSTEM_PROMPT);
    expect(calls[0].allowedDomains).toEqual(jobSitesFor(plan.market));
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ sourceKind: "ai_jobs", url: adUrl, author: "Example Realty" });
    expect(signals[0].extra).toMatchObject({ found_by: "claude_job_search", quote_verified: true, icp_hint: plan.icp.slug });
    expect(logs[0]).toContain(`Searching for ${plan.icp.name}`);
  });
});

describe("search-only job boards", () => {
  it("are never fetched by the portal itself", async () => {
    expect(isSearchOnlyHost("uk.indeed.com")).toBe(true);
    expect(isNoFetchHost("www.bayt.com")).toBe(true);
    expect(isNoFetchHost("jobs.lever.co")).toBe(false);
    expect(isAllowedFeedUrl("https://rss.indeed.com/rss?q=marketing")).toBe(false);
    let calls = 0;
    const http = new PoliteHttp({ fetchImpl: (async () => { calls++; return new Response(""); }) as typeof fetch });
    await expect(http.get("https://www.indeed.com/jobs?q=media+buyer")).rejects.toThrow(ForbiddenHostError);
    await expect(http.get("https://www.indeed.com/jobs?q=media+buyer")).rejects.toThrow(/found through the AI job board search/);
    expect(calls).toBe(0);
  });
});
