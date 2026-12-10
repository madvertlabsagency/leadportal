"use client";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Contact,
  Clock,
  Cpu,
  Inbox,
  KeyRound,
  Loader2,
  Play,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  disableAutomaticCollection,
  enableAutomaticCollection,
  runSourceNow,
  setSourceEnabled,
} from "@/app/(portal)/sources/actions";
import { SourceIcon } from "@/components/feed/source-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useNow } from "@/lib/feed/use-now";
import { aiSearchMonthlyCostUsd } from "@/lib/sources/cost";
import { timeAgo } from "@/lib/leads/format";
import type { RunView, SourcesData, SourceView } from "@/lib/sources/types";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { SourceEditor } from "./source-editor";

const usd = (n: number) => (n < 1 ? `$${n.toFixed(n < 0.1 ? 3 : 2)}` : `$${n.toFixed(2)}`);

function StatusPill({ source }: { source: SourceView }) {
  if (!source.available) return <Badge variant="neutral">Not built yet</Badge>;
  if (!source.scheduled) return <Badge variant="brand">Always on</Badge>;
  if (source.setupProblem && source.lastStatus !== "running")
    return (
      <Badge className="bg-warm-soft text-warm" data-testid="needs-setup">
        <Wrench /> Needs setup
      </Badge>
    );
  if (source.lastStatus === "running")
    return (
      <Badge variant="brand">
        <Loader2 className="animate-spin" /> Running
      </Badge>
    );
  if (source.lastStatus === "error")
    return (
      <Badge className="bg-hot/10 text-hot">
        <XCircle /> Error
      </Badge>
    );
  if (source.lastStatus === "ok")
    return (
      <Badge variant="success">
        <CheckCircle2 /> Healthy
      </Badge>
    );
  return (
    <Badge variant="outline">
      <CircleDashed /> Never run
    </Badge>
  );
}

