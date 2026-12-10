import Link from "next/link";
import { cn } from "@/lib/utils";

export const SETTINGS_TABS = [{ key: "notifications", label: "Notifications" }] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]["key"];

export function parseSettingsTab(value: string | undefined): SettingsTab {
  return SETTINGS_TABS.some((t) => t.key === value) ? (value as SettingsTab) : "notifications";
}

/** Section switcher for the Settings page; the tab lives in the URL so it can be linked to. */
export function SettingsTabs({ active }: { active: SettingsTab }) {
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Settings sections">
      {SETTINGS_TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.key === "notifications" ? "/settings" : `/settings?tab=${tab.key}`}
          aria-current={tab.key === active ? "page" : undefined}
          scroll={false}
          className={cn(
            "h-8 shrink-0 rounded-full px-3.5 text-[13px] leading-8 font-medium ring-1 ring-inset transition",
            tab.key === active ? "bg-ink text-white ring-ink" : "bg-white text-foreground ring-border hover:bg-muted/60",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
