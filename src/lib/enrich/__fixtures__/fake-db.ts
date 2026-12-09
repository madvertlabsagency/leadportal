import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A tiny in-memory stand-in for the Supabase query builder: just the calls enrichment makes
 * (select / insert / update with eq, neq, is, in, limit, single, maybeSingle; head counts;
 * a unique companies.domain; updated_at bumped on every update). Tests only.
 */

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };

const valueAt = (row: Row, path: string): unknown => {
  const json = /^(\w+)->>(\w+)$/.exec(path);
  if (json) {
    const inner = row[json[1]] as Row | null | undefined;
    return inner ? (inner[json[2]] ?? null) : null;
  }
  return row[path] ?? null;
};

export function createFakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([k, rows]) => [k, rows.map((r) => structuredClone(r))]));
  let seq = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 9, 12, 0, 0) + ++seq).toISOString();

  class Query implements PromiseLike<Result> {
    private filters: ((row: Row) => boolean)[] = [];
    private op: "select" | "insert" | "update" = "select";
    private patch: Row = {};
    private rows: Row[] = [];
    private limitN = Infinity;
    private mode: "many" | "single" | "maybe" = "many";
    private returning = false;
    private head = false;

    constructor(private readonly table: string) {}

    select(_columns?: string, options?: { head?: boolean; count?: string }) {
      if (this.op !== "select") this.returning = true;
      if (options?.head) this.head = true;
      return this;
    }
    insert(rows: Row | Row[]) {
      this.op = "insert";
      this.rows = Array.isArray(rows) ? rows : [rows];
      return this;
    }
    update(patch: Row) {
      this.op = "update";
      this.patch = patch;
      return this;
    }
    eq(column: string, value: unknown) {
      this.filters.push((r) => valueAt(r, column) === value);
      return this;
    }
    neq(column: string, value: unknown) {
      this.filters.push((r) => valueAt(r, column) !== value);
      return this;
    }
    is(column: string, value: null) {
      this.filters.push((r) => valueAt(r, column) === value);
      return this;
    }
    in(column: string, values: unknown[]) {
      this.filters.push((r) => values.includes(valueAt(r, column)));
      return this;
    }
    /** Only used for the Do-Not-Contact lookup: a row matches if its value is quoted in the filter. */
    or(expression: string) {
      this.filters.push((r) => expression.includes(`value.eq."${String(r.value)}"`));
      return this;
    }
    order() {
      return this;
    }
    limit(n: number) {
      this.limitN = n;
      return this;
    }
    single() {
      this.mode = "single";
      return this;
    }
    maybeSingle() {
      this.mode = "maybe";
      return this;
    }

    private run(): Result {
      const table = (tables[this.table] ??= []);
      const matches = () => table.filter((r) => this.filters.every((f) => f(r)));
      const domainTaken = (domain: unknown, id: unknown) =>
        this.table === "companies" && domain && table.some((r) => r.domain === domain && r.id !== id);
      let out: Row[] = [];

      if (this.op === "insert") {
        for (const row of this.rows) {
          const created: Row = { id: `${this.table}-${++seq}`, created_at: stamp(), updated_at: stamp(), ...structuredClone(row) };
          if (domainTaken(created.domain, created.id)) return { data: null, error: { message: "duplicate key", code: "23505" } };
          table.push(created);
          out.push(created);
        }
      } else if (this.op === "update") {
        const hit = matches();
        for (const row of hit) if (domainTaken(this.patch.domain, row.id)) return { data: null, error: { message: "duplicate key", code: "23505" } };
        for (const row of hit) Object.assign(row, structuredClone(this.patch), { updated_at: stamp() });
        out = hit;
        if (!this.returning) return { data: null, error: null };
      } else {
        out = matches();
        if (this.head) return { data: null, error: null, count: out.length };
      }

      const data = out.slice(0, this.limitN).map((r) => structuredClone(r));
      if (this.mode === "many") return { data, error: null };
      if (this.mode === "single" && data.length !== 1) return { data: null, error: { message: "expected one row" } };
      return { data: data[0] ?? null, error: null };
    }

    then<A = Result, B = never>(resolve?: ((v: Result) => A | PromiseLike<A>) | null, reject?: ((e: unknown) => B | PromiseLike<B>) | null) {
      return Promise.resolve(this.run()).then(resolve, reject);
    }
  }

  const db = { from: (table: string) => new Query(table) } as unknown as SupabaseClient;
  return { db, tables };
}
