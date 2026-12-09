import type { Metadata } from "next";
import { Suspense } from "react";
import { DailyCounters } from "@/components/outreach/daily-counters";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { PageHeader } from "@/components/shell/page-header";
import { TasksBoard } from "@/components/tasks/tasks-board";
import { requireMember } from "@/lib/auth";
import { attempt } from "@/lib/attempt";
import { loadTasks } from "@/lib/outreach/load";

export const metadata: Metadata = { title: "Tasks" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function TasksPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Today"
        title="Tasks & follow-ups"
        description="Follow-ups appear here automatically when someone hasn't replied. Log the follow-up, record their answer, or snooze it."
      />
      <Suspense fallback={<PanelsSkeleton rows={5} />}>
        {searchParams.then((params) => (
          <TasksLoader scopeParam={params.scope} doneParam={params.done} />
        ))}
      </Suspense>
    </div>
  );
}

async function TasksLoader({ scopeParam, doneParam }: { scopeParam: string | string[] | undefined; doneParam: string | string[] | undefined }) {
  const showDone = doneParam === "1";
  const result = await attempt(
    requireMember().then((member) => {
      // Only managers can see the whole team's tasks.
      const scope = scopeParam === "all" && member.role !== "sdr" ? "all" : "mine";
      return loadTasks({ scope, includeDone: showDone }).then((data) => ({ data, scope }) as const);
    }),
  );
  if (!result.ok) return <PageError error={result.error} />;
  const { data, scope } = result.data;
  return (
    <div className="space-y-5">
      <DailyCounters limits={data.settings.dailyLimits} usage={data.usageToday} />
      <TasksBoard data={data} scope={scope} showDone={showDone} renderedAt={data.renderedAt} />
    </div>
  );
}
