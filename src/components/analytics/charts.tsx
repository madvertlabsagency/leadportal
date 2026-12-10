"use client";

import { Table2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import type { ChannelRow, DaySeries, FunnelStep, ScoreBin } from "@/lib/analytics/compute";
import { formatPercent } from "@/lib/analytics/compute";

/* Chart tokens: text inks, hairline grid, one accent for single-series charts. */
const INK = "#0b0f19";
const INK_2 = "#5b6578";
const GRID = "#e9eef5";
const ACCENT = "#257de0";
const TIER_COLORS = { cold: "#94a3b8", warm: "#f59e0b", hot: "#f0442c" } as const;
const AXIS_TICK = { fontSize: 11, fill: INK_2 };

type TableSpec = { columns: string[]; rows: (string | number)[][] };

/** A chart panel with a title, an optional legend and a "Table" toggle (the accessible view of the same numbers). */
export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  actions,
  children,
  className,
  testId,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: { label: string; color: string }[];
  table: TableSpec;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={cn("glass min-w-0 rounded-[20px] p-4 sm:p-5", className)} aria-label={title} data-testid={testId}>
      <header className="mb-3 flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-[min(100%,13rem)] flex-1">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {subtitle ? <p className="text-[12.5px] text-muted-foreground">{subtitle}</p> : null}
        </div>
        {actions}
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset transition",
            showTable ? "bg-ink text-white ring-ink" : "bg-white text-muted-foreground ring-border hover:text-foreground",
          )}
        >
          <Table2 className="size-3.5" aria-hidden /> Table
        </button>
      </header>
      {legend && legend.length > 1 && !showTable ? (
        <ul className="mb-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[12px] text-muted-foreground" aria-label="Legend">
          {legend.map((item) => (
            <li key={item.label} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: item.color }} aria-hidden />
              {item.label}
            </li>
          ))}
        </ul>
      ) : null}
      {showTable ? <DataTable spec={table} /> : children}
    </section>
  );
}

