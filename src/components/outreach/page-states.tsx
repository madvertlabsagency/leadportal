import { AlertTriangle } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { RepoError } from "@/lib/outreach/repo";

/** Friendly error card for Phase 4 pages (e.g. the outreach SQL update hasn't been run yet). */
export function PageError({ error }: { error: unknown }) {
  unstable_rethrow(error);
  const message =
    error instanceof RepoError
      ? error.message
      : /does not exist|schema cache|Could not find the (table|function)/i.test(String((error as Error)?.message))
        ? "The outreach database update hasn't been applied yet. Run supabase/migrations/20261211000001_outreach.sql in the Supabase SQL editor (README → Phase 4)."
        : "Couldn't load this page. Refresh to try again.";
  return (
    <div className="glass flex gap-4 rounded-[20px] p-6" role="alert">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-hot-soft text-hot">
        <AlertTriangle className="size-5" />
      </span>
      <div className="space-y-1">
        <h2 className="font-semibold">Something needs attention</h2>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

export function PanelsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="glass space-y-4 rounded-[20px] p-5" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-5 w-48" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-52" />
            <Skeleton className="h-3 w-80 max-w-full" />
          </div>
          <Skeleton className="h-8 w-20" />
        </div>
      ))}
    </div>
  );
}
