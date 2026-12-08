import { Flame, Snowflake, Thermometer } from "lucide-react";
import { TIER_LABELS } from "@/lib/leads/format";
import type { ScoreTier } from "@/lib/leads/types";
import { cn } from "@/lib/utils";

const TIER_STYLE: Record<ScoreTier, { icon: typeof Flame; className: string }> = {
  hot: {
    icon: Flame,
    className:
      "bg-[linear-gradient(135deg,#ff6a3d,#f0442c)] text-white shadow-[0_6px_14px_-6px_rgb(240_68_44/0.75)] ring-1 ring-inset ring-white/25",
  },
  warm: {
    icon: Thermometer,
    className: "bg-[linear-gradient(135deg,#fff4dc,#ffe9b8)] text-[#9a5b00] ring-1 ring-inset ring-[#f5c56b]/60",
  },
  cold: { icon: Snowflake, className: "bg-cold-soft text-cold ring-1 ring-inset ring-border" },
};

export function ScoreBadge({ score, tier, className }: { score: number; tier: ScoreTier; className?: string }) {
  const { icon: Icon, className: tierClass } = TIER_STYLE[tier];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-xl py-1 pr-2.5 pl-2", tierClass, className)}
      aria-label={`Lead score ${score}, ${TIER_LABELS[tier]}`}
    >
      <Icon className="size-3.5" aria-hidden />
      <span className="text-[15px] leading-none font-semibold tabular-nums">{score}</span>
      <span className="text-[11px] leading-none font-semibold tracking-wide uppercase opacity-90 max-sm:sr-only">{TIER_LABELS[tier]}</span>
    </span>
  );
}
