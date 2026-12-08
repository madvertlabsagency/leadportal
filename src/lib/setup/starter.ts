import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { log } from "@/lib/log";
import { BUILT_IN_SOURCES, STARTER_ICPS, STARTER_SETTINGS, STARTER_SOURCES } from "./starter-data";

/**
 * Makes sure a portal has what it needs to work, without anyone running seed SQL:
 * - built-in sources (e.g. AI web search) always exist;
 * - a database with no ICPs at all gets the six starter ICPs, every connector and the default settings.
 *
 * Nothing that exists is ever changed: rows are only added where missing. Needs the admin client.
 */
export type StarterResult = { icpsAdded: number; checked: boolean };

export async function ensureBuiltInSources(db: SupabaseClient): Promise<void> {
  const { error } = await db.from("sources").upsert(BUILT_IN_SOURCES, { onConflict: "kind,name", ignoreDuplicates: true });
  if (error) log.warn("setup.builtin_sources_failed", { error: error.message });
}

export async function ensureStarterData(db: SupabaseClient): Promise<StarterResult> {
  await ensureBuiltInSources(db);

  const existing = await db.from("icps").select("id", { count: "exact", head: true });
  if (existing.error) {
    log.warn("setup.icp_count_failed", { error: existing.error.message });
    return { icpsAdded: 0, checked: false };
  }
  if ((existing.count ?? 0) > 0) return { icpsAdded: 0, checked: true };

  // A fresh database (the seed never ran): add the starter set. Safe if two requests race (ignoreDuplicates).
  const icps = await db.from("icps").upsert(STARTER_ICPS, { onConflict: "slug", ignoreDuplicates: true }).select("id");
  if (icps.error) {
    log.error("setup.starter_icps_failed", { error: icps.error.message });
    return { icpsAdded: 0, checked: true };
  }
  const [sources, settings] = await Promise.all([
    db.from("sources").upsert(STARTER_SOURCES, { onConflict: "kind,name", ignoreDuplicates: true }),
    db.from("settings").upsert(STARTER_SETTINGS, { onConflict: "key", ignoreDuplicates: true }),
  ]);
  if (sources.error) log.warn("setup.starter_sources_failed", { error: sources.error.message });
  if (settings.error) log.warn("setup.starter_settings_failed", { error: settings.error.message });

  const icpsAdded = icps.data?.length ?? 0;
  log.info("setup.starter_data_added", { icps: icpsAdded });
  return { icpsAdded, checked: true };
}
