"use client";

import { BellRing, ExternalLink, MessageCircleReply, ScrollText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useNow } from "@/lib/feed/use-now";
import { timeAgo } from "@/lib/leads/format";
import { ACTION_LABELS, CLOSED_STATUSES, OUTCOMES, OUTCOME_INFO, PLATFORMS, PLATFORM_LABELS, stepLabel, type Outcome, type Platform } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import type { MemberOption, OutreachLogItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, Select } from "./controls";
import { PlatformIcon } from "./platform";
import { ResponseDialog, type ResponseTarget } from "./response-dialog";
import { ScoreChip } from "./review-card";
import { OutcomeBadge, StatusPill } from "./status";

export type OutreachLogFilterState = { platform: Platform | null; sentBy: string | null; outcome: Outcome | "waiting" | null };

export function OutreachLog({
  items,
  filter,
  team,
  meId,
  renderedAt,
}: {
  items: OutreachLogItem[];
  filter: OutreachLogFilterState;
  team: MemberOption[];
  meId: string;
  renderedAt: number;
}) {
  const router = useRouter();
  const now = useNow(renderedAt);
  const [responding, setResponding] = useState<ResponseTarget | null>(null);

  function update(patch: Partial<OutreachLogFilterState>) {
    const next = { ...filter, ...patch };
    const params = new URLSearchParams();
    if (next.platform) params.set("platform", next.platform);
    if (next.sentBy) params.set("by", next.sentBy);
    if (next.outcome) params.set("outcome", next.outcome);
    const qs = params.toString();
    router.replace(qs ? `/outreach?${qs}#log` : "/outreach#log", { scroll: false });
  }

  return (
    <Panel
      id="log"
      title="Outreach log"
      icon={<ScrollText />}
      description="Every message the team logged, newest first. Replies and follow-ups update here automatically."
    >
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <Select aria-label="Platform" value={filter.platform ?? ""} onChange={(e) => update({ platform: (e.target.value || null) as Platform | null })}>
          <option value="">All platforms</option>
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {PLATFORM_LABELS[p]}
            </option>
          ))}
        </Select>
        <Select aria-label="Sent by" value={filter.sentBy ?? ""} onChange={(e) => update({ sentBy: e.target.value || null })}>
          <option value="">Whole team</option>
          <option value={meId}>Sent by me</option>
          {team
            .filter((m) => m.id !== meId)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </Select>
        <Select aria-label="Response" value={filter.outcome ?? ""} onChange={(e) => update({ outcome: (e.target.value || null) as Outcome | "waiting" | null })}>
          <option value="">Any response</option>
          <option value="waiting">Waiting for a reply</option>
          {OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {OUTCOME_INFO[o].label}
            </option>
          ))}
        </Select>
      </div>

      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-white/60 p-6 text-center text-[13px] text-muted-foreground">
          Nothing logged {filter.platform || filter.sentBy || filter.outcome ? "for these filters" : "yet"}. Use the form above after you message someone.
        </p>
      ) : (
        <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-white ring-1 ring-border" data-testid="outreach-log">
          {items.map((item) => {
            const due = item.nextFollowUpAt && !item.leadOutcome && !CLOSED_STATUSES.includes(item.leadStatus) ? dueLabel(item.nextFollowUpAt, new Date(now)) : null;
            return (
              <li key={item.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                    <PlatformIcon platform={item.platform} className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-1.5 text-[13.5px]">
                      {item.recipientName ? (
                        <>
                          <span className="font-semibold">{item.recipientName}</span>
                          {item.recipientRole ? <span className="text-muted-foreground">· {item.recipientRole}</span> : null}
                          <span className="text-muted-foreground">at</span>
                        </>
                      ) : null}
                      <Link href={`/leads/${item.leadId}`} className="font-medium text-brand hover:underline">
                        {item.leadTitle}
                      </Link>
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
                      <span>
                        {stepLabel(item.step)} · {item.action === "message" ? PLATFORM_LABELS[item.platform] : `${PLATFORM_LABELS[item.platform]} ${ACTION_LABELS[item.action].toLowerCase()}`}
                      </span>
                      <span title={new Date(item.sentAt).toLocaleString()}>{timeAgo(item.sentAt, new Date(now))}</span>
                      {item.sentBy ? <span>by {item.sentBy.name}</span> : null}
                      {item.loggedOutside ? (
                        <Badge variant="outline" className="gap-1 text-[10.5px]">
                          <ExternalLink className="size-2.5" aria-hidden /> outside
                        </Badge>
                      ) : null}
                      {item.aiScore !== null ? <ScoreChip score={item.aiScore} /> : null}
                    </p>
                    {item.message ? <p className="mt-1 line-clamp-1 text-[12.5px] text-foreground/75">{item.message}</p> : null}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 pl-11 sm:pl-0">
                  {item.leadOutcome ? <OutcomeBadge outcome={item.leadOutcome} /> : <StatusPill status={item.leadStatus} />}
                  {due ? (
                    <span className={cn("inline-flex items-center gap-1 text-[12px] font-medium", due.overdue ? "text-hot" : "text-muted-foreground")}>
                      <BellRing className="size-3" aria-hidden /> {due.text}
                    </span>
                  ) : null}
                  {!item.leadOutcome ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[12px]"
                      onClick={() => setResponding({ leadId: item.leadId, title: item.recipientName ?? item.leadTitle, status: item.leadStatus, lastPlatform: item.platform })}
                    >
                      <MessageCircleReply className="size-3.5" /> Reply?
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {responding ? (
        <ResponseDialog open onOpenChange={(open) => !open && setResponding(null)} target={responding} />
      ) : null}
    </Panel>
  );
}
