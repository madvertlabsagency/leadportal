import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { STARTER_ICPS, STARTER_SETTINGS, STARTER_SOURCES } from "./starter-data";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const { ensureStarterData } = await import("./starter");

type Call = { table: string; op: "count" | "upsert"; rows?: { [k: string]: unknown }[]; options?: { onConflict?: string; ignoreDuplicates?: boolean } };

/** Just enough of the Supabase client for ensureStarterData: a head count and upserts. */
function fakeDb(icpCount: number | null) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      return {
        select() {
          calls.push({ table, op: "count" });
          return Promise.resolve(icpCount === null ? { error: { message: "permission denied" }, count: null } : { error: null, count: icpCount });
        },
        upsert(rows: Call["rows"], options: Call["options"]) {
          calls.push({ table, op: "upsert", rows, options });
          return Object.assign(Promise.resolve({ error: null, data: null }), {
            select: () => Promise.resolve({ error: null, data: (rows ?? []).map((_, i) => ({ id: `row-${i}` })) }),
          });
        },
      };
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

describe("ensureStarterData", () => {
  it("fills an empty database with the starter ICPs, sources and settings, never overwriting", async () => {
    const { db, calls } = fakeDb(0);
    expect(await ensureStarterData(db)).toEqual({ icpsAdded: STARTER_ICPS.length, checked: true });
    const upserts = calls.filter((c) => c.op === "upsert");
    expect(upserts.every((c) => c.options?.ignoreDuplicates === true)).toBe(true);
    expect(upserts.find((c) => c.table === "icps")?.rows?.map((r) => r.slug)).toEqual(STARTER_ICPS.map((i) => i.slug));
    expect(upserts.filter((c) => c.table === "sources").at(-1)?.rows).toHaveLength(STARTER_SOURCES.length);
    expect(upserts.find((c) => c.table === "settings")?.rows?.map((r) => r.key)).toEqual(STARTER_SETTINGS.map((s) => s.key));
  });

  it("only keeps built-in sources and settings rows present once ICPs exist", async () => {
    const { db, calls } = fakeDb(4);
    expect(await ensureStarterData(db)).toEqual({ icpsAdded: 0, checked: true });
    expect(calls.filter((c) => c.op === "upsert").map((c) => `${c.table}:${c.rows?.length}`)).toEqual(["sources:2", `settings:${STARTER_SETTINGS.length}`]);
  });

  it("adds nothing when it can't count the ICPs", async () => {
    const { db, calls } = fakeDb(null);
    expect(await ensureStarterData(db)).toEqual({ icpsAdded: 0, checked: false });
    expect(calls.some((c) => c.table === "icps" && c.op === "upsert")).toBe(false);
  });
});