function DataTable({ spec }: { spec: TableSpec }) {
  return (
    <div className="max-h-80 overflow-auto rounded-xl ring-1 ring-border">
      <table className="w-full text-left text-[12.5px]">
        <thead className="sticky top-0 bg-white">
          <tr className="border-b border-border text-[11px] font-semibold tracking-wide text-subtle-foreground uppercase">
            {spec.columns.map((c, i) => (
              <th key={c} className={cn("px-3 py-2 whitespace-nowrap", i > 0 && "text-right")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 bg-white/60">
          {spec.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={cn("px-3 py-1.5 whitespace-nowrap", i > 0 && "text-right tabular-nums")}>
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

type TipRow = { label: string; value: string; color?: string };
function TooltipBox({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="min-w-36 rounded-xl bg-white/95 px-3 py-2 text-[12px] shadow-glass-lg ring-1 ring-border backdrop-blur">
      <p className="mb-1 font-semibold text-foreground">{title}</p>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2 text-muted-foreground">
            {r.color ? <span className="size-2 rounded-[2px]" style={{ backgroundColor: r.color }} aria-hidden /> : null}
            <span className="flex-1">{r.label}</span>
            <span className="font-medium text-foreground tabular-nums">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Recharts passes these to custom tooltips.
type TipProps = { active?: boolean; payload?: readonly { payload?: Record<string, unknown> }[] };

export function shortDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** Leads found per day, stacked by source or ICP. */
export function LeadsPerDayChart({ days, series }: { days: string[]; series: DaySeries[] }) {
  const rows = days.map((day, i) => {
    const row: Record<string, string | number> = { day };
    let total = 0;
    for (const s of series) {
      row[s.key] = s.values[i];
      total += s.values[i];
    }
    row.total = total;
    return row;
  });
  // Round only the top of each stack: the last series that has a value that day.
  const topKey = (row: Record<string, string | number>) => [...series].reverse().find((s) => Number(row[s.key]) > 0)?.key;
  return (
    <div className="h-64 w-full" role="img" aria-label={`Leads found per day, ${days.length} days`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -18 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="day" tickFormatter={shortDay} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={18} />
          <YAxis allowDecimals={false} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ fill: "rgba(37,125,224,0.06)" }}
            content={({ active, payload }: TipProps) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload ?? {};
              const parts = series.filter((s) => Number(row[s.key]) > 0);
              return (
                <TooltipBox
                  title={`${shortDay(String(row.day))} · ${row.total} lead${row.total === 1 ? "" : "s"}`}
                  rows={parts.map((s) => ({ label: s.label, value: String(row[s.key]), color: s.color }))}
                />
              );
            }}
          />
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} stackId="day" fill={s.color} stroke="#ffffff" strokeWidth={1} maxBarSize={24} isAnimationActive={false}>
              {rows.map((row, i) => (
                <Cell key={i} radius={(topKey(row) === s.key ? [4, 4, 0, 0] : 0) as unknown as number} />
              ))}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** How many leads fall in each 5-point score band, coloured by tier. */
export function ScoreChart({ bins }: { bins: ScoreBin[] }) {
  const rows = bins.map((b) => ({ ...b, label: `${b.from}–${b.to}` }));
  return (
    <div className="h-56 w-full" role="img" aria-label="Lead score distribution">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -18 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="from"
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            ticks={[0, 25, 50, 75, 95]}
            tickFormatter={(v: number) => (v === 95 ? "100" : String(v))}
          />
          <YAxis allowDecimals={false} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ fill: "rgba(37,125,224,0.06)" }}
            content={({ active, payload }: TipProps) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload as unknown as ScoreBin & { label: string };
              return <TooltipBox title={`Score ${row.label}`} rows={[{ label: `${row.tier[0].toUpperCase()}${row.tier.slice(1)}`, value: `${row.count} leads`, color: TIER_COLORS[row.tier] }]} />;
            }}
          />
          <Bar dataKey="count" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {rows.map((row) => (
              <Cell key={row.from} fill={TIER_COLORS[row.tier]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
export const SCORE_LEGEND = [
  { label: "Cold (below 50)", color: TIER_COLORS.cold },
  { label: "Warm (50–74)", color: TIER_COLORS.warm },
  { label: "Hot (75+)", color: TIER_COLORS.hot },
];

/** Horizontal bars with the value at the tip. Used for the funnel, reply rates and first-touch times. */
function HorizontalBars({
  rows,
  valueKey,
  format,
  tooltip,
  label,
  height,
}: {
  rows: Record<string, unknown>[];
  valueKey: string;
  format: (v: number) => string;
  tooltip: (row: Record<string, unknown>) => { title: string; rows: TipRow[] };
  label: string;
  height: number;
}) {
  return (
    <div className="w-full" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 44, bottom: 0, left: 0 }} barCategoryGap="28%">
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="name" tick={{ ...AXIS_TICK, fill: INK }} tickLine={false} axisLine={false} width={118} />
          <Tooltip
            cursor={{ fill: "rgba(37,125,224,0.06)" }}
            content={({ active, payload }: TipProps) => {
              if (!active || !payload?.length) return null;
              const t = tooltip(payload[0].payload ?? {});
              return <TooltipBox title={t.title} rows={t.rows} />;
            }}
          />
          <Bar dataKey={valueKey} fill={ACCENT} maxBarSize={22} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey={valueKey} position="right" formatter={(v: unknown) => format(Number(v))} style={{ fontSize: 12, fill: INK, fontWeight: 600 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  return (
    <HorizontalBars
      rows={steps.map((s) => ({ ...s, name: s.label }))}
      valueKey="count"
      format={(v) => v.toLocaleString("en-US")}
      label="Funnel: how far the leads found in this period got"
      height={steps.length * 40}
      tooltip={(row) => {
        const s = row as unknown as FunnelStep;
        return {
          title: s.label,
          rows: [
            { label: "Leads", value: s.count.toLocaleString("en-US") },
            { label: "Of all found", value: formatPercent(s.pctOfFound) },
            ...(s.pctOfPrevious !== null ? [{ label: "From the step before", value: formatPercent(s.pctOfPrevious) }] : []),
          ],
        };
      }}
    />
  );
}

export function ChannelChart({ channels }: { channels: ChannelRow[] }) {
  return (
    <HorizontalBars
      rows={channels.map((c) => ({ ...c, name: `${c.label} · ${c.contacted}`, pct: Math.round((c.rate ?? 0) * 100) }))}
      valueKey="pct"
      format={(v) => `${v}%`}
      label="Reply rate by channel"
      height={Math.max(1, channels.length) * 40}
      tooltip={(row) => {
        const c = row as unknown as ChannelRow;
        return {
          title: c.label,
          rows: [
            { label: "Leads messaged", value: String(c.contacted) },
            { label: "Replied here", value: String(c.replied) },
            { label: "Reply rate", value: formatPercent(c.rate) },
          ],
        };
      }}
    />
  );
}

export function FirstTouchChart({ buckets }: { buckets: { label: string; count: number }[] }) {
  return (
    <HorizontalBars
      rows={buckets.map((b) => ({ ...b, name: b.label }))}
      valueKey="count"
      format={(v) => String(v)}
      label="Time from finding a lead to the first message"
      height={buckets.length * 34}
      tooltip={(row) => ({ title: String(row.label), rows: [{ label: "Leads", value: String(row.count) }] })}
    />
  );
}
