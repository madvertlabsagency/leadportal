import "server-only";

import { connection } from "next/server";
import { requireMember } from "@/lib/auth";
import type { IcpSummary } from "@/lib/leads/types";
import { getOutreachRepo } from "@/lib/outreach/server";
import { ANALYTICS_RANGES, computeAnalytics, rangeBounds, type AnalyticsData, type AnalyticsRangeDays } from "./compute";

export type AnalyticsPageData = {
  mode: "live" | "demo";
  data: AnalyticsData;
  icps: IcpSummary[];
  /** Sample (fake) leads are counted only in demo mode, or when there is nothing else yet. */
  includesSamples: boolean;
  renderedAt: number;
};

export function parseRange(value: string | undefined): AnalyticsRangeDays {
  const n = Number(value);
  return (ANALYTICS_RANGES as readonly number[]).includes(n) ? (n as AnalyticsRangeDays) : 30;
}

export async function loadAnalytics(input: { days: AnalyticsRangeDays; icpId: string | null }): Promise<AnalyticsPageData> {
  await connection();
  const member = await requireMember();
  const repo = await getOutreachRepo();
  const now = Date.now();
  const { previousFrom, to } = rangeBounds(input.days, now);
  const [team, icps, settings, raw] = await Promise.all([
    repo.team(),
    repo.icps(),
    repo.settings(),
    repo.analyticsRaw(new Date(previousFrom).toISOString(), new Date(to).toISOString(), member),
  ]);
  const icpId = input.icpId && icps.some((i) => i.id === input.icpId) ? input.icpId : null;
  const realLeads = raw.leads.some((l) => !l.isSample);
  const includesSamples = repo.mode === "demo" || !realLeads;
  const data = computeAnalytics({ raw, days: input.days, now, timezone: settings.timezone, icps, team, icpFilter: icpId, includeSamples: includesSamples });
  return { mode: repo.mode, data, icps, includesSamples, renderedAt: now };
}
