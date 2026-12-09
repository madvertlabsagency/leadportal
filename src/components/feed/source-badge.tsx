import { Bell, Bookmark, Briefcase, BriefcaseBusiness, Rss, Send, Sparkles, type LucideIcon } from "lucide-react";
import { BrandIcon, type BrandGlyph } from "@/components/icons/brand-icons";
import { sourceLabel } from "@/lib/leads/format";
import { cn } from "@/lib/utils";

const SOURCE_ICONS: Record<string, { glyph?: BrandGlyph; icon?: LucideIcon; color: string }> = {
  reddit: { glyph: "reddit", color: "#FF4500" },
  hackernews: { glyph: "hackernews", color: "#F0652F" },
  x: { glyph: "x", color: "#0b0f19" },
  google_alerts: { icon: Bell, color: "#4285F4" },
  rss: { icon: Rss, color: "#f97316" },
  ats: { icon: Briefcase, color: "#0f6bff" },
  manual: { icon: Bookmark, color: "#8b5cf6" },
  ai_search: { icon: Sparkles, color: "#0f6bff" },
  ai_jobs: { icon: BriefcaseBusiness, color: "#0ea5a4" },
  outreach: { icon: Send, color: "#6366f1" },
};

export function SourceIcon({ kind, className }: { kind: string; className?: string }) {
  const entry = SOURCE_ICONS[kind] ?? { icon: Rss, color: "#5b6578" };
  if (entry.glyph) return <BrandIcon name={entry.glyph} className={cn("size-3.5", className)} style={{ color: entry.color }} />;
  const Icon = entry.icon!;
  return <Icon className={cn("size-3.5", className)} style={{ color: entry.color }} aria-hidden />;
}

export function SourceBadge({ kind }: { kind: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <SourceIcon kind={kind} />
      {sourceLabel(kind)}
    </span>
  );
}
