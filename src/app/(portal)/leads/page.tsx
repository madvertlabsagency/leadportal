import type { Metadata } from "next";
import { Suspense } from "react";
import { LeadsTable } from "@/components/leads/leads-table";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { PageHeader } from "@/components/shell/page-header";
import { parseLeadQuery } from "@/lib/outreach/lead-query";
import { attempt } from "@/lib/attempt";
import { loadLeadsTable } from "@/lib/outreach/load";

export const metadata: Metadata = { title: "Leads" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function LeadsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales"
        title="Leads"
        description="Every lead in one table: filter, sort, save views, and assign or move many at once. Click a row to open the lead."
      />
      <Suspense fallback={<PanelsSkeleton rows={8} />}>
        {searchParams.then((params) => (
          <LeadsLoader params={params} />
        ))}
      </Suspense>
    </div>
  );
}

async function LeadsLoader({ params }: { params: Record<string, string | string[] | undefined> }) {
  const query = parseLeadQuery(params);
  const result = await attempt(loadLeadsTable(query));
  if (!result.ok) return <PageError error={result.error} />;
  return <LeadsTable data={result.data} query={query} renderedAt={result.data.renderedAt} />;
}
