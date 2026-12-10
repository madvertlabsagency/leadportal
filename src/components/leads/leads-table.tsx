"use client";

import { BellRing, Bookmark, ChevronLeft, ChevronRight, Columns3, Filter, Mail, Phone, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { bulkUpdateLeads, deleteView, saveView } from "@/app/(portal)/leads/actions";
import { BrandIcon } from "@/components/icons/brand-icons";
import { TextInput, inputClass } from "@/components/forms/fields";
import { Select } from "@/components/outreach/controls";
import { PlatformIcon } from "@/components/outreach/platform";
import { OutcomeBadge, StatusPill } from "@/components/outreach/status";
import { useAction } from "@/components/outreach/use-action";
import { SourceIcon } from "@/components/feed/source-badge";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ExportMenu } from "./export-menu";
import { SheetsDot, SheetsStatusPanel, sheetsTone } from "./sheets-status";
import { useNow } from "@/lib/feed/use-now";
import { STATUS_LABELS, countryFlag, sourceLabel, timeAgo } from "@/lib/leads/format";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/leads/types";
import type { LeadsTableData } from "@/lib/outreach/load";
import { CLOSED_STATUSES, OUTCOMES, OUTCOME_INFO } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import {
  HAS_CHANNELS,
  LEADS_PAGE_SIZE,
  LEAD_SORTS,
  PRESET_VIEWS,
  SORT_LABELS,
  isFiltered,
  leadQueryToSearch,
  type LeadQuery,
} from "@/lib/outreach/lead-query";
import type { LeadListItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";

const COLUMNS = [
  { key: "person", label: "Person" },
  { key: "icp", label: "ICP" },
  { key: "score", label: "Score" },
  { key: "status", label: "Stage" },
  { key: "owner", label: "Owner" },
  { key: "outreach", label: "Outreach" },
  { key: "followUp", label: "Follow-up" },
  { key: "contacts", label: "Contacts" },
  { key: "source", label: "Source" },
  { key: "country", label: "Country" },
  { key: "created", label: "Found" },
  { key: "activity", label: "Last activity" },
] as const;
type ColumnKey = (typeof COLUMNS)[number]["key"];
const DEFAULT_COLUMNS: ColumnKey[] = ["person", "icp", "score", "status", "owner", "outreach", "followUp", "contacts"];
const STORAGE_KEY = "madvert.leads.columns.v1";

const TIER_STYLE = { hot: "bg-hot text-white", warm: "bg-warm-soft text-[#9a5b00]", cold: "bg-cold-soft text-cold" } as const;
const HAS_LABELS = { email: "Has email", phone: "Has phone", linkedin: "Has LinkedIn", whatsapp: "Has WhatsApp" } as const;

export function LeadsTable({ data, query, renderedAt }: { data: LeadsTableData; query: LeadQuery; renderedAt: number }) {
  const router = useRouter();
  const now = useNow(renderedAt);
  const [search, setSearch] = useState(query.q);
  const [showFilters, setShowFilters] = useState(isFiltered({ ...query, q: "" }));
  const [columns, setColumns] = useState<ColumnKey[]>(DEFAULT_COLUMNS);
  const [showColumns, setShowColumns] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, run] = useAction();
  const isManager = data.me.role !== "sdr";
  const currentSearch = leadQueryToSearch(query);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as unknown;
      if (Array.isArray(saved)) {
        const valid = saved.filter((k): k is ColumnKey => COLUMNS.some((c) => c.key === k));
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (valid.length) setColumns(valid);
      }
    } catch {
      /* ignore */
    }
  }, []);

  // A new page of rows clears the selection.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(new Set());
  }, [data.rows]);

  function toggleColumn(key: ColumnKey) {
    setColumns((cols) => {
      const next = cols.includes(key) ? cols.filter((c) => c !== key) : COLUMNS.map((c) => c.key).filter((k) => k === key || cols.includes(k));
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });
  }

  function go(patch: Partial<LeadQuery>) {
    const qs = leadQueryToSearch({ ...query, page: 1, ...patch });
    router.push(qs ? `/leads?${qs}` : "/leads", { scroll: false });
  }

  function toggleIn<T>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  }

  const pages = Math.max(1, Math.ceil(data.total / LEADS_PAGE_SIZE));
  const allOnPage = data.rows.length > 0 && data.rows.every((r) => selected.has(r.id));
  const show = (key: ColumnKey) => columns.includes(key);
  const views = useMemo(
    () => [
      ...PRESET_VIEWS.map((v) => ({ name: v.name, search: leadQueryToSearch(v.query), saved: false })),
      ...data.savedViews.map((v) => ({ name: v.name, search: v.query, saved: true })),
    ],
    [data.savedViews],
  );

  return (
    <div className="space-y-3">
      {/* Views */}
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Views">
        <Link
          href="/leads"
          scroll={false}
          className={cn("h-7 rounded-full px-3 text-[12.5px] leading-7 font-medium ring-1 ring-inset", !currentSearch ? "bg-ink text-white ring-ink" : "bg-white ring-border hover:bg-muted/60")}
        >
          All leads
        </Link>
        {views.map((v) => {
          const active = v.search === currentSearch && Boolean(currentSearch);
          return (
            <span key={`${v.saved}-${v.name}`} className="inline-flex items-center">
              <Link
                href={`/leads?${v.search}`}
                scroll={false}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12.5px] font-medium ring-1 ring-inset",
                  active ? "bg-ink text-white ring-ink" : "bg-white ring-border hover:bg-muted/60",
                  v.saved && "pr-2",
                )}
              >
                {v.saved ? <Bookmark className="size-3" aria-hidden /> : null}
                {v.name}
              </Link>
              {v.saved ? (
                <button
                  type="button"
                  aria-label={`Delete view ${v.name}`}
                  className="-ml-1 flex size-5 items-center justify-center rounded-full text-subtle-foreground hover:bg-muted hover:text-hot"
                  onClick={() => run(() => deleteView({ name: v.name }))}
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </span>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative min-w-56 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: search.trim() });
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden />
          <input
            type="search"
            aria-label="Search leads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, person, summary…"
            className={cn(inputClass, "pl-9")}
          />
        </form>
        <Select aria-label="Sort" className="w-44" value={query.sort} onChange={(e) => go({ sort: e.target.value as LeadQuery["sort"] })}>
          {LEAD_SORTS.map((s) => (
            <option key={s} value={s}>
              Sort: {SORT_LABELS[s]}
            </option>
          ))}
        </Select>
        <Button variant={showFilters ? "ink" : "secondary"} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
          <Filter /> Filters
        </Button>
        <ExportMenu
          search={currentSearch}
          total={data.total}
          badge={data.sheets.configured ? <SheetsDot tone={sheetsTone(data.sheets)} className="-mr-1" /> : null}
          footer={<SheetsStatusPanel status={data.sheets} now={now} canSync={isManager} />}
        />
        <div className="relative">
          <Button variant="secondary" onClick={() => setShowColumns((v) => !v)} aria-expanded={showColumns}>
            <Columns3 /> Columns
          </Button>
          {showColumns ? (
            <div className="absolute right-0 z-20 mt-1.5 w-52 rounded-2xl bg-white p-2 shadow-glass-lg ring-1 ring-border" role="menu">
              {COLUMNS.map((c) => (
                <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-muted/60">
                  <input type="checkbox" checked={show(c.key)} onChange={() => toggleColumn(c.key)} className="accent-[#0f6bff]" />
                  {c.label}
                </label>
              ))}
            </div>
          ) : null}
        </div>
        <SaveViewButton search={currentSearch} disabled={!currentSearch} />
      </div>

      {showFilters ? (
        <div className="glass grid gap-3 rounded-[18px] p-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="lead-filters">
          <Select aria-label="ICP" value={query.icp ?? ""} onChange={(e) => go({ icp: e.target.value || null })}>
            <option value="">All ICPs</option>
            {data.icps.map((icp) => (
              <option key={icp.id} value={icp.id}>
                {icp.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Score" value={query.tier ?? ""} onChange={(e) => go({ tier: (e.target.value || null) as LeadQuery["tier"] })}>
            <option value="">Any score</option>
            <option value="hot">Hot (85+)</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
          </Select>
          <Select aria-label="Owner" value={query.owner} onChange={(e) => go({ owner: e.target.value })}>
            <option value="all">Any owner</option>
            <option value="me">My leads</option>
            <option value="unassigned">Unassigned</option>
            {data.team
              .filter((m) => m.id !== data.me.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </Select>
          <Select aria-label="Response" value={query.outcome ?? ""} onChange={(e) => go({ outcome: (e.target.value || null) as LeadQuery["outcome"] })}>
            <option value="">Any response</option>
            <option value="none">No response recorded</option>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {OUTCOME_INFO[o].label}
              </option>
            ))}
          </Select>
          <Select aria-label="Origin" value={query.origin} onChange={(e) => go({ origin: e.target.value as LeadQuery["origin"] })}>
            <option value="all">Found by the portal + our outreach</option>
            <option value="intent">Found by the portal</option>
            <option value="outreach">Pitched directly by the team</option>
          </Select>
          <Select aria-label="Source" value={query.source ?? ""} onChange={(e) => go({ source: e.target.value || null })}>
            <option value="">Any source</option>
            {["reddit", "google_alerts", "rss", "ats", "hackernews", "manual", "ai_search", "ai_jobs", "outreach"].map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </Select>
          <TextInput
            aria-label="Country code"
            placeholder="Country (e.g. AE, US)"
            defaultValue={query.country ?? ""}
            maxLength={2}
            onBlur={(e) => {
              const v = e.target.value.trim().toUpperCase();
              if (v !== (query.country ?? "")) go({ country: /^[A-Z]{2}$/.test(v) ? v : null });
            }}
          />
          <div className="flex items-center gap-1.5">
            <TextInput type="date" aria-label="Found from" value={query.from ?? ""} onChange={(e) => go({ from: e.target.value || null })} />
            <span className="text-muted-foreground">–</span>
            <TextInput type="date" aria-label="Found until" value={query.to ?? ""} onChange={(e) => go({ to: e.target.value || null })} />
          </div>
          <div className="flex flex-wrap gap-1.5 sm:col-span-2 lg:col-span-4">
            {LEAD_STATUSES.map((s) => (
              <Chip key={s} active={query.status.includes(s)} onClick={() => go({ status: toggleIn(query.status, s) })}>
                {STATUS_LABELS[s]}
              </Chip>
            ))}
            <span className="mx-1 w-px self-stretch bg-border" aria-hidden />
            {HAS_CHANNELS.map((c) => (
              <Chip key={c} active={query.has.includes(c)} onClick={() => go({ has: toggleIn(query.has, c) })}>
                {HAS_LABELS[c]}
              </Chip>
            ))}
            <Chip active={query.followUp === "due"} onClick={() => go({ followUp: query.followUp ? null : "due" })}>
              Follow-up due
            </Chip>
            {isFiltered(query) ? (
              <Link href="/leads" className="ml-auto text-[12.5px] font-medium text-brand hover:underline" scroll={false}>
                Clear all filters
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Bulk actions */}
      {selected.size > 0 ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-2xl bg-ink p-2.5 pl-4 text-white shadow-glass-lg lg:top-3" data-testid="bulk-bar">
          <span className="text-[13px] font-medium">{selected.size} selected</span>
          <select
            aria-label="Assign selected to"
            className="h-8 rounded-lg bg-white/10 px-2 text-[13px] text-white outline-none [&>option]:text-foreground"
            value=""
            disabled={pending}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              run(() => bulkUpdateLeads({ leadIds: [...selected], ownerId: v === "__none" ? null : v }));
            }}
          >
            <option value="">Assign to…</option>
            <option value={data.me.id}>Me</option>
            {isManager
              ? data.team
                  .filter((m) => m.isActive && m.id !== data.me.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))
              : null}
            <option value="__none">Unassigned</option>
          </select>
          <select
            aria-label="Move selected to stage"
            className="h-8 rounded-lg bg-white/10 px-2 text-[13px] text-white outline-none [&>option]:text-foreground"
            value=""
            disabled={pending}
            onChange={(e) => {
              const v = e.target.value as LeadStatus;
              if (v) run(() => bulkUpdateLeads({ leadIds: [...selected], status: v }));
            }}
          >
            <option value="">Move to stage…</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <ExportMenu search={currentSearch} total={data.total} selectedIds={[...selected]} tone="dark" />
          <Button size="sm" variant="ghost" className="ml-auto text-white/80 hover:bg-white/10 hover:text-white" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      ) : null}

      {/* Table */}
      <div className="glass overflow-hidden rounded-[20px]" data-testid="leads-table">
        {/* Phones: one card per lead. */}
        {data.rows.length > 0 ? (
          <div className="md:hidden">
            <label className="flex items-center gap-2.5 border-b border-border/80 px-4 py-2.5 text-[12px] font-semibold tracking-wide text-subtle-foreground uppercase">
              <input
                type="checkbox"
                checked={allOnPage}
                onChange={() => setSelected(allOnPage ? new Set() : new Set(data.rows.map((r) => r.id)))}
                className="size-4 accent-[#0f6bff]"
              />
              Select all
            </label>
            <ul className="divide-y divide-border/60">
              {data.rows.map((lead) => (
                <MobileRow
                  key={lead.id}
                  lead={lead}
                  now={now}
                  selected={selected.has(lead.id)}
                  onToggle={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      if (next.has(lead.id)) next.delete(lead.id);
                      else next.add(lead.id);
                      return next;
                    })
                  }
                />
              ))}
            </ul>
          </div>
        ) : null}
        {/* Tablets and laptops: the full table. */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-border/80 text-[11.5px] font-semibold tracking-wide text-subtle-foreground uppercase">
                <th className="w-10 py-2.5 pl-4">
                  <input
                    type="checkbox"
                    aria-label="Select all on this page"
                    checked={allOnPage}
                    onChange={() => setSelected(allOnPage ? new Set() : new Set(data.rows.map((r) => r.id)))}
                    className="accent-[#0f6bff]"
                  />
                </th>
                <th className="py-2.5 pr-3">Company</th>
                {COLUMNS.filter((c) => show(c.key)).map((c) => (
                  <th key={c.key} className="py-2.5 pr-3 whitespace-nowrap">
                    {c.key === "score" ? (
                      <button type="button" className="uppercase hover:text-foreground" onClick={() => go({ sort: "score" })}>
                        Score{query.sort === "score" ? " ↓" : ""}
                      </button>
                    ) : c.key === "followUp" ? (
                      <button type="button" className="uppercase hover:text-foreground" onClick={() => go({ sort: "follow_up" })}>
                        Follow-up{query.sort === "follow_up" ? " ↑" : ""}
                      </button>
                    ) : c.key === "created" ? (
                      <button type="button" className="uppercase hover:text-foreground" onClick={() => go({ sort: "newest" })}>
                        Found{query.sort === "newest" ? " ↓" : ""}
                      </button>
                    ) : c.key === "activity" ? (
                      <button type="button" className="uppercase hover:text-foreground" onClick={() => go({ sort: "activity" })}>
                        Last activity{query.sort === "activity" ? " ↓" : ""}
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.rows.map((lead) => (
                <Row
                  key={lead.id}
                  lead={lead}
                  now={now}
                  show={show}
                  selected={selected.has(lead.id)}
                  onToggle={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      if (next.has(lead.id)) next.delete(lead.id);
                      else next.add(lead.id);
                      return next;
                    })
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
        {data.rows.length === 0 ? (
          <p className="p-8 text-center text-[13.5px] text-muted-foreground">
            No leads match{isFiltered(query) ? " these filters" : " yet"}.{" "}
            {isFiltered(query) ? (
              <Link href="/leads" className="font-medium text-brand hover:underline">
                Clear filters
              </Link>
            ) : null}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t border-border/70 px-4 py-2.5 text-[12.5px] text-muted-foreground">
          <span>
            {data.total === 0
              ? "0 leads"
              : `${(query.page - 1) * LEADS_PAGE_SIZE + 1}–${Math.min(query.page * LEADS_PAGE_SIZE, data.total)} of ${data.total} leads`}
          </span>
          <div className="flex items-center gap-1">
            <Button size="icon-sm" variant="ghost" aria-label="Previous page" disabled={query.page <= 1} onClick={() => go({ page: query.page - 1 })}>
              <ChevronLeft />
            </Button>
            <span className="tabular-nums">
              {query.page} / {pages}
            </span>
            <Button size="icon-sm" variant="ghost" aria-label="Next page" disabled={query.page >= pages} onClick={() => go({ page: query.page + 1 })}>
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-7 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset transition",
        active ? "bg-brand text-white ring-brand" : "bg-white text-foreground/80 ring-border hover:bg-muted/60",
      )}
    >
      {children}
    </button>
  );
}

function SaveViewButton({ search, disabled }: { search: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pending, run] = useAction();
  if (!open) {
    return (
      <Button variant="secondary" disabled={disabled} onClick={() => setOpen(true)} title={disabled ? "Filter the table first" : "Save these filters as a view"}>
        <Bookmark /> Save view
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveView({ name, query: search }), {
          onSuccess: () => {
            setOpen(false);
            setName("");
          },
        });
      }}
    >
      <TextInput aria-label="View name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="View name" maxLength={60} className="h-9 w-40" />
      <Button type="submit" variant="primary" disabled={pending || !name.trim()}>
        Save
      </Button>
      <Button type="button" variant="ghost" size="icon" aria-label="Cancel" onClick={() => setOpen(false)}>
        <Trash2 />
      </Button>
    </form>
  );
}

function MobileRow({ lead, now, selected, onToggle }: { lead: LeadListItem; now: number; selected: boolean; onToggle: () => void }) {
  const router = useRouter();
  const title = lead.companyName ?? lead.personName ?? "Unknown company";
  const due = lead.nextFollowUpAt && !CLOSED_STATUSES.includes(lead.status) ? dueLabel(lead.nextFollowUpAt, new Date(now)) : null;
  const href = `/leads/${lead.id}`;
  return (
    <li
      className={cn("flex cursor-pointer gap-3 px-4 py-3 transition active:bg-white/80", selected && "bg-brand/[0.05]")}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,input,select,label")) return;
        router.push(href);
      }}
      data-testid="lead-row"
    >
      <label className="-m-2 flex h-fit p-2" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" aria-label={`Select ${title}`} checked={selected} onChange={onToggle} className="size-4 accent-[#0f6bff]" />
      </label>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link href={href} className="line-clamp-2 text-[14.5px] leading-snug font-semibold">
            {title}
          </Link>
          <span className={cn("inline-flex min-w-9 shrink-0 justify-center rounded-lg px-1.5 py-0.5 text-[12.5px] font-semibold tabular-nums", TIER_STYLE[lead.scoreTier])}>
            {lead.leadScore}
          </span>
        </div>
        {lead.personName ? (
          <p className="truncate text-[12.5px] text-muted-foreground">
            {lead.personName}
            {lead.personRole ? ` · ${lead.personRole}` : ""}
          </p>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <StatusPill status={lead.status} />
          {lead.outcome ? <OutcomeBadge outcome={lead.outcome} /> : null}
          {lead.icp ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <span className="size-1.5 rounded-full" style={{ backgroundColor: lead.icp.color }} aria-hidden />
              {lead.icp.name}
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
          {lead.outreachCount > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              {lead.lastOutreachPlatform ? <PlatformIcon platform={lead.lastOutreachPlatform} /> : null}
              {lead.outreachCount}× {lead.lastOutreachAt ? timeAgo(lead.lastOutreachAt, new Date(now)) : null}
            </span>
          ) : (
            <span>Not contacted · found {timeAgo(lead.createdAt, new Date(now))}</span>
          )}
          {due ? (
            <span className={cn("inline-flex items-center gap-1", due.overdue ? "font-semibold text-hot" : due.today ? "font-semibold text-[#9a5b00]" : "")}>
              <BellRing className="size-3" aria-hidden /> {due.text}
            </span>
          ) : null}
          {lead.owner ? (
            <span className="inline-flex items-center gap-1">
              <InitialsAvatar name={lead.owner.name} className="size-4 text-[8px] ring-1" />
              {lead.owner.name.split(" ")[0]}
            </span>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function Row({
  lead,
  now,
  show,
  selected,
  onToggle,
}: {
  lead: LeadListItem;
  now: number;
  show: (key: ColumnKey) => boolean;
  selected: boolean;
  onToggle: () => void;
}) {
  const router = useRouter();
  const title = lead.companyName ?? lead.personName ?? "Unknown company";
  const due = lead.nextFollowUpAt && !CLOSED_STATUSES.includes(lead.status) ? dueLabel(lead.nextFollowUpAt, new Date(now)) : null;
  const href = `/leads/${lead.id}`;
  return (
    <tr
      className={cn("cursor-pointer transition hover:bg-white/70", selected && "bg-brand/[0.05]")}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,input,select")) return;
        router.push(href);
      }}
      data-testid="lead-row"
    >
      <td className="py-2.5 pl-4">
        <input type="checkbox" aria-label={`Select ${title}`} checked={selected} onChange={onToggle} className="accent-[#0f6bff]" />
      </td>
      <td className="max-w-60 min-w-44 py-2.5 pr-3">
        <Link href={href} className="line-clamp-2 font-semibold hover:text-brand">
          {title}
        </Link>
        {lead.isSample ? <span className="text-[10.5px] tracking-wide text-subtle-foreground uppercase">sample</span> : null}
      </td>
      {show("person") ? (
        <td className="max-w-48 py-2.5 pr-3">
          {lead.personName ? (
            <>
              <p className="truncate">{lead.personName}</p>
              {lead.personRole ? <p className="truncate text-[12px] text-muted-foreground">{lead.personRole}</p> : null}
            </>
          ) : (
            <span className="text-subtle-foreground">—</span>
          )}
        </td>
      ) : null}
      {show("icp") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap">
          {lead.icp ? (
            <span className="inline-flex items-center gap-1.5 text-[12.5px]">
              <span className="size-1.5 rounded-full" style={{ backgroundColor: lead.icp.color }} aria-hidden />
              {lead.icp.name}
            </span>
          ) : (
            <span className="text-subtle-foreground">—</span>
          )}
        </td>
      ) : null}
      {show("score") ? (
        <td className="py-2.5 pr-3">
          <span className={cn("inline-flex min-w-9 justify-center rounded-lg px-1.5 py-0.5 text-[12.5px] font-semibold tabular-nums", TIER_STYLE[lead.scoreTier])}>
            {lead.leadScore}
          </span>
        </td>
      ) : null}
      {show("status") ? (
        <td className="py-2.5 pr-3">
          <div className="flex flex-col items-start gap-1">
            <StatusPill status={lead.status} />
            {lead.outcome ? <OutcomeBadge outcome={lead.outcome} /> : null}
          </div>
        </td>
      ) : null}
      {show("owner") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap">
          {lead.owner ? (
            <span className="inline-flex items-center gap-1.5">
              <InitialsAvatar name={lead.owner.name} className="size-5 text-[9px] ring-1" />
              <span className="max-w-24 truncate">{lead.owner.name.split(" ")[0]}</span>
            </span>
          ) : (
            <span className="text-subtle-foreground">—</span>
          )}
        </td>
      ) : null}
      {show("outreach") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap">
          {lead.outreachCount > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              {lead.lastOutreachPlatform ? <PlatformIcon platform={lead.lastOutreachPlatform} /> : null}
              {lead.outreachCount}× {lead.lastOutreachAt ? <span className="text-muted-foreground">{timeAgo(lead.lastOutreachAt, new Date(now))}</span> : null}
            </span>
          ) : (
            <span className="text-subtle-foreground">not yet</span>
          )}
        </td>
      ) : null}
      {show("followUp") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap">
          {due ? (
            <span className={cn("inline-flex items-center gap-1 text-[12.5px]", due.overdue ? "font-semibold text-hot" : due.today ? "font-semibold text-[#9a5b00]" : "text-muted-foreground")}>
              <BellRing className="size-3" aria-hidden /> {due.text}
            </span>
          ) : (
            <span className="text-subtle-foreground">—</span>
          )}
        </td>
      ) : null}
      {show("contacts") ? (
        <td className="py-2.5 pr-3">
          <span className="inline-flex items-center gap-1.5 text-subtle-foreground">
            <BrandIcon name="linkedin" className={cn("size-3.5", lead.channels.linkedin && lead.channels.linkedin.note !== "LinkedIn search" ? "text-[#0A66C2]" : "opacity-30")} />
            <Mail className={cn("size-3.5", lead.channels.email ? "text-brand" : "opacity-30")} aria-label={lead.channels.email ? "Has email" : "No email"} />
            <Phone className={cn("size-3.5", lead.channels.phone ? "text-success" : "opacity-30")} aria-label={lead.channels.phone ? "Has phone" : "No phone"} />
            <BrandIcon name="whatsapp" className={cn("size-3.5", lead.channels.whatsapp ? "text-[#25D366]" : "opacity-30")} />
          </span>
        </td>
      ) : null}
      {show("source") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <SourceIcon kind={lead.sourceKind} /> {sourceLabel(lead.sourceKind)}
          </span>
        </td>
      ) : null}
      {show("country") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap">
          {lead.country ? (
            <span>
              {countryFlag(lead.country)} {lead.country}
            </span>
          ) : (
            <span className="text-subtle-foreground">—</span>
          )}
        </td>
      ) : null}
      {show("created") ? <td className="py-2.5 pr-3 whitespace-nowrap text-muted-foreground">{timeAgo(lead.createdAt, new Date(now))}</td> : null}
      {show("activity") ? (
        <td className="py-2.5 pr-3 whitespace-nowrap text-muted-foreground">{lead.lastActivityAt ? timeAgo(lead.lastActivityAt, new Date(now)) : "—"}</td>
      ) : null}
    </tr>
  );
}
