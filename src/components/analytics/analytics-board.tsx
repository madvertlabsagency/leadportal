"use client";

import { ArrowDownRight, ArrowUpRight, FlaskConical, Info } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/outreach/controls";
import { ANALYTICS_RANGES, formatHours, formatPercent, type Kpi } from "@/lib/analytics/compute";
import type { AnalyticsPageData } from "@/lib/analytics/load";
import { cn } from "@/lib/utils";
import { ChannelChart, ChartCard, FirstTouchChart, FunnelChart, LeadsPerDayChart, SCORE_LEGEND, ScoreChart, shortDay } from "./charts";

function formatKpi(kpi: Pick<Kpi, "format">, value: number | null): string {
  if (value === null) return "—";
  if (kpi.format === "percent") return formatPercent(value);
  if (kpi.format === "hours") return formatHours(value);
  return value >= 10_000 ? `${(value / 1000).toFixed(1)}K` : value.toLocaleString("en-US");
}

function KpiTile({ kpi, days }: { kpi: Kpi; days: number }) {
  let delta: { text: string; good: boolean; up: boolean } | null = null;
  if (kpi.value !== null && kpi.previous !== null && kpi.previous !== kpi.value) {
    const up = kpi.value > kpi.previous;
    const text =
      kpi.format === "percent"
        ? `${up ? "+" : "−"}${Math.abs(Math.round((kpi.value - kpi.previous) * 100))} pts`
        : kpi.format === "hours"
          ? `${up ? "slower" : "faster"} than ${formatHours(kpi.previous)}`
          : kpi.previous > 0
            ? `${up ? "+" : "−"}${Math.abs(Math.round(((kpi.value - kpi.previous) / kpi.previous) * 100))}%`
            : `+${kpi.value}`;
    delta = { text, good: up === kpi.upIsGood, up };
  }
  return (
    <div className="glass rounded-[18px] p-3.5" title={kpi.hint} data-testid={`kpi-${kpi.key}`}>
      <p className="text-[12.5px] text-muted-foreground">{kpi.label}</p>
      <p className="mt-0.5 text-[24px] leading-tight font-semibold tracking-tight">{formatKpi(kpi, kpi.value)}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[11.5px] text-muted-foreground">
        {delta ? (
          <>
            <span className={cn("inline-flex items-center font-semibold whitespace-nowrap", delta.good ? "text-success" : "text-hot")}>
              {delta.up ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
              {delta.text}
            </span>
            <span className="whitespace-nowrap">
              <span className="sm:hidden">vs prev. {days} d</span>
              <span className="hidden sm:inline">vs previous {days} days</span>
            </span>
          </>
        ) : (
          <span>{kpi.previous === null ? "No earlier data" : `Same as previous ${days} days`}</span>
        )}
      </p>
    </div>
  );
}

export function AnalyticsBoard({ page, icpId }: { page: AnalyticsPageData; icpId: string | null }) {
  const router = useRouter();
  const { data } = page;
  const [split, setSplit] = useState<"source" | "icp">("source");
  const series = split === "source" ? data.perDay.bySource : data.perDay.byIcp;
  const href = (patch: { days?: number; icp?: string | null }) => {
    const params = new URLSearchParams();
    const days = patch.days ?? data.days;
    const icp = patch.icp === undefined ? icpId : patch.icp;
    if (days !== 30) params.set("days", String(days));
    if (icp) params.set("icp", icp);
    const qs = params.toString();
    return `/analytics${qs ? `?${qs}` : ""}`;
  };
  const found = data.kpis.find((k) => k.key === "found")?.value ?? 0;
  const periodLabel = `${shortDay(data.perDay.days[0] ?? "")} – ${shortDay(data.perDay.days[data.perDay.days.length - 1] ?? "")}`;

  return (
    <div className="space-y-4" data-testid="analytics">
      {/* Filters: one row above the charts */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full bg-white p-1 ring-1 ring-border" role="group" aria-label="Period">
          {ANALYTICS_RANGES.map((d) => (
            <Link
              key={d}
              href={href({ days: d })}
              scroll={false}
              aria-current={d === data.days ? "true" : undefined}
              className={cn(
                "rounded-full px-3 py-1 text-[13px] font-medium transition",
                d === data.days ? "bg-ink text-white" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {d} days
            </Link>
          ))}
        </div>
        <Select aria-label="ICP" className="w-52" value={icpId ?? ""} onChange={(e) => router.replace(href({ icp: e.target.value || null }), { scroll: false })}>
          <option value="">All ICPs</option>
          {page.icps.map((icp) => (
            <option key={icp.id} value={icp.id}>
              {icp.name}
            </option>
          ))}
        </Select>
        <span className="text-[12.5px] text-muted-foreground">
          {periodLabel} · times in {data.timezone.replace("_", " ")}
        </span>
      </div>

      {page.mode === "demo" ? (
        <p className="flex items-center gap-2 rounded-xl bg-brand/[0.06] px-3 py-2 text-[12.5px] text-foreground/80 ring-1 ring-brand/15">
          <FlaskConical className="size-3.5 text-brand" aria-hidden /> Sample data: demo mode shows 90 days of made-up history so you can see how the charts work.
        </p>
      ) : page.includesSamples && found > 0 ? (
        <p className="flex items-center gap-2 rounded-xl bg-warm-soft px-3 py-2 text-[12.5px] text-[#7a4a00] ring-1 ring-warm/30">
          <Info className="size-3.5" aria-hidden /> Only sample (fake) leads so far, so they&apos;re included. Real leads replace them as they arrive.
        </p>
      ) : null}
      {data.truncated ? (
        <p className="rounded-xl bg-warm-soft px-3 py-2 text-[12.5px] text-[#7a4a00] ring-1 ring-warm/30">
          Very busy period: the numbers cover the newest 25,000 rows. Pick a shorter period for exact figures.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {data.kpis.map((kpi) => (
          <KpiTile key={kpi.key} kpi={kpi} days={data.days} />
        ))}
      </div>

      <ChartCard
        title="Leads found per day"
        subtitle={`${found.toLocaleString("en-US")} leads in the last ${data.days} days`}
        legend={series.map((s) => ({ label: s.label, color: s.color }))}
        testId="chart-per-day"
        actions={
          <div className="inline-flex rounded-full bg-white p-0.5 ring-1 ring-border" role="group" aria-label="Split by">
            {(["source", "icp"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={split === k}
                onClick={() => setSplit(k)}
                className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-medium", split === k ? "bg-brand/10 text-brand" : "text-muted-foreground")}
              >
                By {k === "source" ? "source" : "ICP"}
              </button>
            ))}
          </div>
        }
        table={{
          columns: ["Day", ...series.map((s) => s.label), "Total"],
          rows: data.perDay.days.map((day, i) => [shortDay(day), ...series.map((s) => s.values[i]), series.reduce((n, s) => n + s.values[i], 0)]),
        }}
      >
        {found === 0 ? <Empty text="No leads found in this period yet." /> : <LeadsPerDayChart days={data.perDay.days} series={series} />}
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Funnel"
          subtitle="How far the leads found in this period got"
          testId="chart-funnel"
          table={{
            columns: ["Stage", "Leads", "% of found", "% of step before"],
            rows: data.funnel.map((s) => [s.label, s.count, formatPercent(s.pctOfFound), s.pctOfPrevious === null ? "—" : formatPercent(s.pctOfPrevious)]),
          }}
        >
          <FunnelChart steps={data.funnel} />
        </ChartCard>

        <ChartCard
          title="Reply rate by channel"
          subtitle="Leads messaged in this period (number after the name) and the share that answered on that channel"
          testId="chart-channels"
          table={{
            columns: ["Channel", "Leads messaged", "Replied", "Reply rate"],
            rows: data.channels.map((c) => [c.label, c.contacted, c.replied, formatPercent(c.rate)]),
          }}
        >
          {data.channels.length === 0 ? <Empty text="No outreach logged in this period yet." /> : <ChannelChart channels={data.channels} />}
        </ChartCard>

        <ChartCard
          title="Lead score distribution"
          subtitle="How strong the leads found in this period are"
          legend={SCORE_LEGEND}
          testId="chart-scores"
          table={{ columns: ["Score", "Tier", "Leads"], rows: data.scoreBins.map((b) => [`${b.from}–${b.to}`, b.tier, b.count]) }}
        >
          {found === 0 ? <Empty text="No leads found in this period yet." /> : <ScoreChart bins={data.scoreBins} />}
        </ChartCard>

        <ChartCard
          title="Time to first touch"
          subtitle={
            data.firstTouch.medianHours === null
              ? "From finding a lead to the first message"
              : `Median ${formatHours(data.firstTouch.medianHours)} across ${data.firstTouch.touched} contacted leads. Faster is better: intent goes cold.`
          }
          testId="chart-first-touch"
          table={{ columns: ["Time", "Leads"], rows: data.firstTouch.buckets.map((b) => [b.label, b.count]) }}
        >
          {data.firstTouch.touched === 0 ? <Empty text="No leads contacted in this period yet." /> : <FirstTouchChart buckets={data.firstTouch.buckets} />}
        </ChartCard>
      </div>

      <section className="glass rounded-[20px] p-4 sm:p-5" aria-label="Team" data-testid="table-reps">
        <h2 className="text-[15px] font-semibold tracking-tight">Team</h2>
        <p className="mb-3 text-[12.5px] text-muted-foreground">Messages sent in this period, and how those leads answered</p>
        <StatTable
          columns={["Rep", "Owns", "Messages", "Leads messaged", "Replied", "Reply rate", "Meetings", "Won", "First touch"]}
          rows={data.reps.map((r) => [
            <span key="n" className="font-medium">
              {r.name}
              <span className="ml-1.5 text-[11px] text-subtle-foreground capitalize">{r.role}</span>
            </span>,
            r.leadsOwned,
            r.messages,
            r.contacted,
            r.replied,
            formatPercent(r.rate),
            r.meetings,
            r.won,
            formatHours(r.medianFirstTouchHours),
          ])}
          empty="No team activity in this period."
        />
      </section>

      <section className="glass rounded-[20px] p-4 sm:p-5" aria-label="Sources" data-testid="table-sources">
        <h2 className="text-[15px] font-semibold tracking-tight">Best-performing sources</h2>
        <p className="mb-3 text-[12.5px] text-muted-foreground">Leads found in this period by where they came from, best replies first</p>
        <StatTable
          columns={["Source", "Leads", "Avg score", "Hot", "Contacted", "Replied", "Won"]}
          rows={data.sources.map((s) => [
            <span key="n" className="font-medium">
              {s.label}
            </span>,
            s.leads,
            s.avgScore ?? "—",
            formatPercent(s.hotShare),
            s.contacted,
            s.replied,
            s.won,
          ])}
          empty="No leads found in this period yet."
        />
      </section>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="flex h-40 items-center justify-center rounded-xl bg-white/50 text-[13px] text-muted-foreground ring-1 ring-border/60 ring-dashed">{text}</p>;
}

function StatTable({ columns, rows, empty }: { columns: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="text-[13px] text-muted-foreground">{empty}</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[560px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-border/80 text-[11px] font-semibold tracking-wide text-subtle-foreground uppercase">
            {columns.map((c, i) => (
              <th key={c} className={cn("py-2 pr-3 whitespace-nowrap", i > 0 && "text-right")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={cn("py-2 pr-3 whitespace-nowrap", i > 0 && "text-right tabular-nums")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
