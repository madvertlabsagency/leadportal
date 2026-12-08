import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { aiJobsConfigSchema } from "@/connectors/ai-jobs";
import { aiSearchConfigSchema } from "@/connectors/ai-search";
import { connectorInfo } from "@/connectors/registry";
import { DEFAULT_ICP_WEIGHTS } from "@/lib/sources/ai-search-plan";
import { BUILT_IN_SOURCES, STARTER_ICPS, STARTER_SETTINGS, STARTER_SOURCES } from "./starter-data";

const seed = readFileSync(fileURLToPath(new URL("../../../supabase/seed.sql", import.meta.url)), "utf8");
const section = (from: string, to: string) => seed.slice(seed.indexOf(from), seed.indexOf(to, seed.indexOf(from)));
const unquote = (s: string) => s.replaceAll("''", "'");

describe("starter data", () => {
  it("has the same ICPs as supabase/seed.sql, in the same order", () => {
    const icps = section("insert into public.icps", "on conflict (slug)");
    const rows = [...icps.matchAll(/\(\n {2}'([a-z0-9-]+)',\n {2}'((?:[^']|'')*)',\n {2}'((?:[^']|'')*)',\n {2}'\{([A-Z,]*)\}'/g)];
    expect(rows.map((r) => r[1])).toEqual(STARTER_ICPS.map((i) => i.slug));
    expect(rows.map((r) => unquote(r[2]))).toEqual(STARTER_ICPS.map((i) => i.name));
    expect(rows.map((r) => unquote(r[3]))).toEqual(STARTER_ICPS.map((i) => i.geography));
    expect(rows.map((r) => r[4].split(","))).toEqual(STARTER_ICPS.map((i) => i.countries));
    for (const icp of STARTER_ICPS) {
      for (const word of [...icp.industry_keywords, ...icp.intent_keywords, ...icp.negative_keywords, ...icp.cities]) {
        expect(icps, `${icp.slug}: ${word}`).toContain(`'${word.replaceAll("'", "''")}'`);
      }
    }
  });

  it("gives every starter ICP valid fields and a playbook priority", () => {
    expect(STARTER_ICPS).toHaveLength(6);
    expect(new Set(STARTER_ICPS.map((i) => i.slug)).size).toBe(6);
    for (const icp of STARTER_ICPS) {
      expect(icp.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(icp.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(icp.countries.every((c) => /^[A-Z]{2}$/.test(c))).toBe(true);
      expect(icp.industry_keywords.length).toBeGreaterThan(5);
      expect(icp.intent_keywords.length).toBeGreaterThan(5);
      expect(DEFAULT_ICP_WEIGHTS[icp.slug]).toBeGreaterThan(0);
    }
    expect(Object.values(DEFAULT_ICP_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("lists the same sources and settings as the seed", () => {
    const sources = section("insert into public.sources", "on conflict (kind, name)");
    const seeded = [...sources.matchAll(/\(\s*'([a-z_]+)', '((?:[^']|'')*)', (true|false), (\d+),/g)].map((m) => ({
      kind: m[1],
      name: unquote(m[2]),
      is_enabled: m[3] === "true",
      run_every_minutes: Number(m[4]),
    }));
    expect(seeded).toEqual(STARTER_SOURCES.map(({ kind, name, is_enabled, run_every_minutes }) => ({ kind, name, is_enabled, run_every_minutes })));
    for (const source of STARTER_SOURCES) expect(connectorInfo(source.kind), source.kind).not.toBeNull();

    const settings = section("insert into public.settings", "on conflict (key)");
    const keys = [...settings.matchAll(/\(\n {2}'([a-z_]+)',/g)].map((m) => m[1]);
    expect(keys).toEqual(STARTER_SETTINGS.map((s) => s.key));
  });

  it("stores AI search settings that parse to the defaults", () => {
    const ai = BUILT_IN_SOURCES.find((s) => s.kind === "ai_search");
    expect(aiSearchConfigSchema.parse(ai?.config)).toEqual(aiSearchConfigSchema.parse({}));
    const jobs = BUILT_IN_SOURCES.find((s) => s.kind === "ai_jobs");
    expect(aiJobsConfigSchema.parse(jobs?.config)).toEqual(aiJobsConfigSchema.parse({}));
  });
});