function EnrichmentPanel({ data }: { data: SourcesData }) {
  const e = data.enrichment;
  const stats: [number, string][] = [
    [e.enriched, "companies researched"],
    [e.withEmail, "with a business email"],
    [e.withPhone, "with a phone number"],
    [e.decisionMakers, "decision makers found"],
  ];
  const flags = [
    e.aiPeople ? "Claude reads team pages" : null,
    e.guessEmails ? "pattern emails (labelled guessed)" : null,
    e.webSearch ? `web search ${e.searchesToday}/${e.maxSearchesPerDay} today` : "web search off",
  ].filter(Boolean);
  return (
    <section className="glass rounded-[18px] p-4" data-testid="enrichment-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">
          <Contact className="size-3.5" /> Contact enrichment
        </p>
        <Badge variant={e.enabled ? "brand" : "neutral"}>{e.enabled ? "On" : "Off"}</Badge>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([n, label]) => (
          <div key={label}>
            <p className="text-2xl font-semibold tabular-nums">{n.toLocaleString()}</p>
            <p className="text-[12px] text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[12.5px] text-muted-foreground">
        {e.waiting} waiting · {e.noWebsite} without a website found · {flags.join(" · ")}. Reads only public company pages (robots.txt respected); social
        sites are linked, never read.
      </p>
    </section>
  );
}

function OverviewStrip({ data, now }: { data: SourcesData; now: Date }) {
  const pct = data.ai.budgetUsd > 0 ? Math.min(100, (data.ai.spendUsd / data.ai.budgetUsd) * 100) : 100;
  const s = data.scheduler;
  return (
    <div className="grid gap-3 md:grid-cols-3" data-testid="sources-overview">
      <div className="glass rounded-[18px] p-4">
        <p className="flex items-center gap-1.5 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">
          <Inbox className="size-3.5" /> Pipeline · last 24 h
        </p>
        <div className="mt-2 flex items-end gap-4">
          <div>
            <p className="text-2xl font-semibold tabular-nums">{data.queue.accepted24h}</p>
            <p className="text-[12px] text-muted-foreground">new leads</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-muted-foreground tabular-nums">{data.queue.rejected24h}</p>
            <p className="text-[12px] text-muted-foreground">filtered out</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-muted-foreground tabular-nums">{data.queue.duplicate24h}</p>
            <p className="text-[12px] text-muted-foreground">duplicates</p>
          </div>
        </div>
        <p className="mt-2 text-[12.5px] text-muted-foreground">
          {data.queue.pending} waiting{data.queue.error ? ` · ${data.queue.error} need a retry` : ""}
        </p>
      </div>

      <div className="glass rounded-[18px] p-4" data-testid="ai-panel">
        <p className="flex items-center gap-1.5 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">
          <Sparkles className="size-3.5" /> AI classification
        </p>
        <p className={cn("mt-2 text-[14px] font-medium", data.ai.mode === "rules" && "text-warm")}>{data.ai.label}</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={cn("h-full rounded-full", pct >= 90 ? "bg-hot" : "bg-gradient-brand")} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 text-[12.5px] text-muted-foreground">
          {usd(data.ai.spendUsd)} of {usd(data.ai.budgetUsd)} this month · {data.ai.calls.toLocaleString()} calls
        </p>
      </div>

      <div className="glass rounded-[18px] p-4" data-testid="scheduler-panel">
        <p className="flex items-center gap-1.5 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">
          <CalendarClock className="size-3.5" /> Automatic collection
        </p>
        {s ? (
          <>
            <p className={cn("mt-2 text-[14px] font-medium", !s.enabled && "text-warm")}>
              {s.enabled ? `On · every ${s.everyMinutes ?? "?"} min` : s.available ? "Off" : "Needs pg_cron + pg_net"}
            </p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {s.lastTickAt ? `Last run ${timeAgo(s.lastTickAt, now)} · ${s.lastTickSummary}` : "No automatic run yet."}
            </p>
            {data.isAdmin ? <SchedulerControls data={data} /> : null}
          </>
        ) : (
          <p className="mt-2 text-[13px] text-muted-foreground">Managers can see the schedule.</p>
        )}
      </div>
    </div>
  );
}

function SchedulerControls({ data }: { data: SourcesData }) {
  const [open, setOpen] = useState(false);
  const [every, setEvery] = useState(data.scheduler?.everyMinutes ?? 10);
  const [pending, start] = useTransition();
  const s = data.scheduler!;
  return (
    <>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant={s.enabled ? "secondary" : "primary"} onClick={() => setOpen(true)} disabled={data.mode === "demo"}>
          <Clock /> {s.enabled ? "Change schedule" : "Turn on"}
        </Button>
        {s.enabled ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await disableAutomaticCollection();
                if (r.ok) toast.success(r.message);
                else toast.error(r.error);
              })
            }
          >
            Turn off
          </Button>
        ) : null}
      </div>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Automatic collection"
        icon={<CalendarClock />}
        description="Supabase calls this portal on a schedule (pg_cron). Free on every plan; each run takes under a minute."
      >
        <div className="space-y-4">
          {s.missingExtensions.length ? (
            <p className="rounded-xl bg-warm-soft p-3 text-[13px]">
              First enable <b>{s.missingExtensions.join(" and ")}</b> in Supabase → Database → Extensions.
            </p>
          ) : null}
          <label className="block space-y-1.5 text-[13px]">
            <span className="font-medium">Run every</span>
            <select
              className="h-10 w-full rounded-[10px] bg-white px-3 ring-1 ring-border"
              value={every}
              onChange={(e) => setEvery(Number(e.target.value))}
            >
              {[5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </label>
          <p className="text-[12.5px] text-muted-foreground">
            Supabase will call <span className="font-mono">{typeof window === "undefined" ? "" : window.location.origin}/api/cron/tick</span> with a
            secret token kept in Supabase Vault. Each source still runs only as often as its own setting.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await enableAutomaticCollection({ appUrl: window.location.origin, everyMinutes: every });
                  if (r.ok) {
                    toast.success(r.message);
                    setOpen(false);
                  } else toast.error(r.error);
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : null} Save schedule
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function SourceCard({ source, data, now }: { source: SourceView; data: SourcesData; now: Date }) {
  const [editing, setEditing] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [toggling, startToggle] = useTransition();
  const [running, startRun] = useTransition();
  // Flips instantly; falls back to the saved value by itself if the save fails.
  const [enabled, setEnabled] = useOptimistic(source.isEnabled);

  // A source that isn't set up can be switched off, but not on.
  const blockedOn = Boolean(source.setupProblem) && !enabled;
  const canToggle = data.canManage && source.available && source.scheduled && data.mode === "live" && !blockedOn;
  const feeds = Array.isArray(source.config.feeds) ? source.config.feeds.length : null;
  const subs = Array.isArray(source.config.subreddits) ? source.config.subreddits.length : null;
  const editable = data.canManage && source.available && source.scheduled;

  return (
    <article
      className={cn("glass flex flex-col gap-3 rounded-[20px] p-4", !source.available && "opacity-75")}
      data-testid="source-card"
      data-kind={source.kind}
    >
      <header className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-border">
          <SourceIcon kind={source.kind} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold tracking-tight">{source.label}</h3>
            <StatusPill source={source} />
          </div>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{source.description}</p>
        </div>
        {source.scheduled && source.available ? (
          <Tooltip
            content={
              blockedOn ? "Set it up first (see the note below)" : canToggle ? (enabled ? "Switch off" : "Switch on") : "Managers can switch sources on and off"
            }
          >
            <span>
              <Switch
                aria-label={`${source.label} on/off`}
                checked={enabled}
                disabled={!canToggle || toggling}
                onCheckedChange={(next) =>
                  startToggle(async () => {
                    setEnabled(next);
                    const r = await setSourceEnabled({ id: source.id, enabled: next });
                    if (r.ok) toast.success(r.message);
                    else toast.error(r.error);
                  })
                }
              />
            </span>
          </Tooltip>
        ) : null}
      </header>

      {source.scheduled && source.available ? (
        <dl className="grid grid-cols-3 gap-2 rounded-[14px] bg-muted/40 p-3 text-[12.5px]">
          <div>
            <dt className="text-muted-foreground">Last run</dt>
            <dd className="font-medium">{source.lastRunAt ? timeAgo(source.lastRunAt, now) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">New last run</dt>
            <dd className="font-medium tabular-nums">{source.lastItemsFound}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Total found</dt>
            <dd className="font-medium tabular-nums">{source.totalItemsFound.toLocaleString()}</dd>
          </div>
        </dl>
      ) : null}

      {source.setupProblem ? (
        <p className="flex items-start gap-2 rounded-xl bg-warm-soft p-2.5 text-[12.5px]" data-testid="setup-problem">
          {source.missingEnv.length ? (
            <KeyRound className="mt-0.5 size-3.5 shrink-0 text-warm" />
          ) : (
            <Wrench className="mt-0.5 size-3.5 shrink-0 text-warm" />
          )}
          <span>
            {source.setupProblem}
            {source.isEnabled ? " Until then it switches itself off at its next run." : ""}
          </span>
        </p>
      ) : null}

      {source.lastStatus === "error" && source.lastError && !source.setupProblem ? (
        <p className="flex items-start gap-2 rounded-xl bg-hot-soft p-2.5 text-[12.5px] text-hot" data-testid="source-error">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">
            {source.lastError}
            {source.consecutiveFailures > 1 ? ` (${source.consecutiveFailures} runs in a row)` : ""}
          </span>
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {feeds !== null ? <Badge variant="outline">{feeds} feed{feeds === 1 ? "" : "s"}</Badge> : null}
        {subs !== null ? <Badge variant="outline">{subs} subreddits</Badge> : null}
        {source.usesAi ? (
          <Badge variant="outline" data-testid="ai-search-estimate">
            ≈ ${aiSearchMonthlyCostUsd(Number(source.config.searches_per_run ?? 3) || 3, source.runEveryMinutes).toFixed(0)}/month
          </Badge>
        ) : null}
        {source.scheduled && source.available ? (
          <Badge variant="outline">
            <Clock /> every {source.runEveryMinutes < 60 ? `${source.runEveryMinutes} min` : `${source.runEveryMinutes / 60} h`}
          </Badge>
        ) : null}
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground"
          onClick={() => setShowRules((v) => !v)}
          aria-expanded={showRules}
        >
          <ShieldCheck className="size-3.5" /> Rules we follow
          <ChevronDown className={cn("size-3.5 transition", showRules && "rotate-180")} />
        </button>
        <div className="ml-auto flex gap-2">
          {editable ? (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <Settings2 /> Edit
            </Button>
          ) : null}
          {editable ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={!data.canRunNow || running}
              title={data.canRunNow ? undefined : data.mode === "demo" ? "Demo mode" : "Needs SUPABASE_SECRET_KEY"}
              onClick={() =>
                startRun(async () => {
                  const r = await runSourceNow({ id: source.id });
                  if (r.ok) toast.success(r.message);
                  else toast.error(r.error);
                })
              }
            >
              {running ? <Loader2 className="animate-spin" /> : source.lastStatus === "error" ? <RotateCcw /> : <Play />}
              {running ? "Running…" : source.lastStatus === "error" ? "Retry" : "Run now"}
            </Button>
          ) : null}
        </div>
      </div>
      {showRules ? <p className="rounded-xl bg-muted/50 p-3 text-[12.5px] text-muted-foreground">{source.compliance}</p> : null}

      <Modal
        open={editing}
        onOpenChange={setEditing}
        title={`Edit ${source.label}`}
        icon={<Settings2 />}
        className="max-w-2xl"
      >
        <SourceEditor source={source} icps={data.icps} onDone={() => setEditing(false)} />
      </Modal>
    </article>
  );
}

function RunsTable({ runs, now }: { runs: RunView[]; now: Date }) {
  const [open, setOpen] = useState<number | null>(null);
  if (runs.length === 0) {
    return <p className="glass rounded-[18px] p-5 text-[13.5px] text-muted-foreground">No runs yet. Switch a source on and press Run now.</p>;
  }
  return (
    <div className="glass overflow-hidden rounded-[18px]" data-testid="runs-table">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/40 text-left text-[12px] text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">When</th>
            <th className="px-4 py-2.5 font-medium">Source</th>
            <th className="px-4 py-2.5 font-medium">Result</th>
            <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Items</th>
            <th className="px-4 py-2.5 text-right font-medium">New</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <FragmentRow key={run.id} run={run} now={now} open={open === run.id} onToggle={() => setOpen(open === run.id ? null : run.id)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FragmentRow({ run, now, open, onToggle }: { run: RunView; now: Date; open: boolean; onToggle: () => void }) {
  const seconds = run.finishedAt ? Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000)) : null;
  return (
    <>
      <tr className="cursor-pointer border-t border-border/70 hover:bg-muted/30" onClick={onToggle} aria-expanded={open}>
        <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">{timeAgo(run.startedAt, now)}</td>
        <td className="px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5">
            <SourceIcon kind={run.sourceKind} /> {run.sourceName}
          </span>
        </td>
        <td className="px-4 py-2.5">
          {run.status === "ok" ? (
            <span className="text-success">OK{seconds ? ` · ${seconds}s` : ""}</span>
          ) : run.status === "running" ? (
            <span className="text-brand">Running…</span>
          ) : (
            <span className="line-clamp-1 text-hot">{run.error ?? "Error"}</span>
          )}
        </td>
        <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{run.itemsFetched}</td>
        <td className="px-4 py-2.5 text-right font-medium tabular-nums">{run.itemsNew}</td>
      </tr>
      {open ? (
        <tr className="border-t border-border/50 bg-muted/20">
          <td colSpan={5} className="px-4 py-3">
            {run.log.length === 0 && !run.error ? <p className="text-muted-foreground">No log lines.</p> : null}
            {run.error ? <p className="mb-1 font-medium text-hot">{run.error}</p> : null}
            <ul className="space-y-0.5 font-mono text-[11.5px] text-muted-foreground">
              {run.log.map((l, i) => (
                <li key={i} className={cn(l.level === "error" && "text-hot", l.level === "warn" && "text-warm")}>
                  {new Date(l.at).toISOString().slice(11, 19)} {l.message}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function SourcesBoard({ data }: { data: SourcesData }) {
  const now = new Date(useNow(data.renderedAt));
  const router = useRouter();
  const [processing, startProcessing] = useTransition();

  // Live status: refresh when any source row changes (a run starts/finishes, someone toggles one).
  useEffect(() => {
    if (data.mode !== "live") return;
    const supabase = getSupabaseBrowserClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("sources-health")
      .on("postgres_changes", { event: "*", schema: "public", table: "sources" }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => router.refresh(), 400);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [data.mode, router]);

  const live = data.sources.filter((s) => s.available);
  const later = data.sources.filter((s) => !s.available);

  return (
    <div className="space-y-6">
      {data.mode === "demo" ? (
        <p className="rounded-xl bg-brand/5 p-3 text-[13px] text-muted-foreground ring-1 ring-brand/15" role="note">
          Demo mode: sample health data. Connect Supabase to collect real signals.
        </p>
      ) : null}
      {data.needsMigration ? (
        <div className="flex gap-3 rounded-[18px] bg-warm-soft p-4 text-[13.5px]" role="alert" data-testid="needs-migration">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warm" />
          <div>
            <p className="font-semibold">One database update is waiting</p>
            <p className="text-muted-foreground">
              Open Supabase → SQL Editor, paste the file <span className="font-mono">supabase/migrations/20261210000001_pipeline.sql</span> and press
              Run. Collection and AI filtering start working right after (README → step 6.1).
            </p>
          </div>
        </div>
      ) : null}
      <OverviewStrip data={data} now={now} />
      <EnrichmentPanel data={data} />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <Cpu className="size-4 text-brand" /> Connectors
          </h2>
          {data.canManage ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={!data.canRunNow || processing}
              onClick={() =>
                startProcessing(async () => {
                  const r = await runSourceNow({});
                  if (r.ok) toast.success(r.message);
                  else toast.error(r.error);
                })
              }
            >
              {processing ? <Loader2 className="animate-spin" /> : <Play />}
              Run everything due
            </Button>
          ) : null}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {live.map((s) => (
            <SourceCard key={s.id} source={s} data={data} now={now} />
          ))}
        </div>
        {later.length ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {later.map((s) => (
              <SourceCard key={s.id} source={s} data={data} now={now} />
            ))}
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold">
          <Clock className="size-4 text-brand" /> Recent runs
        </h2>
        <RunsTable runs={data.runs} now={now} />
      </section>
    </div>
  );
}
