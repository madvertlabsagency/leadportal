import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { TeamManager } from "@/components/team/team-manager";
import { Skeleton } from "@/components/ui/skeleton";
import { loadTeam } from "@/lib/team/load";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Team"
        description="Add teammates, choose what they can do, and reset passwords. Only people on this list can sign in."
      />
      <Suspense fallback={<TeamSkeleton />}>
        <TeamLoader />
      </Suspense>
    </div>
  );
}

async function TeamLoader() {
  const data = await loadTeam();
  return <TeamManager data={data} />;
}

function TeamSkeleton() {
  return (
    <div className="glass space-y-4 rounded-[20px] p-5" aria-busy="true" aria-label="Loading team">
      <Skeleton className="h-5 w-40" />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
          <Skeleton className="h-7 w-20" />
        </div>
      ))}
    </div>
  );
}
