"use client";

import {
  ArrowLeft,
  BellRing,
  Clock,
  Lock,
  LockOpen,
  MapPin,
  MessageCircleReply,
  Send,
  ShieldAlert,
  UserRoundCheck,
} from "lucide-react";
import Link from "next/link";
import { assignLead, lockLead, moveLead } from "@/app/(portal)/leads/actions";
import { ScoreBadge } from "@/components/feed/score-badge";
import { SourceBadge } from "@/components/feed/source-badge";
import { Select } from "@/components/outreach/controls";
import { PlatformChip } from "@/components/outreach/platform";
import { OutcomeBadge, StatusPill } from "@/components/outreach/status";
import { useAction } from "@/components/outreach/use-action";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { countryFlag, countryName, INTENT_LABELS, STATUS_LABELS, timeAgo } from "@/lib/leads/format";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/leads/types";
import { CLOSED_STATUSES, stepLabel } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import { cn } from "@/lib/utils";
import { useLead } from "./lead-context";

const LOCK_MINUTES = 120;

export function LeadHeader({ now }: { now: number }) {
  const { detail, openLog, openResponse } = useLead();
  const { lead, me, team } = detail;
  const [pending, run] = useAction();
  const title = lead.companyName ?? lead.personName ?? "Unknown company";
  const country = countryName(lead.country);
  const isManager = me.role !== "sdr";
  const lockedByOther = Boolean(lead.lockedBy && lead.lockedBy.id !== me.id && lead.lockedUntil && new Date(lead.lockedUntil).getTime() > now);
  const lockedByMe = Boolean(lead.lockedBy && lead.lockedBy.id === me.id && lead.lockedUntil && new Date(lead.lockedUntil).getTime() > now);
  const canWork = detail.canWork && !lockedByOther && !lead.isDnc;
  const closed = CLOSED_STATUSES.includes(lead.status);
  const due = lead.nextFollowUpAt ? dueLabel(lead.nextFollowUpAt, new Date(now)) : null;
  const assignable = team.filter((m) => m.isActive);

  return (
    <div className="space-y-4">
      <Link href="/leads" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> All leads
      </Link>

      <section className="glass rounded-[22px] p-4 sm:p-5" aria-label="Lead summary">
        <div className="flex items-start gap-3.5">
          <InitialsAvatar name={title} className="size-11 sm:size-12" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-[22px] leading-tight font-semibold tracking-tight">{title}</h1>
              {lead.icp ? (
                <Badge variant="outline" className="gap-1.5">
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: lead.icp.color }} aria-hidden />
                  {lead.icp.name}
                </Badge>
              ) : null}
              {lead.isSample ? <Badge className="text-[10.5px] tracking-wide uppercase">Sample</Badge> : null}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-muted-foreground">
              {lead.personName ? (
                <span className="text-foreground/85">
                  {lead.personName}
                  {lead.personRole ? <span className="text-muted-foreground"> · {lead.personRole}</span> : null}
                </span>
              ) : null}
              {lead.city || country ? (
                <span className="inline-flex items-center gap-1">
                  {countryFlag(lead.country) ? <span aria-hidden>{countryFlag(lead.country)}</span> : <MapPin className="size-3" aria-hidden />}
                  {[lead.city, country].filter(Boolean).join(", ")}
                </span>
              ) : null}
              <SourceBadge kind={lead.sourceKind} />
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" aria-hidden />
                Found {timeAgo(lead.createdAt, new Date(now))}
              </span>
            </p>
          </div>
          <ScoreBadge score={lead.leadScore} tier={lead.scoreTier} className="shrink-0" />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 pt-3.5 text-[13px]">
          <span className="flex items-center gap-1.5">
            <StatusPill status={lead.status} />
            {lead.outcome ? <OutcomeBadge outcome={lead.outcome} /> : null}
          </span>
          <Badge variant="brand">{INTENT_LABELS[lead.intentType]}</Badge>
          <span className="text-muted-foreground">
            {lead.outreachCount === 0 ? (
              "Not contacted yet"
            ) : (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {lead.outreachCount} message{lead.outreachCount === 1 ? "" : "s"} sent
                {lead.lastOutreachPlatform ? (
                  <>
                    <span>· last on</span> <PlatformChip platform={lead.lastOutreachPlatform} />
                  </>
                ) : null}
                {lead.lastOutreachAt ? <span>{timeAgo(lead.lastOutreachAt, new Date(now))}</span> : null}
              </span>
            )}
          </span>
          {due && !closed ? (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium",
                due.overdue ? "bg-hot-soft text-hot" : due.today ? "bg-warm-soft text-[#9a5b00]" : "bg-brand/10 text-brand",
              )}
              data-testid="follow-up-due"
            >
              <BellRing className="size-3.5" aria-hidden /> Follow-up {due.text}
            </span>
          ) : null}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => openLog()} disabled={!canWork || lead.outcome === "do_not_continue"}>
            <Send /> {lead.outreachCount === 0 ? "Log outreach" : `Log ${stepLabel(lead.outreachCount + 1).toLowerCase()}`}
          </Button>
          <Button variant="secondary" onClick={() => openResponse()} disabled={!canWork}>
            <MessageCircleReply /> Got a reply?
          </Button>
          <Select
            aria-label="Pipeline stage"
            className="w-44"
            value={lead.status}
            disabled={!canWork || pending}
            onChange={(e) => run(() => moveLead({ leadId: lead.id, status: e.target.value as LeadStatus }))}
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                Stage: {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
          {isManager ? (
            <Select
              aria-label="Owner"
              className="w-48"
              value={lead.ownerId ?? ""}
              disabled={pending}
              onChange={(e) => run(() => assignLead({ leadId: lead.id, ownerId: e.target.value || null }))}
            >
              <option value="">Owner: unassigned</option>
              {assignable.map((m) => (
                <option key={m.id} value={m.id}>
                  Owner: {m.id === me.id ? `${m.name} (you)` : m.name}
                </option>
              ))}
            </Select>
          ) : !lead.ownerId ? (
            <Button variant="secondary" disabled={pending} onClick={() => run(() => assignLead({ leadId: lead.id, ownerId: me.id }))}>
              <UserRoundCheck /> Claim lead
            </Button>
          ) : (
            <span className="text-[13px] text-muted-foreground">Owner: {lead.owner?.id === me.id ? "you" : (lead.owner?.name ?? "someone")}</span>
          )}
          {lockedByMe || (isManager && lockedByOther) ? (
            <Button variant="ghost" disabled={pending} onClick={() => run(() => lockLead({ leadId: lead.id, minutes: 0 }))}>
              <LockOpen /> Unlock
            </Button>
          ) : !lockedByOther && canWork ? (
            <Button variant="ghost" disabled={pending} onClick={() => run(() => lockLead({ leadId: lead.id, minutes: LOCK_MINUTES }))}>
              <Lock /> Lock for 2h
            </Button>
          ) : null}
        </div>

        {lead.isDnc ? (
          <Banner tone="bad" icon={<ShieldAlert />}>
            This company is on the Do-Not-Contact list. Don&apos;t contact them; the lead is hidden from reps.
          </Banner>
        ) : null}
        {lockedByOther ? (
          <Banner tone="warn" icon={<Lock />}>
            {lead.lockedBy?.name ?? "A teammate"} locked this lead until{" "}
            {new Date(lead.lockedUntil!).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} while they work it.
          </Banner>
        ) : lockedByMe ? (
          <Banner tone="info" icon={<Lock />}>
            You locked this lead until {new Date(lead.lockedUntil!).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}. Teammates
            can see it but can&apos;t work it.
          </Banner>
        ) : null}
        {!detail.canWork ? (
          <Banner tone="warn" icon={<UserRoundCheck />}>
            {lead.owner?.name ?? "A teammate"} is working this lead. You can read everything; ask a manager to reassign it to you.
          </Banner>
        ) : null}
      </section>
    </div>
  );
}

function Banner({ tone, icon, children }: { tone: "bad" | "warn" | "info"; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        "mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-[13px] [&_svg]:mt-px [&_svg]:size-4 [&_svg]:shrink-0",
        tone === "bad" && "bg-hot-soft text-hot",
        tone === "warn" && "bg-warm-soft text-[#8a5200]",
        tone === "info" && "bg-brand/[0.06] text-brand",
      )}
    >
      {icon}
      <span>{children}</span>
    </p>
  );
}
