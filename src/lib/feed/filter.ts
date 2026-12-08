import type { FeedLead } from "@/lib/leads/types";
import type { FeedFilter, StatPoint } from "./types";

export function matchesFilter(lead: FeedLead, filter: FeedFilter): boolean {
  if (filter.icpId !== "all" && lead.icp?.id !== filter.icpId) return false;
  if (filter.tier !== "all" && lead.scoreTier !== filter.tier) return false;
  const q = filter.query.trim().toLowerCase();
  if (q) {
    const haystack = [lead.companyName, lead.personName, lead.personRole, lead.summary, lead.evidenceQuote, lead.city]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!q.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  return true;
}

export function toStatPoint(lead: FeedLead): StatPoint {
  return {
    id: lead.id,
    createdAt: lead.createdAt,
    score: lead.leadScore,
    tier: lead.scoreTier,
    contactable: Boolean(lead.channels.email || lead.channels.phone || lead.channels.whatsapp),
  };
}

export type FeedStats = { total: number; hot: number; avgScore: number; contactablePct: number };

/** Stats over the last 24 hours, relative to `now`. */
export function computeStats(points: StatPoint[], now: number): FeedStats {
  const since = now - 24 * 3_600_000;
  const recent = points.filter((p) => new Date(p.createdAt).getTime() >= since);
  if (recent.length === 0) return { total: 0, hot: 0, avgScore: 0, contactablePct: 0 };
  const sum = recent.reduce((acc, p) => acc + p.score, 0);
  return {
    total: recent.length,
    hot: recent.filter((p) => p.tier === "hot").length,
    avgScore: Math.round(sum / recent.length),
    contactablePct: Math.round((recent.filter((p) => p.contactable).length / recent.length) * 100),
  };
}

/** Insert newest-first without duplicates (realtime can race with a page fetch). */
export function upsertLead(list: FeedLead[], lead: FeedLead): FeedLead[] {
  const index = list.findIndex((l) => l.id === lead.id);
  if (index >= 0) {
    const copy = list.slice();
    copy[index] = lead;
    return copy;
  }
  return [lead, ...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
