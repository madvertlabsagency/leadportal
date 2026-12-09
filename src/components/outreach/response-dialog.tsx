"use client";

import { ArrowRight, BellRing, MessageCircleReply, ShieldOff } from "lucide-react";
import { useState } from "react";
import { recordResponse } from "@/app/(portal)/leads/actions";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { LeadStatus } from "@/lib/leads/types";
import { OUTCOMES, OUTCOME_INFO, PLATFORMS, PLATFORM_LABELS, type Outcome, type Platform } from "@/lib/outreach/constants";
import { statusAfterOutcome } from "@/lib/outreach/follow-up";
import { cn } from "@/lib/utils";
import { Checkbox, Select, Textarea } from "./controls";
import { StatusPill, outcomeToneClass } from "./status";
import { useAction } from "./use-action";

export type ResponseTarget = {
  leadId: string;
  title: string;
  status: LeadStatus;
  lastPlatform: Platform | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ResponseTarget;
  defaultOutcome?: Outcome;
  onSaved?: () => void;
};

export function ResponseDialog(props: Props) {
  return (
    <Modal
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="How did they respond?"
      description={
        <>
          Record the answer from <span className="font-medium text-foreground">{props.target.title}</span>. We move the lead to the
          right stage and stop or reschedule follow-ups for you.
        </>
      }
      icon={<MessageCircleReply />}
      className="max-w-2xl"
    >
      <ResponseForm {...props} />
    </Modal>
  );
}

function ResponseForm({ target, defaultOutcome, onOpenChange, onSaved }: Props) {
  const [outcome, setOutcome] = useState<Outcome>(defaultOutcome ?? "positive");
  const [platform, setPlatform] = useState<Platform>(target.lastPlatform ?? "linkedin");
  const [note, setNote] = useState("");
  const [followUpDays, setFollowUpDays] = useState(String(OUTCOME_INFO[defaultOutcome ?? "positive"].followUpDays));
  const [optOut, setOptOut] = useState(false);
  const [pending, run] = useAction();
  const info = OUTCOME_INFO[outcome];
  const nextStatus = statusAfterOutcome(target.status, outcome);
  const canOptOut = outcome === "not_interested" || outcome === "do_not_continue";

  function choose(next: Outcome) {
    setOutcome(next);
    setFollowUpDays(String(OUTCOME_INFO[next].followUpDays));
    if (next !== "not_interested" && next !== "do_not_continue") setOptOut(false);
  }

  function submit() {
    run(
      () =>
        recordResponse({
          leadId: target.leadId,
          outcome,
          platform,
          note: note || undefined,
          followUpDays: info.followUpDays > 0 ? Number(followUpDays) || 0 : 0,
          optOut: canOptOut && optOut,
        }),
      {
        onSuccess: () => {
          onOpenChange(false);
          onSaved?.();
        },
      },
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div role="radiogroup" aria-label="Outcome" className="grid gap-2 sm:grid-cols-2">
        {OUTCOMES.map((key) => {
          const item = OUTCOME_INFO[key];
          const active = key === outcome;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(key)}
              className={cn(
                "rounded-2xl p-3 text-left ring-1 ring-inset transition outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                active ? cn(outcomeToneClass(key), "ring-2") : "bg-white ring-border hover:bg-muted/50",
              )}
            >
              <span className="block text-[14px] font-semibold">{item.label}</span>
              <span className={cn("block text-[12px] leading-snug", active ? "opacity-85" : "text-muted-foreground")}>{item.description}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-[12.5px]">
        <span className="text-muted-foreground">Lead moves</span>
        <StatusPill status={target.status} />
        <ArrowRight className="size-3.5 text-subtle-foreground" aria-hidden />
        <StatusPill status={nextStatus} />
        {nextStatus === target.status ? <span className="text-subtle-foreground">(stays where it is)</span> : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={info.isReply ? "Where did they reply?" : "Platform"} htmlFor="resp-platform">
          <Select id="resp-platform" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        {info.followUpDays > 0 ? (
          <Field label={info.followUpLabel ?? "Remind me in"} htmlFor="resp-days" hint="Days. 0 = no reminder.">
            <div className="flex items-center gap-2">
              <BellRing className="size-4 text-brand" aria-hidden />
              <TextInput
                id="resp-days"
                type="number"
                min={0}
                max={365}
                value={followUpDays}
                onChange={(e) => setFollowUpDays(e.target.value)}
                className="w-24"
              />
              <span className="text-[13px] text-muted-foreground">days</span>
            </div>
          </Field>
        ) : (
          <p className="self-end pb-2 text-[12.5px] text-muted-foreground">Follow-up reminders for this lead stop.</p>
        )}
      </div>

      <Field label="What did they say? (optional)" htmlFor="resp-note">
        <Textarea
          id="resp-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="e.g. Interested, asked for case studies in real estate. Call on Thursday."
        />
      </Field>

      {canOptOut ? (
        <div className="rounded-xl bg-rose-50/70 p-3 ring-1 ring-inset ring-rose-200/70">
          <Checkbox
            id="resp-optout"
            checked={optOut}
            onChange={setOptOut}
            label={
              <span className="inline-flex items-center gap-1.5">
                <ShieldOff className="size-3.5 text-hot" aria-hidden /> They asked us not to contact them again
              </span>
            }
            description="Adds their company to the Do-Not-Contact list and hides all its leads from the team (CAN-SPAM, UAE PDPL)."
          />
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : `Save: ${info.short}`}
        </Button>
      </div>
    </form>
  );
}
