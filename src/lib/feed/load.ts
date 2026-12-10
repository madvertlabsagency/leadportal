import "server-only";

import { connection } from "next/server";
import { requireMember } from "@/lib/auth";
import { DEMO_ICPS, generateDemoBacklog } from "@/lib/demo/generator";
import { demoDb } from "@/lib/demo/outreach-store";
import { isDemoMode } from "@/lib/env";
import { FEED_PAGE_SIZE, FEED_SELECT, mapFeedRows } from "@/lib/leads/feed-query";
import { icpSummarySchema, scoreTierSchema, type FeedLead, type IcpSummary } from "@/lib/leads/types";
import { ensureStarterData } from "@/lib/setup/starter";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { toStatPoint } from "./filter";
import type { StatPoint } from "./types";

export type FeedProps = {
  mode: "live" | "demo";
  initialLeads: FeedLead[];
  initialStats: StatPoint[];
  icps: IcpSummary[];
  renderedAt: number;
  alertMinScore: number;
};

export type FeedLoadResult = { ok: true; props: FeedProps } | { ok: false; message: string };

/** Everything the Live Feed needs for its first paint (server side, per request). */
export async function loadFeed(): Promise<FeedLoadResult> {
  if (isDemoMode) {
    await connection(); // sample data uses the current time, so render per request
    const now = Date.now();
    // Leads hidden by the Do-Not-Contact list (Compliance) leave the feed, as they do in live mode.
    const hidden = new Set(demoDb().leads.filter((l) => l.is_dnc).map((l) => String(l.id)));
    const leads = generateDemoBacklog(14, 7, new Date(now)).filter((l) => !hidden.has(l.id));
    return {
      ok: true,
      props: {
        mode: "demo",
        initialLeads: leads,
        initialStats: leads.map(toStatPoint),
        icps: DEMO_ICPS.map(({ id, slug, name, color }) => ({ id, slug, name, color })),
        renderedAt: now,
        alertMinScore: 85,
      },
    };
  }

  await requireMember();
  const supabase = await createSupabaseServerClient();
  const now = Date.now();
  const since = new Date(now - 24 * 3_600_000).toISOString();

  const [leadsRes, statsRes, icpsRes, notifyRes] = await Promise.all([
    supabase
      .from("leads")
      .select(FEED_SELECT)
      .eq("is_dnc", false)
      .neq("source_kind", "outreach")
      .order("created_at", { ascending: false })
      .limit(FEED_PAGE_SIZE),
    supabase
      .from("leads")
      .select("id, created_at, lead_score, score_tier, channels")
      .eq("is_dnc", false)
      .neq("source_kind", "outreach")
      .gte("created_at", since)
      .limit(2000),
    supabase.from("icps").select("id, slug, name, color").eq("is_active", true).order("sort_order"),
    supabase.from("settings").select("value").eq("key", "notifications").maybeSingle(),
  ]);

  const error = leadsRes.error ?? statsRes.error ?? icpsRes.error;
  if (error) return { ok: false, message: error.message };

  // A fresh database gets the starter ICPs here too, so the ICP filters are never empty on day one.
  let icpRows = icpsRes.data ?? [];
  if (icpRows.length === 0 && hasAdminCredentials()) {
    const added = await ensureStarterData(createSupabaseAdminClient());
    if (added.icpsAdded > 0) {
      const again = await supabase.from("icps").select("id, slug, name, color").eq("is_active", true).order("sort_order");
      if (!again.error && again.data) icpRows = again.data;
    }
  }

  const initialStats: StatPoint[] = (statsRes.data ?? []).map((row) => {
    const channels: string[] = Array.isArray(row.channels) ? row.channels : [];
    return {
      id: String(row.id),
      createdAt: String(row.created_at),
      score: Number(row.lead_score) || 0,
      tier: scoreTierSchema.catch("cold").parse(row.score_tier),
      contactable: channels.some((c) => c === "email" || c === "phone" || c === "whatsapp"),
    };
  });
  const alertMin = Number((notifyRes.data?.value as { instant_alert_min_score?: number } | null)?.instant_alert_min_score);

  return {
    ok: true,
    props: {
      mode: "live",
      initialLeads: mapFeedRows(leadsRes.data ?? []),
      initialStats,
      icps: icpSummarySchema.array().catch([]).parse(icpRows),
      renderedAt: now,
      alertMinScore: Number.isFinite(alertMin) && alertMin > 0 ? alertMin : 85,
    },
  };
}
