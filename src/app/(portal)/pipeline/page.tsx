import type { Metadata } from "next";
import { Suspense } from "react";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { PipelineBoard } from "@/components/pipeline/pipeline-board";
import { PageHeader } from "@/components/shell/page-header";
import { attempt } from "@/lib/attempt";
import { loadPipeline } from "@/lib/outreach/load";

export const metadata: Metadata = { title: "Pipeline" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default function PipelinePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales"
        title="Pipeline"
        description="Every lead by stage, from New to Won. Logging outreach and replies moves cards for you; drag to move them yourself."
      />
      <Suspense fallback={<PanelsSkeleton rows={5} />}>
        {searchParams.then((params) => (
          <PipelineLoader icp={one(params.icp)} owner={one(params.owner) || "all"} q={one(params.q).slice(0, 100)} />
        ))}
      </Suspense>
    </div>
  );
}

async function PipelineLoader({ icp, owner, q }: { icp: string; owner: string; q: string }) {
  const safe = (v: string) => (/^[A-Za-z0-9-]{1,64}$/.test(v) ? v : "");
  const filter = { icp: safe(icp), owner: safe(owner) || "all", q };
  const result = await attempt(loadPipeline({ icpId: filter.icp || null, owner: filter.owner, q: filter.q }));
  if (!result.ok) return <PageError error={result.error} />;
  return <PipelineBoard data={result.data} filter={filter} renderedAt={result.data.renderedAt} />;
}
