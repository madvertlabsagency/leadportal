"use client";

import { ArrowUp, Bell, BellOff, Loader2, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip } from "@/components/ui/tooltip";
import { DemoFeedSource } from "@/lib/feed/demo-source";
import { computeStats, matchesFilter, toStatPoint, upsertLead } from "@/lib/feed/filter";
import { SupabaseFeedSource } from "@/lib/feed/supabase-source";
import { DEFAULT_FILTER, type ConnectionState, type FeedFilter, type FeedSource, type StatPoint } from "@/lib/feed/types";
import { useFeedAlerts } from "@/lib/feed/use-feed-alerts";
import { useNow } from "@/lib/feed/use-now";
import { FEED_PAGE_SIZE } from "@/lib/leads/feed-query";
import type { FeedLead, IcpSummary } from "@/lib/leads/types";
import { cn } from "@/lib/utils";
import { FeedEmptyState } from "./empty-state";
import { FeedToolbar } from "./feed-toolbar";
import { LeadCard } from "./lead-card";
import { LeadCardSkeleton } from "./feed-skeleton";
import { StatsStrip } from "./stats-strip";

type Props = {
  mode: "live" | "demo";
  initialLeads: FeedLead[];
  initialStats: StatPoint[];
  icps: IcpSummary[];
  renderedAt: number;
  /** Leads at or above this score raise an in-app alert (settings.notifications.instant_alert_min_score). */
  alertMinScore?: number;
};

const AT_TOP_PX = 160;

