import { Gauge } from "lucide-react";
import { DAILY_LIMIT_KEYS, DAILY_LIMIT_LABELS, type DailyLimits } from "@/lib/outreach/constants";
import type { DailyUsage } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";

/** Today's sends per channel against the team's daily limits (Settings → Daily limits). */
export function DailyCounters({ limits, usage, className }: { limits: DailyLimits; usage: DailyUsage; className?: string }) {
  return (
    <section className={cn("glass rounded-[20px] p-4", className)} aria-label="Today's outreach limits" data-testid="daily-counters">
      <p className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold">
        <Gauge className="size-4 text-brand" aria-hidden /> Your sends today
        <span className="hidden font-normal text-subtle-foreground sm:inline">· daily limits keep accounts safe</span>
      </p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {DAILY_LIMIT_KEYS.map((key) => {
          const used = usage[key] ?? 0;
          const limit = limits[key];
          const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
          const full = limit > 0 && used >= limit;
          return (
            <li key={key} className="space-y-1">
              <p className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="truncate text-muted-foreground">{DAILY_LIMIT_LABELS[key]}</span>
                <span className={cn("font-semibold tabular-nums", full && "text-hot")}>
                  {used}
                  <span className="font-normal text-subtle-foreground">/{limit}</span>
                </span>
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full rounded-full", full ? "bg-hot" : pct >= 80 ? "bg-warm" : "bg-gradient-brand")} style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
