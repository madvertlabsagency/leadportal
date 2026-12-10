import type { Metadata } from "next";
import { Suspense } from "react";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { NotificationsPanel } from "@/components/settings/notifications-panel";
import { parseSettingsTab, SettingsTabs, type SettingsTab } from "@/components/settings/settings-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { attempt } from "@/lib/attempt";
import { loadNotificationsPage } from "@/lib/settings/load";

export const metadata: Metadata = { title: "Settings" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Workspace" title="Settings" description="How the portal works for your team: who gets told about what, and when." />
      <Suspense fallback={<PanelsSkeleton rows={4} />}>
        {searchParams.then((params) => {
          const raw = Array.isArray(params.tab) ? params.tab[0] : params.tab;
          const tab = parseSettingsTab(raw);
          return (
            <div className="space-y-5">
              <SettingsTabs active={tab} />
              <SettingsSection tab={tab} />
            </div>
          );
        })}
      </Suspense>
    </div>
  );
}

async function SettingsSection({ tab }: { tab: SettingsTab }) {
  switch (tab) {
    case "notifications":
    default: {
      const result = await attempt(loadNotificationsPage());
      if (!result.ok) return <PageError error={result.error} />;
      return <NotificationsPanel data={result.data} />;
    }
  }
}