export function LiveFeed({ mode, initialLeads, initialStats, icps, renderedAt, alertMinScore = 85 }: Props) {
  const [source] = useState<FeedSource>(() =>
    mode === "demo" ? new DemoFeedSource(initialLeads) : new SupabaseFeedSource(),
  );
  const [filter, setFilter] = useState<FeedFilter>(DEFAULT_FILTER);
  const [queryInput, setQueryInput] = useState("");
  const [leads, setLeads] = useState<FeedLead[]>(initialLeads);
  const [pending, setPending] = useState<FeedLead[]>([]);
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const [statPoints, setStatPoints] = useState<StatPoint[]>(initialStats);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  // Track the focused lead by id so new arrivals never move your selection.
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refetching, setRefetching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(initialLeads.length >= FEED_PAGE_SIZE);

  const now = useNow(renderedAt);
  const { prefs, toggleSound, toggleNotify, announce } = useFeedAlerts();
  const filterRef = useRef(filter);
  const announceRef = useRef(announce);
  const searchRef = useRef<HTMLInputElement>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    filterRef.current = filter;
    announceRef.current = announce;
  });

  const markNew = useCallback((ids: string[]) => {
    setNewIds((prev) => new Set([...prev, ...ids]));
    setTimeout(() => {
      setNewIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }, 6000);
  }, []);

  // ---- Realtime -------------------------------------------------------------
  useEffect(() => {
    return source.subscribe({
      onInsert(lead) {
        setStatPoints((points) => (points.some((p) => p.id === lead.id) ? points : [toStatPoint(lead), ...points]));
        announceRef.current(lead);
        if (lead.leadScore >= alertMinScore) {
          toast(`🔥 Hot lead · ${lead.leadScore}`, {
            description: `${lead.companyName ?? "New company"} — ${lead.summary ?? ""}`,
            duration: 6000,
          });
        }
        if (!matchesFilter(lead, filterRef.current)) return;
        if (window.scrollY > AT_TOP_PX) {
          setPending((list) => (list.some((l) => l.id === lead.id) ? list : [lead, ...list]));
        } else {
          setLeads((list) => upsertLead(list, lead));
          markNew([lead.id]);
        }
      },
      onUpdate(lead) {
        const replace = (list: FeedLead[]) => (list.some((l) => l.id === lead.id) ? upsertLead(list, lead) : list);
        setLeads(replace);
        setPending(replace);
        setStatPoints((points) => points.map((p) => (p.id === lead.id ? toStatPoint(lead) : p)));
      },
      onRemove(id) {
        setLeads((list) => list.filter((l) => l.id !== id));
        setPending((list) => list.filter((l) => l.id !== id));
        setStatPoints((points) => points.filter((p) => p.id !== id));
      },
      onConnection: setConnection,
    });
  }, [source, markNew, alertMinScore]);

  // ---- Filters ---------------------------------------------------------------
  useEffect(() => {
    const t = setTimeout(() => setFilter((f) => (f.query === queryInput ? f : { ...f, query: queryInput })), 300);
    return () => clearTimeout(t);
  }, [queryInput]);

  const firstFilterRun = useRef(true);
  useEffect(() => {
    if (firstFilterRun.current) {
      firstFilterRun.current = false;
      return;
    }
    let cancelled = false;
    setRefetching(true);
    source
      .fetchPage(filter)
      .then((page) => {
        if (cancelled) return;
        setLeads(page);
        setPending([]);
        setHasMore(page.length >= FEED_PAGE_SIZE);
        setSelectedId(null);
      })
      .catch((error: Error) => toast.error("Couldn't load leads", { description: error.message }))
      .finally(() => !cancelled && setRefetching(false));
    return () => {
      cancelled = true;
    };
  }, [filter, source]);

  const loadMore = async () => {
    const last = leads.at(-1);
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = await source.fetchPage(filter, last.createdAt);
      setLeads((list) => page.reduce(upsertLead, list));
      setHasMore(page.length >= FEED_PAGE_SIZE);
    } catch (error) {
      toast.error("Couldn't load more leads", { description: (error as Error).message });
    } finally {
      setLoadingMore(false);
    }
  };

  // ---- "N new leads" pill ------------------------------------------------------
  const flushPending = useCallback(() => {
    if (!pending.length) return;
    const queued = pending;
    setPending([]);
    setLeads((list) => queued.reduce(upsertLead, list));
    markNew(queued.map((l) => l.id));
  }, [pending, markNew]);

  useEffect(() => {
    if (!pending.length) return;
    const onScroll = () => window.scrollY < 40 && flushPending();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pending.length, flushPending]);

  // ---- Keyboard shortcuts: J/K move, E email, L LinkedIn, O original post, / search ----
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const key = event.key.toLowerCase();

      if (key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      const index = leads.findIndex((l) => l.id === selectedId);
      if (key === "j" || key === "k") {
        event.preventDefault();
        const next = Math.max(0, Math.min(leads.length - 1, key === "j" ? index + 1 : index - 1));
        const id = leads[next]?.id ?? null;
        setSelectedId(id);
        if (id) cardRefs.current.get(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        return;
      }
      const lead = leads[index];
      if (!lead) return;
      const open = (href: string | undefined, sameTab = false) => {
        if (!href) return toast.message(`No ${key === "e" ? "email" : key === "l" ? "LinkedIn" : "post link"} for this lead`);
        if (sameTab) window.location.href = href;
        else window.open(href, "_blank", "noopener,noreferrer");
      };
      if (key === "enter" && !lead.id.startsWith("demo-live-")) router.push(`/leads/${lead.id}`);
      else if (key === "e") open(lead.channels.email?.href, true);
      else if (key === "l") open(lead.channels.linkedin?.href);
      else if (key === "o") open(lead.channels.post?.href);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leads, selectedId, router]);

  const stats = useMemo(() => computeStats(statPoints, now), [statPoints, now]);
  const isFiltered = filter.icpId !== "all" || filter.tier !== "all" || filter.query.trim() !== "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ConnectionPill state={connection} mode={mode} />
        <div className="flex items-center gap-1.5">
          <Tooltip content={prefs.sound ? "Mute new-lead chime" : "Play a chime for new warm/hot leads"}>
            <Button variant="secondary" size="icon-sm" onClick={toggleSound} aria-pressed={prefs.sound} aria-label="Sound alerts">
              {prefs.sound ? <Volume2 className="text-brand" /> : <VolumeX />}
            </Button>
          </Tooltip>
          <Tooltip content={prefs.notify ? "Turn off browser notifications" : "Notify me when the tab is in the background"}>
            <Button
              variant="secondary"
              size="icon-sm"
              onClick={() => void toggleNotify()}
              aria-pressed={prefs.notify}
              aria-label="Browser notifications"
            >
              {prefs.notify ? <Bell className="text-brand" /> : <BellOff />}
            </Button>
          </Tooltip>
        </div>
      </div>

      <StatsStrip stats={stats} />

      <div className="relative z-20 sm:sticky sm:top-[68px] lg:top-3">
        <FeedToolbar
          icps={icps}
          filter={filter}
          queryInput={queryInput}
          onQueryInput={setQueryInput}
          onChange={(next) => setFilter((f) => ({ ...f, ...next }))}
          searchRef={searchRef}
        />
        {pending.length > 0 ? (
          <div className="pointer-events-none absolute inset-x-0 top-full flex justify-center pt-3">
            <button
              type="button"
              onClick={() => {
                window.scrollTo({ top: 0, behavior: "smooth" });
                flushPending();
              }}
              data-testid="new-leads-pill"
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-brand px-4 py-2 text-sm font-semibold text-white shadow-brand ring-1 ring-white/30 transition hover:brightness-105"
            >
              <ArrowUp className="size-4" />
              {pending.length} new lead{pending.length === 1 ? "" : "s"}
            </button>
          </div>
        ) : null}
      </div>

      <section aria-label="Leads" aria-busy={refetching} className={cn("space-y-4 transition-opacity", refetching && "opacity-60")}>
        {leads.length === 0 && !refetching ? <FeedEmptyState filtered={isFiltered} mode={mode} /> : null}
        {leads.map((lead) => (
          <LeadCard
            key={lead.id}
            ref={(el) => {
              if (el) cardRefs.current.set(lead.id, el);
              else cardRefs.current.delete(lead.id);
            }}
            lead={lead}
            now={now}
            selected={lead.id === selectedId}
            isNew={newIds.has(lead.id)}
            onSelect={() => setSelectedId(lead.id)}
          />
        ))}
        {loadingMore ? <LeadCardSkeleton /> : null}
      </section>

      {hasMore && leads.length > 0 ? (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? <Loader2 className="animate-spin" /> : null}
            Load older leads
          </Button>
        </div>
      ) : null}

      <p className="hidden items-center justify-center gap-3 pt-2 text-xs text-subtle-foreground md:flex">
        <span className="inline-flex items-center gap-1">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd> move
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>Enter</Kbd> open lead
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>E</Kbd> email
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>L</Kbd> LinkedIn
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>O</Kbd> original post
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>/</Kbd> search
        </span>
      </p>
    </div>
  );
}

function ConnectionPill({ state, mode }: { state: ConnectionState; mode: "live" | "demo" }) {
  const live = state === "live";
  const label =
    mode === "demo"
      ? live
        ? "Demo · simulated realtime"
        : "Demo · starting…"
      : { connecting: "Connecting…", live: "Live · realtime", reconnecting: "Reconnecting…", offline: "Offline" }[state];
  return (
    <span
      data-testid="connection-pill"
      data-state={state}
      className="inline-flex items-center gap-2 rounded-full bg-white/80 py-1 pr-3 pl-2.5 text-xs font-medium ring-1 ring-border"
    >
      <span
        className={cn(
          "size-2 rounded-full",
          live ? "animate-pulse-dot bg-success" : state === "offline" ? "bg-cold" : "bg-warm",
        )}
        aria-hidden
      />
      {label}
    </span>
  );
}
