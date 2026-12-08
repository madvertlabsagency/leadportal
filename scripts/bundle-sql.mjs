// Concatenates every migration + the seed into supabase/setup.sql, so a non-developer can
// paste ONE file into the Supabase SQL editor. Run after changing any migration: npm run db:bundle
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Records the bundled migrations the same way the Supabase CLI does, so the Supabase GitHub
 * integration (or `supabase db push`) treats them as applied and only runs newer ones.
 */
function migrationHistorySql(files) {
  const rows = files.map((f) => {
    const [, version, name] = /^(\d+)_(.+)\.sql$/.exec(f) ?? [];
    if (!version) throw new Error(`Migration file name must look like <timestamp>_<name>.sql: ${f}`);
    return `  ('${version}', '${name}')`;
  });
  return [
    "-- >>> migration history (lets the Supabase CLI / GitHub integration skip these)",
    "create schema if not exists supabase_migrations;",
    "create table if not exists supabase_migrations.schema_migrations (version text not null primary key);",
    "alter table supabase_migrations.schema_migrations add column if not exists statements text[];",
    "alter table supabase_migrations.schema_migrations add column if not exists name text;",
    "insert into supabase_migrations.schema_migrations (version, name) values",
    rows.join(",\n"),
    "on conflict (version) do nothing;",
    "",
  ].join("\n");
}

export function buildSetupSql(root = process.cwd()) {
  const dir = join(root, "supabase", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const parts = files.map((f) => `-- >>> migrations/${f}\n${readFileSync(join(dir, f), "utf8").trim()}\n`);
  parts.push(`-- >>> seed.sql\n${readFileSync(join(root, "supabase", "seed.sql"), "utf8").trim()}\n`);
  parts.push(migrationHistorySql(files));
  return [
    "-- =====================================================================",
    "-- Madvert Labs Lead Portal — complete database setup (generated file).",
    "-- Paste into Supabase → SQL Editor → Run, ONCE, on a new project.",
    "-- Do not edit by hand: change supabase/migrations/* then run `npm run db:bundle`.",
    "-- =====================================================================",
    "",
    parts.join("\n"),
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(join(process.cwd(), "supabase", "setup.sql"), buildSetupSql());
  console.log("✔ Wrote supabase/setup.sql");
}
