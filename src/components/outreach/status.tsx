import { STATUS_LABELS } from "@/lib/leads/format";
import type { LeadStatus } from "@/lib/leads/types";
import { OUTCOME_INFO, STATUS_STYLE, type Outcome } from "@/lib/outreach/constants";
import { cn } from "@/lib/utils";

export function StatusPill({ status, className }: { status: LeadStatus; className?: string }) {
  const style = STATUS_STYLE[status];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] leading-5 font-medium whitespace-nowrap", style.soft, style.text, className)}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: style.dot }} aria-hidden />
      {STATUS_LABELS[status]}
    </span>
  );
}

const OUTCOME_TONE = {
  good: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  neutral: "bg-amber-50 text-amber-700 ring-amber-200/70",
  bad: "bg-rose-50 text-rose-700 ring-rose-200/70",
} as const;

export function OutcomeBadge({ outcome, className }: { outcome: Outcome; className?: string }) {
  const info = OUTCOME_INFO[outcome];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] leading-5 font-medium whitespace-nowrap ring-1 ring-inset",
        OUTCOME_TONE[info.tone],
        className,
      )}
    >
      {info.short}
    </span>
  );
}

export function outcomeToneClass(outcome: Outcome): string {
  return OUTCOME_TONE[OUTCOME_INFO[outcome].tone];
}
