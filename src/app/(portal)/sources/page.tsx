import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { SourcesBoard } from "@/components/sources/sources-board";
import { Skeleton } from "@/components/ui/skeleton";
import { loadSources } from "@/lib/sources/load";

export const metadata: Metadata = { title: "Source health" };

// "Run now" runs a collection inside the server action that this page hosts.
export const maxDuration = 60;

export default function SourcesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Source health"
        description="Where leads come from: switch sources on or off, add feeds, see every run and fix errors. Only official APIs and public feeds are used."
      />
      <Suspense fallback={<SourcesSkeleton />}>
        <SourcesLoader />
      </Suspense>
    </div>
  );
}

async function SourcesLoader() {
  const data = await loadSources();
  return <SourcesBoard data={data} />;
}

function SourcesSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading sources">
      <div className="grid gap-3 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="glass space-y-3 rounded-[18px] p-4">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="glass space-y-3 rounded-[20px] p-4">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-xl" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-56" />
              </div>
            </div>
            <Skeleton className="h-14 w-full rounded-[14px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
