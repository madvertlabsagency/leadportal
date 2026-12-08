// Concatenates every migration + the seed into supabase/setup.sql, so a non-developer can
// paste ONE file into the Supabase SQL editor. Run after changing any migration: npm run db:bundle
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function buildSetupSql(root = process.cwd()) {
  const dir = join(root, "supabase", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const parts = files.map((f) => `-- >>> migrations/${f}\n${readFileSync(join(dir, f), "utf8").trim()}\n`);
  parts.push(`-- >>> seed.sql\n${readFileSync(join(root, "supabase", "seed.sql"), "utf8").trim()}\n`);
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
