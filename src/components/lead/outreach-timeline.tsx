"use client";

import { BellRing, ChevronDown, ExternalLink, MessageCircleReply, Send, XCircle } from "lucide-react";
import { useState } from "react";
import { PlatformIcon, PLATFORM_COLORS } from "@/components/outreach/platform";
import { Panel } from "@/components/outreach/controls";
import { ScoreChip } from "@/components/outreach/review-card";
import { OutcomeBadge } from "@/components/outreach/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ACTION_LABELS, CLOSED_STATUSES, OUTCOMES, PLATFORM_LABELS, stepLabel, type Outcome, type Platform } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import type { ActivityItem, OutreachMessage } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { useLead } from "./lead-context";

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

type Entry = { kind: "message"; at: string; message: OutreachMessage } | { kind: "response"; at: string; event: ActivityItem };

/** "No reply yet: time for follow-up 1" with one-click actions. */
export function FollowUpCallout({ now }: { now: number }) {
  const { detail, openLog, openResponse } = useLead();
  const { lead } = detail;
  if (!lead.nextFollowUpAt || CLOSED_STATUSES.includes(lead.status) || !detail.canWork) return null;
  const due = dueLabel(lead.nextFollowUpAt, new Date(now));
  if (!due.overdue && !due.today) return null;
  const who = lead.personName ?? lead.companyName ?? "them";
  const lastWhere = lead.lastOutreachPlatform ? PLATFORM_LABELS[lead.lastOutreachPlatform] : null;
  const nextStep = lead.outreachCount + 1;
  const lastCheck = nextStep > detail.settings.followUpDays.length + 1;

  return (
    <section
      className="relative overflow-hidden rounded-[20px] bg-[linear-gradient(135deg,#fff7e6,#fff1ee)] p-4 ring-1 ring-warm/30 sm:p-5"
      aria-label="Follow-up due"
      data-testid="follow-up-callout"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-warm shadow-sm">
          <BellRing className="size-[18px]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold tracking-tight">
            {lastCheck ? `Last check: any reply from ${who}?` : `No reply from ${who} yet. Time for ${stepLabel(nextStep).toLowerCase()}.`}
          </p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {lead.lastOutreachAt ? `Last message ${when(lead.lastOutreachAt)}${lastWhere ? ` on ${lastWhere}` : ""}. ` : ""}
            Reminder {due.text}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!lastCheck ? (
              <Button size="sm" variant="ink" onClick={() => openLog({ platform: lead.lastOutreachPlatform ?? undefined })}>
                <Send /> Log {stepLabel(nextStep).toLowerCase()}
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => openResponse("positive")}>
              <MessageCircleReply /> They replied
            </Button>
            <Button size="sm" variant="ghost" onClick={() => openResponse("no_response")}>
              <XCircle /> No response: close it
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function OutreachTimeline({ now }: { now: number }) {
  const { detail, openLog, openResponse } = useLead();
  const { lead, messages, activity } = detail;
  const entries: Entry[] = [
    ...messages.map((m) => ({ kind: "message" as const, at: m.sentAt, message: m })),
    ...activity.filter((e) => e.type === "response_logged").map((e) => ({ kind: "response" as const, at: e.createdAt, event: e })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const due = lead.nextFollowUpAt && !CLOSED_STATUSES.includes(lead.status) ? dueLabel(lead.nextFollowUpAt, new Date(now)) : null;

  return (
    <Panel
      id="outreach"
      title="Outreach"
      icon={<Send />}
      description="Every message to this company, from the portal or sent directly on LinkedIn, email or WhatsApp."
      actions={
        entries.length > 0 && detail.canWork ? (
          <Button size="sm" variant="secondary" onClick={() => openLog()}>
            <Send /> Log
          </Button>
        ) : null
      }
    >
      {entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white/60 p-5 text-center">
          <p className="text-[14px] font-medium">No outreach yet</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            Message someone on LinkedIn, email or WhatsApp, then log it here. We&apos;ll remind you on day {detail.settings.followUpDays.join(" and ")} if they
            don&apos;t reply.
          </p>
          {detail.canWork ? (
            <Button className="mt-3" size="sm" variant="primary" onClick={() => openLog()}>
              <Send /> Log first message
            </Button>
          ) : null}
        </div>
      ) : (
        <ol className="relative space-y-3 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-border" data-testid="outreach-timeline">
          {entries.map((entry) =>
            entry.kind === "message" ? (
              <MessageEntry key={`m-${entry.message.id}`} message={entry.message} />
            ) : (
              <ResponseEntry key={`r-${entry.event.id}`} event={entry.event} />
            ),
          )}
          {due ? (
            <li className="relative flex items-center gap-3 pl-0">
              <span
                className={cn(
                  "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white",
                  due.overdue ? "bg-hot-soft text-hot" : "bg-brand/10 text-brand",
                )}
              >
                <BellRing className="size-4" aria-hidden />
              </span>
              <p className="text-[13px] text-muted-foreground">
                Follow-up reminder <span className={cn("font-semibold", due.overdue ? "text-hot" : "text-foreground")}>{due.text}</span>
                {" · "}
                <button type="button" className="font-medium text-brand hover:underline" onClick={() => openResponse()}>
                  record a reply
                </button>
              </p>
            </li>
          ) : null}
        </ol>
      )}
    </Panel>
  );
}

function MessageEntry({ message }: { message: OutreachMessage }) {
  const [open, setOpen] = useState(false);
  const long = (message.message?.length ?? 0) > 220;
  return (
    <li className="relative flex gap-3">
      <span
        className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-white ring-4 ring-white"
        style={{ boxShadow: `inset 0 0 0 1px ${PLATFORM_COLORS[message.platform]}40` }}
      >
        <PlatformIcon platform={message.platform} className="size-4" />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl bg-white p-3 ring-1 ring-border">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13.5px] font-semibold">{stepLabel(message.step)}</span>
          <span className="text-[12.5px] text-muted-foreground">
            {message.action === "message" ? PLATFORM_LABELS[message.platform] : `${PLATFORM_LABELS[message.platform]} ${ACTION_LABELS[message.action].toLowerCase()}`}
            {message.recipientName ? (
              <>
                {" → "}
                <span className="text-foreground/85">{message.recipientName}</span>
                {message.recipientRole ? ` (${message.recipientRole})` : ""}
              </>
            ) : null}
          </span>
          {message.loggedOutside ? (
            <Badge variant="outline" className="gap-1 text-[10.5px]">
              <ExternalLink className="size-2.5" aria-hidden /> Sent outside the portal
            </Badge>
          ) : null}
          {message.aiScore !== null ? <ScoreChip score={message.aiScore} /> : null}
        </div>
        <p className="mt-0.5 text-[12px] text-subtle-foreground">
          {when(message.sentAt)}
          {message.sentBy ? ` · by ${message.sentBy.name}` : ""}
        </p>
        {message.subject ? <p className="mt-2 text-[13px] font-medium">Subject: {message.subject}</p> : null}
        {message.message ? (
          <>
            <p className={cn("mt-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground/90", !open && long && "line-clamp-4")}>
              {message.message}
            </p>
            {long ? (
              <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-brand">
                {open ? "Show less" : "Show full message"}
                <ChevronDown className={cn("size-3 transition", open && "rotate-180")} aria-hidden />
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </li>
  );
}

function isOutcome(value: string | null): value is Outcome {
  return value !== null && (OUTCOMES as readonly string[]).includes(value);
}

function ResponseEntry({ event }: { event: ActivityItem }) {
  const outcome = isOutcome(event.toValue) ? event.toValue : null;
  const platform = typeof event.payload.platform === "string" ? (event.payload.platform as Platform) : null;
  const note = typeof event.payload.note === "string" ? event.payload.note : null;
  return (
    <li className="relative flex gap-3">
      <span className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-4 ring-white">
        <MessageCircleReply className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl bg-emerald-50/40 p-3 ring-1 ring-emerald-100">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-semibold">Response</span>
          {outcome ? <OutcomeBadge outcome={outcome} /> : null}
          {platform && PLATFORM_LABELS[platform] ? <span className="text-[12.5px] text-muted-foreground">on {PLATFORM_LABELS[platform]}</span> : null}
          {event.payload.opt_out === true ? <Badge className="bg-hot-soft text-hot">Opted out</Badge> : null}
        </div>
        <p className="mt-0.5 text-[12px] text-subtle-foreground">
          {when(event.createdAt)}
          {event.actor ? ` · recorded by ${event.actor.name}` : ""}
        </p>
        {note ? <p className="mt-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap">{note}</p> : null}
      </div>
    </li>
  );
}
