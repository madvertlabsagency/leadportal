"use client";

import { BellRing, GripVertical, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type DragEvent } from "react";
import { toast } from "sonner";
import { moveLead } from "@/app/(portal)/leads/actions";
import { inputClass } from "@/components/forms/fields";
import { Select } from "@/components/outreach/controls";
import { PlatformIcon } from "@/components/outreach/platform";
import { OutcomeBadge } from "@/components/outreach/status";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Tooltip } from "@/components/ui/tooltip";
import { useNow } from "@/lib/feed/use-now";
import { STATUS_LABELS } from "@/lib/leads/format";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/leads/types";
import type { PipelineData } from "@/lib/outreach/load";
import { CLOSED_STATUSES, STATUS_STYLE } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import type { LeadListItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";

type Columns = Record<LeadStatus, { rows: LeadListItem[]; total: number }>;

function toColumns(data: PipelineData["columns"]): Columns {
  const out = {} as Columns;
  for (const status of LEAD_STATUSES) out[status] = { rows: [], total: 0 };
  for (const col of data) out[col.status] = { rows: col.rows, total: col.total };
  return out;
}

const TIER_DOT = { hot: "bg-hot", warm: "bg-warm", cold: "bg-cold" } as const;

export function PipelineBoard({
  data,
  filter,
  renderedAt,
}: {
  data: PipelineData;
  filter: { icp: string; owner: string; q: string };
  renderedAt: number;
}) {
  const router = useRouter();
  const now = useNow(renderedAt);
  const [columns, setColumns] = useState<Columns>(() => toColumns(data.columns));
  const [dragging, setDragging] = useState<{ id: string; from: LeadStatus } | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  const [search, setSearch] = useState(filter.q);
  const [, startTransition] = useTransition();
  const isManager = data.me.role !== "sdr";

  // Server data wins after every refresh (another rep moved a card, or our move was saved).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setColumns(toColumns(data.columns));
  }, [data.columns]);

  function navigate(patch: Partial<typeof filter>) {
    const next = { ...filter, ...patch };
    const params = new URLSearchParams();
    if (next.icp) params.set("icp", next.icp);
    if (next.owner && next.owner !== "all") params.set("owner", next.owner);
    if (next.q) params.set("q", next.q);
    const qs = params.toString();
    router.replace(qs ? `/pipeline?${qs}` : "/pipeline", { scroll: false });
  }

  function move(id: string, from: LeadStatus, to: LeadStatus) {
    if (from === to) return;
    const card = columns[from].rows.find((r) => r.id === id);
    if (!card) return;
    const before = columns;
    setColumns((cols) => ({
      ...cols,
      [from]: { rows: cols[from].rows.filter((r) => r.id !== id), total: Math.max(0, cols[from].total - 1) },
      [to]: { rows: [{ ...card, status: to }, ...cols[to].rows], total: cols[to].total + 1 },
    }));
    startTransition(async () => {
      const result = await moveLead({ leadId: id, status: to });
      if (result.ok) toast.success(`${card.companyName ?? card.personName ?? "Lead"} → ${STATUS_LABELS[to]}`);
      else {
        setColumns(before);
        toast.error(result.error);
      }
    });
  }

  function onDrop(event: DragEvent, to: LeadStatus) {
    event.preventDefault();
    setOver(null);
    if (dragging) move(dragging.id, dragging.from, to);
    setDragging(null);
  }

  const totalOpen = LEAD_STATUSES.filter((s) => !CLOSED_STATUSES.includes(s)).reduce((n, s) => n + columns[s].total, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative min-w-52 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            navigate({ q: search.trim() });
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden />
          <input
            type="search"
            aria-label="Search the pipeline"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company or person…"
            className={cn(inputClass, "pl-9")}
          />
        </form>
        {data.icps.length ? (
          <Select aria-label="ICP" className="w-48" value={filter.icp} onChange={(e) => navigate({ icp: e.target.value })}>
            <option value="">All ICPs</option>
            {data.icps.map((icp) => (
              <option key={icp.id} value={icp.id}>
                {icp.name}
              </option>
            ))}
          </Select>
        ) : null}
        <Select aria-label="Owner" className="w-44" value={filter.owner} onChange={(e) => navigate({ owner: e.target.value })}>
          <option value="all">Everyone&apos;s leads</option>
          <option value="me">My leads</option>
          <option value="unassigned">Unassigned</option>
          {isManager
            ? data.team
                .filter((m) => m.id !== data.me.id && m.isActive)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))
            : null}
        </Select>
        <span className="text-[13px] text-muted-foreground">{totalOpen} open deals</span>
      </div>

      <p className="text-[12.5px] text-subtle-foreground">
        Drag a card to another stage (or use its menu on mobile). Every move is saved and logged on the lead.
      </p>

      <div className="-mx-4 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10" data-testid="pipeline-board">
        <div className="flex gap-3" style={{ width: "max-content" }}>
          {LEAD_STATUSES.map((status) => {
            const style = STATUS_STYLE[status];
            const col = columns[status];
            return (
              <section
                key={status}
                aria-label={STATUS_LABELS[status]}
                data-status={status}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setOver(status);
                }}
                onDragLeave={() => setOver((s) => (s === status ? null : s))}
                onDrop={(e) => onDrop(e, status)}
                className={cn(
                  "flex w-[264px] shrink-0 flex-col rounded-[18px] bg-white/55 p-2 ring-1 ring-border/80 transition",
                  over === status && "bg-brand/[0.06] ring-2 ring-brand/40",
                )}
              >
                <header className="flex items-center gap-2 px-1.5 pt-1 pb-2">
                  <span className="size-2 rounded-full" style={{ backgroundColor: style.dot }} aria-hidden />
                  <h2 className="text-[13px] font-semibold">{STATUS_LABELS[status]}</h2>
                  <span className="rounded-full bg-muted px-1.5 text-[11.5px] font-medium text-muted-foreground tabular-nums">{col.total}</span>
                  <span className="ml-auto truncate text-[11px] text-subtle-foreground">{style.description}</span>
                </header>
                <ul className="flex min-h-24 flex-col gap-2">
                  {col.rows.map((lead) => (
                    <PipelineCard
                      key={lead.id}
                      lead={lead}
                      now={now}
                      dragging={dragging?.id === lead.id}
                      onDragStart={() => setDragging({ id: lead.id, from: status })}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                      onMove={(to) => move(lead.id, status, to)}
                    />
                  ))}
                  {col.rows.length === 0 ? (
                    <li className="rounded-xl border border-dashed border-border/80 p-3 text-center text-[12px] text-subtle-foreground">Drop leads here</li>
                  ) : null}
                  {col.total > col.rows.length ? (
                    <li className="px-1 text-center text-[12px]">
                      <Link href={`/leads?status=${status}`} className="font-medium text-brand hover:underline">
                        +{col.total - col.rows.length} more in the table
                      </Link>
                    </li>
                  ) : null}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PipelineCard({
  lead,
  now,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  lead: LeadListItem;
  now: number;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (to: LeadStatus) => void;
}) {
  const title = lead.companyName ?? lead.personName ?? "Unknown company";
  const due = lead.nextFollowUpAt && !CLOSED_STATUSES.includes(lead.status) ? dueLabel(lead.nextFollowUpAt, new Date(now)) : null;
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", lead.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      data-testid="pipeline-card"
      data-lead-id={lead.id}
      className={cn(
        "group cursor-grab rounded-2xl bg-white p-2.5 shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-border transition hover:shadow-glass active:cursor-grabbing",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-start gap-1.5">
        <GripVertical className="mt-0.5 size-3.5 shrink-0 text-subtle-foreground/60" aria-hidden />
        <div className="min-w-0 flex-1">
          <Link href={`/leads/${lead.id}`} className="line-clamp-1 text-[13.5px] font-semibold hover:text-brand" draggable={false}>
            {title}
          </Link>
          {lead.personName && lead.companyName ? (
            <p className="truncate text-[12px] text-muted-foreground">
              {lead.personName}
              {lead.personRole ? ` · ${lead.personRole}` : ""}
            </p>
          ) : null}
        </div>
        <Tooltip content={`Lead score ${lead.leadScore}`}>
          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold tabular-nums">
            <span className={cn("size-1.5 rounded-full", TIER_DOT[lead.scoreTier])} aria-hidden />
            {lead.leadScore}
          </span>
        </Tooltip>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-5 text-[11.5px] text-muted-foreground">
        {lead.icp ? (
          <span className="inline-flex max-w-full items-center gap-1 truncate">
            <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: lead.icp.color }} aria-hidden />
            {lead.icp.name}
          </span>
        ) : null}
        {lead.lastOutreachPlatform ? (
          <span className="inline-flex items-center gap-1">
            <PlatformIcon platform={lead.lastOutreachPlatform} className="size-3" />×{lead.outreachCount}
          </span>
        ) : null}
        {lead.outcome ? <OutcomeBadge outcome={lead.outcome} className="text-[10.5px] leading-4" /> : null}
        {due ? (
          <span className={cn("inline-flex items-center gap-0.5 font-medium", due.overdue ? "text-hot" : "text-muted-foreground")}>
            <BellRing className="size-3" aria-hidden />
            {due.text}
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex items-center gap-1.5 pl-5">
        {lead.owner ? (
          <Tooltip content={`Owner: ${lead.owner.name}`}>
            <span>
              <InitialsAvatar name={lead.owner.name} className="size-5 text-[9px] ring-1" />
            </span>
          </Tooltip>
        ) : (
          <span className="text-[11px] text-subtle-foreground">Unassigned</span>
        )}
        <select
          aria-label={`Move ${title} to`}
          value={lead.status}
          onChange={(e) => onMove(e.target.value as LeadStatus)}
          className="ml-auto h-6 max-w-28 cursor-pointer rounded-md bg-muted/70 px-1.5 text-[11px] text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s === lead.status ? STATUS_LABELS[s] : `Move to ${STATUS_LABELS[s]}`}
            </option>
          ))}
        </select>
      </div>
    </li>
  );
}
