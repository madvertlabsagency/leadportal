import type { Metadata } from "next";
import { Suspense } from "react";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { AiKeysPanel } from "@/components/settings/ai-keys-panel";
import { IcpsPanel } from "@/components/settings/icps-panel";
import { NotificationsPanel } from "@/components/settings/notifications-panel";
import { OutreachRulesPanel } from "@/components/settings/outreach-rules-panel";
import { ScoringPanel } from "@/components/settings/scoring-panel";
import { parseSettingsTab, SettingsTabs, type SettingsTab } from "@/components/settings/settings-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { attempt } from "@/lib/attempt";
import { loadNotificationsPage } from "@/lib/settings/load";
import { loadAiTab, loadIcpsTab, loadOutreachTab, loadScoringTab } from "@/lib/settings/workspace-load";

export const metadata: Metadata = { title: "Settings" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Workspace" title="Settings" description="How the portal works for your team: who you look for, how leads are scored, outreach rules, notifications and AI." />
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
    case "scoring": {
      const result = await attempt(loadScoringTab());
      return result.ok ? <ScoringPanel data={result.data} /> : <PageError error={result.error} />;
    }
    case "outreach": {
      const result = await attempt(loadOutreachTab());
      return result.ok ? <OutreachRulesPanel data={result.data} /> : <PageError error={result.error} />;
    }
    case "notifications": {
      const result = await attempt(loadNotificationsPage());
      return result.ok ? <NotificationsPanel data={result.data} /> : <PageError error={result.error} />;
    }
    case "ai": {
      const result = await attempt(loadAiTab());
      return result.ok ? <AiKeysPanel data={result.data} /> : <PageError error={result.error} />;
    }
    case "icps":
    default: {
      const result = await attempt(loadIcpsTab());
      return result.ok ? <IcpsPanel data={result.data} /> : <PageError error={result.error} />;
    }
  }
}
