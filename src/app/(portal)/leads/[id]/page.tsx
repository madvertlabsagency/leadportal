import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LeadDetailView } from "@/components/lead/lead-detail-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadLeadDetail } from "@/lib/outreach/load";

export const metadata: Metadata = { title: "Lead" };

export default function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<LeadSkeleton />}>
      {params.then(({ id }) => (
        <LeadLoader id={id} />
      ))}
    </Suspense>
  );
}

async function LeadLoader({ id }: { id: string }) {
  const result = await loadLeadDetail(id);
  if (!result) return <LeadNotFound />;
  return <LeadDetailView detail={result.detail} renderedAt={result.renderedAt} />;
}

function LeadNotFound() {
  return (
    <div className="glass mx-auto mt-10 max-w-md rounded-[22px] p-8 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <SearchX className="size-6" />
      </span>
      <h1 className="mt-4 text-lg font-semibold">Lead not found</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        It may have been removed, hidden by the Do-Not-Contact list, or the link is wrong.
      </p>
      <Button asChild variant="secondary" className="mt-5">
        <Link href="/leads">Back to all leads</Link>
      </Button>
    </div>
  );
}

function LeadSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading lead">
      <Skeleton className="h-4 w-24" />
      <div className="glass space-y-4 rounded-[22px] p-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-12 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-3.5 w-80 max-w-full" />
          </div>
          <Skeleton className="h-8 w-16 rounded-xl" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-40" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        <Skeleton className="h-72 rounded-[20px]" />
        <Skeleton className="h-72 rounded-[20px]" />
      </div>
    </div>
  );
}
