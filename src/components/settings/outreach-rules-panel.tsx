"use client";

import Link from "next/link";
import { CalendarClock, Megaphone, Shuffle, Timer } from "lucide-react";
import { useState } from "react";
import { saveOutreachRules } from "@/app/(portal)/settings/workspace-actions";
import { Field, inputClass, TextInput } from "@/components/forms/fields";
import { ChoicePills, Panel, Textarea } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { DAILY_LIMIT_KEYS, DAILY_LIMIT_LABELS, type DailyLimitKey } from "@/lib/outreach/constants";
import type { OutreachTabData } from "@/lib/settings/workspace-load";
import { outreachRulesSchema, type OutreachRulesInput } from "@/lib/workspace/rules";
import { cn } from "@/lib/utils";

const LIMIT_HINTS: Record<DailyLimitKey, string> = {
  linkedin_requests: "Keep well under LinkedIn's weekly invitation limit",
  linkedin_messages: "Messages to people you're connected with",
  emails: "Cold emails per rep per day",
  whatsapp: "Business messages per rep per day",
  calls: "Calls logged per rep per day",
};

function parseDays(text: string): number[] {
  return text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
}

export function OutreachRulesPanel({ data }: { data: OutreachTabData }) {
  const [days, setDays] = useState(data.followUpDays.join(", "));
  const [limits, setLimits] = useState(data.dailyLimits);
  const [assignment, setAssignment] = useState(data.assignment);
  const [brand, setBrand] = useState(data.brand);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useAction();
  const disabled = !data.canEdit;

  const input: OutreachRulesInput = { followUpDays: parseDays(days), dailyLimits: limits, assignment, brand };
  const preview = parseDays(days).filter((n) => Number.isInteger(n) && n > 0);

  function save() {
    const parsed = outreachRulesSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check the form");
      return;
    }
    setError(null);
    run(() => saveOutreachRules(input));
  }

  return (
    <div className="space-y-5" data-testid="outreach-settings">
      {!data.canEdit ? <p className="rounded-2xl bg-muted/70 px-4 py-3 text-[13px] text-muted-foreground">Only admins can change these. You can see what the team uses.</p> : null}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Follow-up reminders" icon={<CalendarClock />} description="When there's no reply, a reminder task appears this many days after the first message.">
          <Field label="Days after the first message" htmlFor="follow-up-days" hint="Separate with commas, for example 3, 7. Up to 6.">
            <TextInput id="follow-up-days" value={days} onChange={(e) => setDays(e.target.value)} disabled={disabled} inputMode="numeric" />
          </Field>
          {preview.length ? (
            <ol className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px]" aria-label="Reminder schedule">
              <li className="rounded-full bg-ink px-2.5 py-1 font-medium text-white">Day 0: first message</li>
              {[...new Set(preview)]
                .sort((a, b) => a - b)
                .map((d, i) => (
                  <li key={d} className="rounded-full bg-brand/10 px-2.5 py-1 font-medium text-brand">
                    Day {d}: follow-up {i + 1}
                  </li>
                ))}
              <li className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground">then one last check</li>
            </ol>
          ) : null}
        </Panel>

        <Panel title="Lead assignment" icon={<Shuffle />} description="Who gets new leads, and how long a rep can lock one.">
          <div className="space-y-4">
            <ChoicePills
              label="Assignment mode"
              value={assignment.mode}
              onChange={(mode) => !disabled && setAssignment((a) => ({ ...a, mode }))}
              options={[
                { value: "manual", label: "Manual: reps claim leads" },
                { value: "round_robin", label: "Round-robin: share them out" },
              ]}
            />
            <p className="text-[12.5px] text-muted-foreground">
              {assignment.mode === "round_robin"
                ? "Each new lead goes to the active rep with the fewest open leads."
                : "New leads stay unassigned until someone claims or assigns them."}
            </p>
            <label className="flex flex-wrap items-center gap-2 text-[13px]">
              <Timer className="size-4 text-muted-foreground" aria-hidden /> Lock a lead for
              <input
                type="number"
                min={0}
                max={1440}
                value={Number.isFinite(assignment.lock_minutes) ? assignment.lock_minutes : ""}
                onChange={(e) => setAssignment((a) => ({ ...a, lock_minutes: Number(e.target.value) }))}
                disabled={disabled}
                className={cn(inputClass, "h-9 w-24 tabular-nums")}
                aria-label="Lock minutes"
              />
              minutes
            </label>
          </div>
        </Panel>
      </div>

      <Panel title="Daily limits per rep" icon={<Timer />} description="Counters on the log form warn reps before they go over, so accounts stay inside each platform's limits.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {DAILY_LIMIT_KEYS.map((key) => (
            <label key={key} className="space-y-1 rounded-2xl bg-white/70 p-3 ring-1 ring-border/80">
              <span className="block text-[13px] font-medium">{DAILY_LIMIT_LABELS[key]}</span>
              <input
                type="number"
                min={0}
                max={1000}
                value={Number.isFinite(limits[key]) ? limits[key] : ""}
                onChange={(e) => setLimits((l) => ({ ...l, [key]: Number(e.target.value) }))}
                disabled={disabled}
                className={cn(inputClass, "h-9 tabular-nums")}
                aria-label={`${DAILY_LIMIT_LABELS[key]} per day`}
              />
              <span className="block text-[11.5px] text-subtle-foreground">{LIMIT_HINTS[key]}</span>
            </label>
          ))}
        </div>
      </Panel>

      <Panel
        title="Brand voice"
        icon={<Megaphone />}
        description={
          <>
            Used by AI drafts and message scores. Message templates are on{" "}
            <Link href="/templates" className="font-medium text-brand hover:underline">
              Templates
            </Link>
            .
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Brand name" htmlFor="brand-name">
            <TextInput id="brand-name" value={brand.name} onChange={(e) => setBrand((b) => ({ ...b, name: e.target.value }))} disabled={disabled} maxLength={60} />
          </Field>
          <Field label="Tagline" htmlFor="brand-tagline" hint="Shown on PDF reports.">
            <TextInput id="brand-tagline" value={brand.tagline} onChange={(e) => setBrand((b) => ({ ...b, tagline: e.target.value }))} disabled={disabled} maxLength={120} />
          </Field>
          <Field label="How your messages should sound" htmlFor="brand-voice" className="sm:col-span-2" hint="One or two sentences. The AI never mentions monitoring anyone, and always references their post naturally.">
            <Textarea id="brand-voice" rows={3} value={brand.voice} onChange={(e) => setBrand((b) => ({ ...b, voice: e.target.value }))} disabled={disabled} maxLength={1200} />
          </Field>
        </div>
      </Panel>

      {data.canEdit ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {error ? (
            <p className="text-[12.5px] text-hot" role="alert">
              {error}
            </p>
          ) : null}
          <Button variant="primary" onClick={save} disabled={pending} data-testid="save-outreach-rules">
            Save outreach rules
          </Button>
        </div>
      ) : null}
    </div>
  );
}
