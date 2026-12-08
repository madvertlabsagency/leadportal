"use client";

import { Search, X } from "lucide-react";
import type { RefObject } from "react";
import { Kbd } from "@/components/ui/kbd";
import type { FeedFilter } from "@/lib/feed/types";
import type { IcpSummary, ScoreTier } from "@/lib/leads/types";
import { cn } from "@/lib/utils";

const TIERS: { value: ScoreTier | "all"; label: string; dot?: string }[] = [
  { value: "all", label: "All scores" },
  { value: "hot", label: "Hot", dot: "#f0442c" },
  { value: "warm", label: "Warm", dot: "#f59e0b" },
  { value: "cold", label: "Cold", dot: "#94a3b8" },
];

function Chip({
  active,
  onClick,
  children,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-testid={testId}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition",
        active
          ? "bg-ink text-white shadow-[0_6px_14px_-8px_rgb(11_15_25/0.7)]"
          : "text-muted-foreground hover:bg-white hover:text-foreground hover:shadow-sm",
      )}
    >
      {children}
    </button>
  );
}

export function FeedToolbar({
  icps,
  filter,
  queryInput,
  onQueryInput,
  onChange,
  searchRef,
}: {
  icps: IcpSummary[];
  filter: FeedFilter;
  queryInput: string;
  onQueryInput: (value: string) => void;
  onChange: (next: Partial<FeedFilter>) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="glass glass-strong flex flex-wrap items-center gap-x-1 gap-y-1.5 rounded-2xl p-1.5">
      <div
        className="flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,black_88%,transparent)]"
        role="group"
        aria-label="Filter by ICP"
      >
        <Chip active={filter.icpId === "all"} onClick={() => onChange({ icpId: "all" })} testId="icp-all">
          All ICPs
        </Chip>
        {icps.map((icp) => (
          <Chip key={icp.id} active={filter.icpId === icp.id} onClick={() => onChange({ icpId: icp.id })} testId={`icp-${icp.slug}`}>
            <span className="size-2 rounded-full ring-2 ring-white/70" style={{ backgroundColor: icp.color }} aria-hidden />
            {icp.name}
          </Chip>
        ))}
      </div>

      <span aria-hidden className="mx-1 hidden h-5 w-px bg-border sm:block" />

      <div className="flex max-w-full items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Filter by score">
        {TIERS.map((t) => (
          <Chip key={t.value} active={filter.tier === t.value} onClick={() => onChange({ tier: t.value })} testId={`tier-${t.value}`}>
            {t.dot ? <span className="size-2 rounded-full" style={{ backgroundColor: t.dot }} aria-hidden /> : null}
            {t.label}
          </Chip>
        ))}
      </div>

      <label className="relative min-w-[220px] flex-1 basis-[240px]">
        <span className="sr-only">Search leads</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
        <input
          ref={searchRef}
          value={queryInput}
          onChange={(e) => onQueryInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onQueryInput("");
              e.currentTarget.blur();
            }
          }}
          placeholder="Search company, person, quote…"
          className="h-9 w-full rounded-xl bg-white/80 pr-14 pl-9 text-sm ring-1 ring-border transition outline-none placeholder:text-subtle-foreground focus:bg-white focus:ring-2 focus:ring-ring/50"
        />
        {queryInput ? (
          <button
            type="button"
            onClick={() => onQueryInput("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-subtle-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        ) : (
          <Kbd className="absolute top-1/2 right-2 -translate-y-1/2">/</Kbd>
        )}
      </label>
    </div>
  );
}
