"use client";

import { useNow } from "@/lib/feed/use-now";
import type { LeadDetail } from "@/lib/outreach/types";
import { ActivityPanel, LeadTasksPanel } from "./activity-panel";
import { DraftsPanel } from "./drafts-panel";
import { CompanyPanel, DataSourcePanel, SignalPanel } from "./info-panels";
import { LeadProvider } from "./lead-context";
import { LeadHeader } from "./lead-header";
import { FollowUpCallout, OutreachTimeline } from "./outreach-timeline";
import { PeoplePanel } from "./people-panel";

export function LeadDetailView({ detail, renderedAt }: { detail: LeadDetail; renderedAt: number }) {
  const now = useNow(renderedAt);
  return (
    <LeadProvider detail={detail}>
      <div className="space-y-4" data-testid="lead-detail" data-lead-id={detail.lead.id}>
        <LeadHeader now={now} />
        <FollowUpCallout now={now} />
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <OutreachTimeline now={now} />
            <SignalPanel />
            <DraftsPanel />
            <ActivityPanel now={now} />
          </div>
          <div className="min-w-0 space-y-4">
            <PeoplePanel />
            <LeadTasksPanel now={now} />
            <CompanyPanel />
            <DataSourcePanel />
          </div>
        </div>
      </div>
    </LeadProvider>
  );
}
