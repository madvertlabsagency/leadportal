"use client";

import { Building2, ChevronDown, ExternalLink, FileSearch, Globe, Mail, Phone, Quote, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { BrandIcon } from "@/components/icons/brand-icons";
import { copyText } from "@/components/forms/fields";
import { Panel } from "@/components/outreach/controls";
import { Badge } from "@/components/ui/badge";
import { safeUrl } from "@/lib/leads/channels";
import { INTENT_LABELS, URGENCY_LABELS, countryName, sourceLabel } from "@/lib/leads/format";
import { cn } from "@/lib/utils";
import { useLead } from "./lead-context";

function fmtDate(iso: string | null): string | null {
  return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;
}

/** The public post or job ad that made this a lead, and what the AI made of it. */
export function SignalPanel() {
  const { detail } = useLead();
  const { lead, signal } = detail;
  const [open, setOpen] = useState(false);
  const breakdown = lead.scoreBreakdown as Partial<Record<"intent" | "freshness" | "icp_fit" | "contactability", number>>;
  const parts = [
    { key: "intent", label: "Intent" },
    { key: "freshness", label: "Freshness" },
    { key: "icp_fit", label: "ICP fit" },
    { key: "contactability", label: "Contactable" },
  ] as const;
  const postUrl = safeUrl(signal?.url ?? lead.sourceUrl);
  const body = signal?.body?.trim() ?? "";
  const isOutside = lead.sourceKind === "outreach";

  return (
    <Panel id="signal" title={isOutside ? "How we found them" : "Why this is a lead"} icon={<Quote />}>
      {lead.evidenceQuote ? (
        <blockquote className="relative rounded-xl bg-[linear-gradient(180deg,rgb(240_247_255/0.9),rgb(246_250_255/0.7))] py-2.5 pr-3 pl-4 text-[14px] leading-relaxed ring-1 ring-inset ring-brand/10">
          <span aria-hidden className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-full bg-gradient-brand" />“{lead.evidenceQuote}”
        </blockquote>
      ) : null}
      {lead.summary ? <p className="mt-3 text-[14px] leading-relaxed">{lead.summary}</p> : null}
      {lead.aiReasoning ? <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{lead.aiReasoning}</p> : null}

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge variant="brand">{INTENT_LABELS[lead.intentType]}</Badge>
        <Badge variant="outline">{URGENCY_LABELS[lead.urgency]}</Badge>
        <Badge variant="outline">Intent {lead.intentScore}/100</Badge>
      </div>

      {parts.some((p) => typeof breakdown[p.key] === "number") ? (
        <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          {parts.map((p) => {
            // Intent is 0–100; the other three are 0–1 multipliers (Lead Score = intent × freshness × fit × contactable).
            const raw = Number(breakdown[p.key] ?? 0);
            const value = Math.round(p.key === "intent" || raw > 1 ? raw : raw * 100);
            return (
              <div key={p.key} className="space-y-1">
                <p className="flex justify-between text-[11.5px] text-muted-foreground">
                  <span>{p.label}</span>
                  <span className="tabular-nums">
                    {value}
                    {p.key === "intent" ? "" : "%"}
                  </span>
                </p>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-gradient-brand" style={{ width: `${Math.min(100, value)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {signal && (signal.title || body) ? (
        <div className="mt-4 rounded-2xl bg-white p-3 ring-1 ring-border">
          <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-[11.5px] font-semibold tracking-wide text-subtle-foreground uppercase">Original {isOutside ? "note" : "post"}</span>
              <span className="block truncate text-[13.5px] font-medium">{signal.title ?? body.slice(0, 90)}</span>
            </span>
            <ChevronDown className={cn("size-4 shrink-0 text-subtle-foreground transition", open && "rotate-180")} aria-hidden />
          </button>
          {open ? (
            <div className="mt-2 space-y-2 border-t border-border/70 pt-2">
              {body ? <p className="max-h-80 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/85">{body}</p> : null}
              <p className="text-[12px] text-subtle-foreground">
                {signal.author ? `By ${signal.author} · ` : ""}
                {fmtDate(signal.postedAt) ?? ""}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
      {postUrl && !isOutside ? (
        <a href={postUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand hover:underline">
          <ExternalLink className="size-3.5" aria-hidden /> Open the original post
        </a>
      ) : null}
    </Panel>
  );
}

export function CompanyPanel() {
  const { detail } = useLead();
  const company = detail.company;
  if (!company) return null;
  const website = safeUrl(company.website ?? company.domain);
  const links = [
    { url: safeUrl(company.linkedinUrl), label: "LinkedIn", glyph: "linkedin" as const },
    { url: safeUrl(company.instagramUrl), label: "Instagram", glyph: "instagram" as const },
    { url: safeUrl(company.facebookUrl), label: "Facebook", glyph: "facebook" as const },
    { url: safeUrl(company.xUrl), label: "X", glyph: "x" as const },
  ].filter((l) => l.url);
  const location = [company.city, countryName(company.country)].filter(Boolean).join(", ");

  return (
    <Panel id="company" title={company.name} icon={<Building2 />} description={[company.industry, location].filter(Boolean).join(" · ") || undefined}>
      {company.description ? <p className="text-[13px] leading-relaxed text-muted-foreground">{company.description}</p> : null}
      <ul className="mt-3 space-y-1.5 text-[13px]">
        {website ? (
          <li className="flex items-center gap-2">
            <Globe className="size-3.5 text-muted-foreground" aria-hidden />
            <a href={website} target="_blank" rel="noopener noreferrer" className="truncate font-medium text-brand hover:underline">
              {company.domain ?? website.replace(/^https?:\/\//, "")}
            </a>
          </li>
        ) : null}
        {company.email ? (
          <li className="flex items-center gap-2">
            <Mail className="size-3.5 text-muted-foreground" aria-hidden />
            <button type="button" className="truncate hover:underline" onClick={() => copyText(company.email!, "Email copied")}>
              {company.email}
            </button>
          </li>
        ) : null}
        {company.phone ? (
          <li className="flex items-center gap-2">
            <Phone className="size-3.5 text-muted-foreground" aria-hidden />
            <button type="button" className="hover:underline" onClick={() => copyText(company.phone!, "Phone copied")}>
              {company.phone}
            </button>
          </li>
        ) : null}
      </ul>
      {links.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {links.map((l) => (
            <a
              key={l.label}
              href={l.url!}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 text-[12px] font-medium hover:bg-muted/70"
            >
              <BrandIcon name={l.glyph} className="size-3.5" /> {l.label}
            </a>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}

/** Per-lead data source record (compliance): where every piece of data came from. */
export function DataSourcePanel() {
  const { detail } = useLead();
  const { lead, company, signal } = detail;
  const rows: { label: string; source: string; url?: string | null; at?: string | null }[] = [
    {
      label: "Lead",
      source: lead.sourceKind === "outreach" ? "Added by your team (direct outreach)" : sourceLabel(lead.sourceKind),
      url: safeUrl(signal?.url ?? lead.sourceUrl),
      at: signal?.postedAt ?? lead.createdAt,
    },
  ];
  for (const [field, record] of Object.entries(company?.provenance ?? {})) {
    if (!record.source && !record.url) continue;
    rows.push({ label: field.replace(/_/g, " "), source: record.source ?? "company website", url: safeUrl(record.url) });
  }
  for (const person of detail.people) {
    if (person.source || person.sourceUrl) rows.push({ label: person.name, source: person.source ?? "public page", url: safeUrl(person.sourceUrl) });
  }

  return (
    <Panel id="data-sources" title="Data source record" icon={<FileSearch />} description="Where each detail came from. Public business information only.">
      <ul className="space-y-1.5 text-[12.5px]">
        {rows.map((row, i) => (
          <li key={`${row.label}-${i}`} className="flex items-baseline gap-2">
            <span className="w-28 shrink-0 truncate font-medium capitalize">{row.label}</span>
            <span className="min-w-0 flex-1 text-muted-foreground">
              {row.url ? (
                <a href={row.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {row.source}
                </a>
              ) : (
                row.source
              )}
              {row.at ? ` · ${fmtDate(row.at)}` : ""}
            </span>
          </li>
        ))}
      </ul>
      {company?.enrichedAt ? <p className="mt-2 text-[11.5px] text-subtle-foreground">Website last read {fmtDate(company.enrichedAt)}.</p> : null}
      <p className="mt-2 flex items-start gap-1.5 text-[11.5px] text-subtle-foreground">
        <ShieldCheck className="mt-px size-3 shrink-0 text-success" aria-hidden />
        No home addresses or private data are stored. If someone asks to be removed, use “Stop: don&apos;t contact again” with the opt-out box.
      </p>
    </Panel>
  );
}
