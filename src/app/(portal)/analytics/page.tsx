import type { Metadata } from "next";
import { Suspense } from "react";
import { AnalyticsBoard } from "@/components/analytics/analytics-board";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { PageHeader } from "@/components/shell/page-header";
import { attempt } from "@/lib/attempt";
import { loadAnalytics, parseRange } from "@/lib/analytics/load";
import type { AnalyticsRangeDays } from "@/lib/analytics/compute";

export const metadata: Metadata = { title: "Analytics" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value)?.trim();
}

export default function AnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="Where leads come from, how strong they are, how fast the team reaches them, and which channels get replies."
      />
      <Suspense fallback={<PanelsSkeleton rows={6} />}>
        {searchParams.then((params) => {
          const icp = one(params.icp);
          return <AnalyticsLoader days={parseRange(one(params.days))} icpId={icp && /^[A-Za-z0-9-]{1,64}$/.test(icp) ? icp : null} />;
        })}
      </Suspense>
    </div>
  );
}

async function AnalyticsLoader({ days, icpId }: { days: AnalyticsRangeDays; icpId: string | null }) {
  const result = await attempt(loadAnalytics({ days, icpId }));
  if (!result.ok) return <PageError error={result.error} />;
  return <AnalyticsBoard page={result.data} icpId={icpId} />;
}
