"use client";

import { CheckCircle2, CircleAlert, CircleDashed, KeyRound, Sparkles } from "lucide-react";
import { useState } from "react";
import { saveAiSettings } from "@/app/(portal)/settings/workspace-actions";
import { inputClass } from "@/components/forms/fields";
import { Panel, Select } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { AiTabData } from "@/lib/settings/workspace-load";
import type { KeyStatus } from "@/lib/workspace/keys";
import { aiSettingsInputSchema } from "@/lib/workspace/rules";
import { cn } from "@/lib/utils";

const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString("en-US")}`;

function Meter({ spent, budget, projected }: { spent: number; budget: number; projected: number }) {
  const share = budget > 0 ? Math.min(1, spent / budget) : spent > 0 ? 1 : 0;
  const projectedShare = budget > 0 ? Math.min(1, projected / budget) : 0;
  const tone = share >= 0.9 ? "bg-hot" : share >= 0.7 ? "bg-warm" : "bg-gradient-brand";
  return (
    <div>
      <div className="relative h-3 overflow-hidden rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={spent} aria-label="AI spend this month">
        <div className="absolute inset-y-0 left-0 rounded-full bg-brand/15" style={{ width: `${projectedShare * 100}%` }} />
        <div className={cn("absolute inset-y-0 left-0 rounded-full", tone)} style={{ width: `${share * 100}%` }} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", tone)} aria-hidden /> Spent
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-brand/25" aria-hidden /> Projected by month end: {usd(projected)}
        </span>
      </div>
    </div>
  );
}

function KeyRow({ k }: { k: KeyStatus }) {
  return (
    <li className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-3" data-testid={`key-${k.key}`} data-state={k.state}>
      <span className="mt-0.5 shrink-0">
        {k.state === "set" ? (
          <CheckCircle2 className="size-4 text-success" aria-label="Set" />
        ) : k.state === "problem" ? (
          <CircleAlert className="size-4 text-hot" aria-label="Problem" />
        ) : (
          <CircleDashed className="size-4 text-subtle-foreground" aria-label="Not set" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-[13.5px] font-medium">
          {k.label}
          <span className={cn("text-[12px] font-normal", k.state === "set" ? "text-success" : k.state === "problem" ? "text-hot" : "text-muted-foreground")}>
            {k.state === "set" ? "Set" : k.state === "problem" ? "Needs fixing" : k.required ? "Required: not set" : "Not set (optional)"}
          </span>
        </p>
        <p className="text-[12.5px] text-muted-foreground">{k.purpose}</p>
        {k.problem ? <p className="text-[12.5px] text-hot">{k.problem}</p> : null}
        <p className="mt-0.5 flex flex-wrap gap-1 text-[11.5px] text-subtle-foreground">
          {k.envVars.map((v) => (
            <code key={v} className="rounded bg-muted px-1 py-0.5">
              {v}
            </code>
          ))}
          <span>
            · {k.cost} · README {k.docs}
          </span>
        </p>
      </div>
    </li>
  );
}

export function AiKeysPanel({ data }: { data: AiTabData }) {
  const [form, setForm] = useState({
    monthly_budget_usd: data.ai.monthly_budget_usd,
    rules_only_mode: data.ai.rules_only_mode,
    classify_model: data.ai.classify_model,
    draft_model: data.ai.draft_model,
  });
  const [pending, run] = useAction();
  const disabled = !data.canEdit;
  const parsed = aiSettingsInputSchema.safeParse(form);
  const spend = data.spend;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-testid="ai-settings">
      <div className="min-w-0 space-y-5">
        <Panel title="AI budget" icon={<Sparkles />} description={spend ? `${spend.monthLabel}. Estimated from token counts at Anthropic's list prices.` : "Managers and admins can see AI spend."}>
          {spend ? (
            <div className="space-y-4" data-testid="ai-meter">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[30px] font-semibold tracking-tight tabular-nums">{usd(spend.spentUsd)}</span>
                <span className="text-[14px] text-muted-foreground">of {usd(spend.budgetUsd)} this month</span>
              </p>
              <Meter spent={spend.spentUsd} budget={spend.budgetUsd} projected={spend.projectedUsd} />
              <p className={cn("text-[13px] font-medium", data.status.mode === "rules" ? "text-[#92400e]" : "text-success")}>{data.status.label}</p>
              {spend.byPurpose.length ? (
                <table className="w-full text-[12.5px]">
                  <caption className="sr-only">AI spend by use this month</caption>
                  <thead className="text-left text-subtle-foreground">
                    <tr>
                      <th className="py-1 font-medium">Used for</th>
                      <th className="py-1 text-right font-medium">Calls</th>
                      <th className="py-1 text-right font-medium">Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spend.byPurpose.map((p) => (
                      <tr key={p.purpose} className="border-t border-border/70">
                        <td className="py-1.5">{p.label}</td>
                        <td className="py-1.5 text-right tabular-nums">{p.calls.toLocaleString("en-US")}</td>
                        <td className="py-1.5 text-right tabular-nums">{usd(p.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-[13px] text-muted-foreground">No AI use yet this month.</p>
              )}
              {spend.byModel.length ? (
                <p className="text-[11.5px] text-subtle-foreground">
                  {spend.byModel.map((m) => `${m.model}: ${usd(m.costUsd)}`).join(" · ")}
                </p>
              ) : null}
            </div>
          ) : null}
        </Panel>

        <Panel
          title="AI controls"
          description={data.canEdit ? "When the budget is used up, the portal switches to free keyword rules until next month." : "Only admins can change these."}
          actions={
            data.canEdit ? (
              <Button size="sm" variant="primary" disabled={pending || !parsed.success} onClick={() => run(() => saveAiSettings(form))} data-testid="save-ai">
                Save
              </Button>
            ) : null
          }
        >
          <div className="space-y-4">
            <label className="flex flex-wrap items-center justify-between gap-3 text-[13.5px]">
              <span>
                Monthly budget
                <span className="block text-[12px] text-muted-foreground">The cap for all AI use together.</span>
              </span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                $
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={Number.isFinite(form.monthly_budget_usd) ? form.monthly_budget_usd : ""}
                  onChange={(e) => setForm((f) => ({ ...f, monthly_budget_usd: Number(e.target.value) }))}
                  disabled={disabled}
                  className={cn(inputClass, "h-9 w-24 text-right tabular-nums")}
                  aria-label="Monthly AI budget in dollars"
                />
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              <span>
                Rules-only mode
                <span className="block text-[12px] text-muted-foreground">No AI at all: keyword rules for posts, templates for drafts. $0.</span>
              </span>
              <Switch checked={form.rules_only_mode} onCheckedChange={(v) => setForm((f) => ({ ...f, rules_only_mode: v }))} disabled={disabled} aria-label="Rules-only mode" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[12.5px] font-medium">
                Model for checking posts
                <Select value={form.classify_model} onChange={(e) => setForm((f) => ({ ...f, classify_model: e.target.value }))} disabled={disabled} aria-label="Model for checking posts">
                  {data.modelChoices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
                <span className="block font-normal text-subtle-foreground">High volume: the fast, low-cost model is best.</span>
              </label>
              <label className="space-y-1 text-[12.5px] font-medium">
                Model for drafts
                <Select value={form.draft_model} onChange={(e) => setForm((f) => ({ ...f, draft_model: e.target.value }))} disabled={disabled} aria-label="Model for drafts">
                  {data.modelChoices.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
                <span className="block font-normal text-subtle-foreground">Writing quality matters more here.</span>
              </label>
            </div>
            {!parsed.success ? (
              <p className="text-[12.5px] text-hot" role="alert">
                {parsed.error.issues[0]?.message}
              </p>
            ) : null}
          </div>
        </Panel>
      </div>

      <Panel title="API keys and connections" icon={<KeyRound />} description="Keys live only in Vercel's environment variables. This shows whether each is set, never its value." className="min-w-0 self-start">
        {data.keys ? (
          <ul className="divide-y divide-border/80" data-testid="key-list">
            {data.keys.map((k) => (
              <KeyRow key={k.key} k={k} />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">Managers and admins can see which keys are set.</p>
        )}
        {data.mode === "demo" ? <p className="mt-2 text-[12px] text-subtle-foreground">Demo mode: this shows the keys of the computer running the demo.</p> : null}
      </Panel>
    </div>
  );
}
