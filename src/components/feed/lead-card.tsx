"use client";

import { ArrowUpRight, Clock, MapPin, Zap } from "lucide-react";
import Link from "next/link";
import { forwardRef } from "react";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { countryFlag, countryName, INTENT_LABELS, timeAgo } from "@/lib/leads/format";
import type { FeedLead } from "@/lib/leads/types";
import { cn } from "@/lib/utils";
import { ContactRow } from "./contact-row";
import { ScoreBadge } from "./score-badge";
import { SourceBadge } from "./source-badge";

type Props = {
  lead: FeedLead;
  now: number;
  selected?: boolean;
  isNew?: boolean;
  onSelect?: () => void;
};

export const LeadCard = forwardRef<HTMLElement, Props>(function LeadCard({ lead, now, selected, isNew, onSelect }, ref) {
  const country = countryName(lead.country);
  const title = lead.companyName ?? lead.personName ?? "Unknown company";

  return (
    <article
      ref={ref}
      onClick={onSelect}
      data-selected={selected ? "" : undefined}
      data-lead-id={lead.id}
      data-testid="lead-card"
      className={cn(
        "glass group relative rounded-[20px] p-4 transition-[transform,box-shadow] duration-200 sm:p-5",
        "hover:-translate-y-0.5 hover:shadow-glass-lg",
        selected && "ring-2 ring-brand/45 ring-offset-2 ring-offset-background",
        isNew && "lead-enter",
      )}
    >
      {isNew ? (
        <span className="absolute -top-2 left-5 inline-flex items-center gap-1 rounded-full bg-gradient-brand px-2 py-0.5 text-[10.5px] font-semibold tracking-wide text-white uppercase shadow-brand">
          <Zap className="size-3" /> New
        </span>
      ) : null}

      <header className="flex items-start gap-3">
        <InitialsAvatar name={title} className="mt-0.5 size-9 sm:size-10" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-[15.5px] font-semibold tracking-tight">{title}</h3>
            {lead.icp ? (
              <Badge variant="outline" className="gap-1.5">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: lead.icp.color }} aria-hidden />
                {lead.icp.name}
              </Badge>
            ) : null}
            {lead.isSample ? (
              <Badge variant="neutral" className="text-[10.5px] tracking-wide uppercase">
                Sample
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
            {lead.personName ? (
              <span className="text-foreground/85">
                {lead.personName}
                {lead.personRole ? <span className="text-muted-foreground"> · {lead.personRole}</span> : null}
              </span>
            ) : null}
            {lead.city || country ? (
              <span className="inline-flex items-center gap-1">
                {countryFlag(lead.country) ? (
                  <span aria-hidden className="text-[13px] leading-none">
                    {countryFlag(lead.country)}
                  </span>
                ) : (
                  <MapPin className="size-3" aria-hidden />
                )}
                {/* One text run, so the flex gap doesn't land before the comma. */}
                <span>
                  {lead.city}
                  {country ? (
                    <span className={lead.city ? "max-sm:hidden" : undefined}>
                      {lead.city ? ", " : ""}
                      {country}
                    </span>
                  ) : null}
                </span>
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1" title={new Date(lead.createdAt).toLocaleString()}>
              <Clock className="size-3" aria-hidden />
              <time dateTime={lead.createdAt}>{timeAgo(lead.createdAt, new Date(now))}</time>
            </span>
          </p>
        </div>
        <ScoreBadge score={lead.leadScore} tier={lead.scoreTier} className="shrink-0" />
      </header>

      {lead.evidenceQuote ? (
        <blockquote className="relative mt-3.5 rounded-xl bg-[linear-gradient(180deg,rgb(240_247_255/0.9),rgb(246_250_255/0.7))] py-2.5 pr-3 pl-4 text-[14px] leading-relaxed text-foreground/90 ring-1 ring-inset ring-brand/10">
          <span aria-hidden className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-full bg-gradient-brand" />
          “{lead.evidenceQuote}”
        </blockquote>
      ) : null}
      {lead.summary ? <p className="mt-2.5 text-[13.5px] text-muted-foreground">{lead.summary}</p> : null}

      <footer className="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border/70 pt-3">
        <ContactRow
          channels={lead.channels}
          card={{ personName: lead.personName, personRole: lead.personRole, companyName: lead.companyName }}
          pending={lead.enrichment === "pending"}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand">{INTENT_LABELS[lead.intentType]}</Badge>
          {lead.urgency === "high" ? <Badge className="bg-hot-soft text-hot">Urgent</Badge> : null}
          <SourceBadge kind={lead.sourceKind} />
          {/* Simulated demo arrivals exist only in the feed, so they have no lead page. */}
          {lead.id.startsWith("demo-live-") ? null : (
            <Link
              href={`/leads/${lead.id}`}
              className="inline-flex items-center gap-0.5 rounded-full bg-ink px-2.5 py-1 text-[12px] font-medium text-white transition hover:bg-ink/85"
              data-testid="open-lead"
            >
              Open <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </footer>
    </article>
  );
});
