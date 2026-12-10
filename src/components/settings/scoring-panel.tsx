"use client";

import { Gauge, RotateCcw } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { saveScoring } from "@/app/(portal)/settings/workspace-actions";
import { inputClass } from "@/components/forms/fields";
import { Panel } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { DEFAULT_SCORING, type ScoringConfig } from "@/lib/leads/scoring";
import type { ScoringTabData } from "@/lib/settings/workspace-load";
import { previewScores, scoringInputSchema, type ScoringInput } from "@/lib/workspace/rules";
import { cn } from "@/lib/utils";

const pct = (n: number) => Math.round(n * 100);

function NumberRow({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  suffix,
  disabled,
}: {
  label: string;
  hint?: ReactNode;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  suffix?: string;
  disabled: boolean;
}) {
  const id = `score-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <label htmlFor={id} className="min-w-0 text-[13.5px]">
        {label}
        {hint ? <span className="block text-[12px] text-muted-foreground">{hint}</span> : null}
      </label>
      <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
          disabled={disabled}
          className={cn(inputClass, "h-9 w-20 text-right tabular-nums")}
        />
        {suffix}
      </span>
    </div>
  );
}

function TierPill({ tier }: { tier: "hot" | "warm" | "cold" }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-semibold capitalize ring-1 ring-inset",
        tier === "hot" && "bg-hot/10 text-hot ring-hot/20",
        tier === "warm" && "bg-warm/10 text-[#92400e] ring-warm/25",
        tier === "cold" && "bg-muted text-muted-foreground ring-border",
      )}
    >
      {tier}
    </span>
  );
}

type Form = {
  hot: number;
  warm: number;
  halfLife: number;
  minFreshness: number;
  none: number;
  perChannel: number;
  max: number;
  exact: number;
  unknown: number;
  wrong: number;
  minIntent: number;
};

function toForm(s: ScoringConfig, minIntent: number): Form {
  return {
    hot: s.tiers.hot,
    warm: s.tiers.warm,
    halfLife: s.freshness_half_life_hours,
    minFreshness: pct(s.min_freshness),
    none: pct(s.contactability.none),
    perChannel: pct(s.contactability.per_channel),
    max: pct(s.contactability.max),
    exact: pct(s.icp_fit.exact_geo),
    unknown: pct(s.icp_fit.unknown_geo),
    wrong: pct(s.icp_fit.wrong_geo),
    minIntent,
  };
}

function toInput(f: Form): ScoringInput {
  return {
    tiers: { hot: f.hot, warm: f.warm },
    freshness_half_life_hours: f.halfLife,
    min_freshness: f.minFreshness / 100,
    contactability: { none: f.none / 100, per_channel: f.perChannel / 100, max: f.max / 100 },
    icp_fit: { exact_geo: f.exact / 100, unknown_geo: f.unknown / 100, wrong_geo: f.wrong / 100 },
    min_intent_score: f.minIntent,
  };
}

export function ScoringPanel({ data }: { data: ScoringTabData }) {
  const [form, setForm] = useState(() => toForm(data.scoring, data.minIntentScore));
  const [pending, run] = useAction();
  const set = (key: keyof Form) => (v: number) => setForm((f) => ({ ...f, [key]: v }));
  const disabled = !data.canEdit;
  const parsed = useMemo(() => scoringInputSchema.safeParse(toInput(form)), [form]);
  const preview = parsed.success ? previewScores(parsed.data) : null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" data-testid="scoring-settings">
      <Panel
        title="Lead score"
        icon={<Gauge />}
        description="Score = intent × freshness × ICP fit × contactability, shown as 0–100."
        actions={
          data.canEdit ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setForm(toForm(DEFAULT_SCORING, 55))} title="Back to the recommended values">
                <RotateCcw /> Defaults
              </Button>
              <Button size="sm" variant="primary" disabled={pending || !parsed.success} onClick={() => run(() => saveScoring(toInput(form)))} data-testid="save-scoring">
                Save
              </Button>
            </>
          ) : null
        }
      >
        <div className="space-y-4">
          {!data.canEdit ? <p className="text-[12.5px] text-muted-foreground">Only admins can change scoring.</p> : null}
          <section className="rounded-2xl bg-white/70 px-4 py-2 ring-1 ring-border/80">
            <h3 className="pt-2 text-[13px] font-semibold">Tiers</h3>
            <NumberRow label="Hot from" value={form.hot} onChange={set("hot")} min={1} max={100} suffix="/ 100" disabled={disabled} />
            <NumberRow label="Warm from" value={form.warm} onChange={set("warm")} min={0} max={99} suffix="/ 100" disabled={disabled} hint="Below this a lead is Cold." />
            <NumberRow
              label="Show a post as a lead from"
              hint="The AI's intent score (0–100) a post needs before it becomes a lead."
              value={form.minIntent}
              onChange={set("minIntent")}
              min={0}
              max={100}
              suffix="intent"
              disabled={disabled}
            />
          </section>
          <section className="rounded-2xl bg-white/70 px-4 py-2 ring-1 ring-border/80">
            <h3 className="pt-2 text-[13px] font-semibold">Freshness</h3>
            <NumberRow label="Loses half its freshness every" value={form.halfLife} onChange={set("halfLife")} min={6} max={1440} suffix="hours" disabled={disabled} hint="72 hours = a 3-day-old post counts half." />
            <NumberRow label="Never below" value={form.minFreshness} onChange={set("minFreshness")} min={0} max={100} suffix="%" disabled={disabled} />
          </section>
          <section className="rounded-2xl bg-white/70 px-4 py-2 ring-1 ring-border/80">
            <h3 className="pt-2 text-[13px] font-semibold">ICP fit (location)</h3>
            <NumberRow label="In one of the ICP's countries" value={form.exact} onChange={set("exact")} min={0} max={100} suffix="%" disabled={disabled} />
            <NumberRow label="Country unknown" value={form.unknown} onChange={set("unknown")} min={0} max={100} suffix="%" disabled={disabled} />
            <NumberRow label="Another country" value={form.wrong} onChange={set("wrong")} min={0} max={100} suffix="%" disabled={disabled} />
          </section>
          <section className="rounded-2xl bg-white/70 px-4 py-2 ring-1 ring-border/80">
            <h3 className="pt-2 text-[13px] font-semibold">Contactability</h3>
            <NumberRow label="No way to reach them" value={form.none} onChange={set("none")} min={0} max={100} suffix="%" disabled={disabled} />
            <NumberRow label="Added per channel found" value={form.perChannel} onChange={set("perChannel")} min={0} max={100} suffix="%" disabled={disabled} hint="Email, phone, WhatsApp, LinkedIn profile, website." />
            <NumberRow label="Maximum" value={form.max} onChange={set("max")} min={0} max={100} suffix="%" disabled={disabled} />
          </section>
        </div>
      </Panel>

      <Panel title="Preview" description="How these settings score three example leads." className="self-start">
        {preview ? (
          <ul className="space-y-3" data-testid="score-preview">
            {preview.map((p) => (
              <li key={p.label} className="rounded-2xl bg-white/70 p-3 ring-1 ring-border/80">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[13px]">{p.label}</p>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-[20px] font-semibold tabular-nums">{p.score}</span>
                    <TierPill tier={p.tier} />
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] text-muted-foreground tabular-nums">
                  intent {p.intent} × fresh {p.freshness.toFixed(2)} × fit {p.icp_fit.toFixed(2)} × reach {p.contactability.toFixed(2)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-hot" role="alert">
            {parsed.success ? null : parsed.error.issues[0]?.message}
          </p>
        )}
        <p className="mt-3 text-[12px] text-subtle-foreground">Saved changes apply to new leads, and to leads re-scored after contact research. Existing scores don&apos;t change on their own.</p>
      </Panel>
    </div>
  );
}
