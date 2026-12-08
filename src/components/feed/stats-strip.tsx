import { Flame, Gauge, PhoneCall, Sparkles, type LucideIcon } from "lucide-react";
import type { FeedStats } from "@/lib/feed/filter";

const TILES: { key: keyof FeedStats; label: string; icon: LucideIcon; suffix?: string; accent: string }[] = [
  { key: "total", label: "New · 24h", icon: Sparkles, accent: "from-brand/15 to-brand-cyan/10 text-brand" },
  { key: "hot", label: "Hot · 24h", icon: Flame, accent: "from-hot/15 to-[#ff8a4c]/10 text-hot" },
  { key: "avgScore", label: "Avg. score", icon: Gauge, accent: "from-[#8b5cf6]/15 to-[#a78bfa]/10 text-[#7c3aed]" },
  { key: "contactablePct", label: "Email / phone", icon: PhoneCall, suffix: "%", accent: "from-success/15 to-[#34d399]/10 text-success" },
];

export function StatsStrip({ stats }: { stats: FeedStats }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {TILES.map(({ key, label, icon: Icon, suffix, accent }) => (
        <div key={key} className="glass flex items-center gap-3 rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5" title={key === "contactablePct" ? "Share of last-24h leads with a public email, phone or WhatsApp" : undefined}>
          <span className={`flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${accent}`}>
            <Icon className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0">
            <dt className="truncate text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold tracking-tight tabular-nums" data-testid={`stat-${key}`}>
              {stats[key]}
              {suffix ?? ""}
            </dd>
          </div>
        </div>
      ))}
    </dl>
  );
}
