import type { Metadata } from "next";
import { Suspense } from "react";
import { CaptureWorkspace } from "@/components/capture/capture-workspace";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { loadCapture } from "@/lib/capture/load";

export const metadata: Metadata = { title: "Capture" };

// Saving a capture runs the AI check inside the server action hosted by this page.
export const maxDuration = 60;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CapturePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intent signals"
        title="Capture a post"
        description="Found someone asking for leads, ads or an agency? Paste the link and text. It's checked, de-duplicated and scored like every other source."
      />
      <Suspense fallback={<CaptureSkeleton />}>
        <CaptureLoader searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CaptureLoader({ searchParams }: { searchParams: SearchParams }) {
  const data = await loadCapture(await searchParams);
  return <CaptureWorkspace data={data} />;
}

function CaptureSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" aria-busy="true" aria-label="Loading capture">
      <div className="glass space-y-4 rounded-[20px] p-5">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className={i === 2 ? "h-40 w-full" : "h-10 w-full"} />
          </div>
        ))}
      </div>
      <div className="glass space-y-3 rounded-[20px] p-5">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
      </div>
    </div>
  );
}
