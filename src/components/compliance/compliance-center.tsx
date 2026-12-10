"use client";

import Link from "next/link";
import { Ban, Copy, EyeOff, FileSearch, Link2, Mail, Phone, Globe, Search, ShieldCheck, Trash2, UserX } from "lucide-react";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { addDncEntries, erasePersonalData, lookupPersonalData, makeOptOutLink, removeDncEntry } from "@/app/(portal)/compliance/actions";
import { copyText, Field, inputClass, TextInput } from "@/components/forms/fields";
import { Panel, Textarea } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useNow } from "@/lib/feed/use-now";
import { timeAgo } from "@/lib/leads/format";
import type { CompliancePageData } from "@/lib/compliance/load";
import { DNC_KIND_LABELS, type DncEntry, type DncKind } from "@/lib/workspace/dnc";
import type { DataLookup } from "@/lib/workspace/repo";
import { cn } from "@/lib/utils";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const KIND_ICON: Record<DncKind, ReactNode> = { email: <Mail />, domain: <Globe />, phone: <Phone /> };

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="glass min-w-0 rounded-[18px] p-3 sm:p-4">
      <p className="text-[11.5px] leading-tight text-muted-foreground sm:text-[12.5px]">{label}</p>
      <p className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums sm:text-[26px]">{value.toLocaleString("en-US")}</p>
      <p className="hidden text-[12px] text-subtle-foreground sm:block">{hint}</p>
    </div>
  );
}

function DncList({ entries, canManage, now }: { entries: DncEntry[]; canManage: boolean; now: number }) {
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState("");
  const [adding, runAdd] = useAction();
  const [, runRemove] = useAction();
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? entries.filter((e) => e.value.includes(q) || (e.reason ?? "").toLowerCase().includes(q)) : entries;
  }, [entries, filter]);

  return (
    <Panel title="Do-Not-Contact list" icon={<Ban />} description="Anyone on it is hidden everywhere in the portal, and never collected or contacted again.">
      <form
        className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-border/80"
        onSubmit={(e) => {
          e.preventDefault();
          runAdd(() => addDncEntries({ text, reason }), {
            onSuccess: () => {
              setText("");
              setReason("");
            },
          });
        }}
        data-testid="dnc-add-form"
      >
        <Field label="Emails, websites or phone numbers" htmlFor="dnc-values" hint="One per line. A website blocks the whole company; phone numbers need the country code (+971…).">
          <Textarea id="dnc-values" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={"owner@company.com\ncompany.com\n+971 50 123 4567"} />
        </Field>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Reason (optional)" htmlFor="dnc-reason" className="flex-1">
            <TextInput id="dnc-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Asked us to stop" maxLength={200} />
          </Field>
          <Button type="submit" variant="primary" disabled={adding || !text.trim()}>
            <Ban /> Add to list
          </Button>
        </div>
      </form>

      <div className="mt-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search the list" aria-label="Search the Do-Not-Contact list" className={cn(inputClass, "h-9 pl-9")} />
        </div>
        <span className="text-[12px] text-muted-foreground tabular-nums">{entries.length.toLocaleString("en-US")} entries</span>
      </div>

      {shown.length ? (
        <ul className="mt-2 divide-y divide-border/80" data-testid="dnc-list">
          {shown.slice(0, 300).map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2.5" data-testid="dnc-entry">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4" title={DNC_KIND_LABELS[e.kind]}>
                {KIND_ICON[e.kind]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium">{e.kind === "phone" ? `+${e.value}` : e.value}</p>
                <p className="truncate text-[12px] text-muted-foreground">
                  {e.reason ?? "No reason given"}
                  {e.addedBy ? ` · ${e.addedBy}` : e.reason?.startsWith("Opted out") ? " · by them" : ""}
                  {e.createdAt ? ` · ${timeAgo(e.createdAt, new Date(now))}` : ""}
                </p>
              </div>
              {canManage ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${e.value}`}
                  onClick={() => {
                    if (window.confirm(`Remove ${e.value} from the Do-Not-Contact list? Their leads become visible again.`)) runRemove(() => removeDncEntry(e.id));
                  }}
                >
                  <Trash2 />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[13px] text-muted-foreground">{entries.length ? "Nothing matches your search." : "The list is empty. Opt-outs and the entries you add appear here."}</p>
      )}
      {shown.length > 300 ? <p className="mt-2 text-[12px] text-subtle-foreground">Showing the newest 300. Search to find others.</p> : null}
    </Panel>
  );
}

function OptOutLinks({ ready, problem }: { ready: boolean; problem: string | null }) {
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ url: string; line: string; email: string } | null>(null);
  const [pending, run] = useAction();
  return (
    <Panel title="Opt-out links for cold emails" icon={<Link2 />} description="One click on the link puts them on the Do-Not-Contact list. No account needed.">
      {ready ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => makeOptOutLink(email), { onSuccess: (data) => data && setResult(data) });
          }}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="the address you're emailing" aria-label="Recipient email" className="flex-1" />
            <Button type="submit" variant="secondary" disabled={pending || !email.trim()}>
              Make link
            </Button>
          </div>
          {result ? (
            <div className="space-y-2 rounded-2xl bg-white/70 p-3 ring-1 ring-border/80" data-testid="opt-out-result">
              <p className="text-[12.5px] break-words text-muted-foreground">{result.line}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" type="button" onClick={() => copyText(result.line, "Opt-out line copied")}>
                  <Copy /> Copy line
                </Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => copyText(result.url, "Link copied")}>
                  Copy link only
                </Button>
              </div>
            </div>
          ) : null}
          <p className="text-[12px] text-subtle-foreground">Each link only works for the address it was made for, so it can&apos;t be used to opt anyone else out.</p>
        </form>
      ) : (
        <p className="text-[13px] text-[#92400e]">{problem}</p>
      )}
    </Panel>
  );
}

function DataRequests() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<DataLookup | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [searching, runSearch] = useAction();
  const [erasing, startErase] = useTransition();
  const total = found ? found.companies.length + found.contacts.length + found.leads.length : 0;

  return (
    <Panel title="Data requests" icon={<FileSearch />} description="Someone asks what you hold about them, or to delete it (UAE PDPL). Search by their email, website or phone.">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(() => lookupPersonalData(query), { onSuccess: (data) => setFound(data ?? null) });
        }}
      >
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="email, website or +phone" aria-label="Search personal data" className="flex-1" />
        <Button type="submit" variant="secondary" disabled={searching || !query.trim()}>
          <Search /> Find
        </Button>
      </form>

      {found ? (
        <div className="mt-4 space-y-3" data-testid="lookup-result">
          <p className="text-[13px]">
            <span className="font-medium">{found.value}</span>: {total ? `${count(found.companies.length, "company", "companies")}, ${count(found.contacts.length, "person", "people")}, ${count(found.leads.length, "lead", "leads")}.` : "nothing stored."}{" "}
            {found.onDnc ? <span className="text-success">Already on the Do-Not-Contact list.</span> : null}
          </p>
          {found.contacts.length ? (
            <ul className="space-y-1.5 text-[12.5px]">
              {found.contacts.map((c) => (
                <li key={c.id} className="rounded-xl bg-white/70 px-3 py-2 ring-1 ring-border/70">
                  <span className="font-medium">{c.name ?? "Unnamed contact"}</span>
                  {c.role ? `, ${c.role}` : ""}
                  {c.company ? ` at ${c.company}` : ""}
                  <span className="block text-muted-foreground">
                    {[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"} · from{" "}
                    {c.sourceUrl ? (
                      <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                        {c.source ?? "a public page"}
                      </a>
                    ) : (
                      (c.source ?? "a public page")
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {found.companies.length ? (
            <ul className="space-y-1.5 text-[12.5px]">
              {found.companies.map((c) => (
                <li key={c.id} className="rounded-xl bg-white/70 px-3 py-2 ring-1 ring-border/70">
                  <span className="font-medium">{c.name}</span> {c.domain ? <span className="text-muted-foreground">({c.domain})</span> : null}
                  {c.sources.length ? <span className="block text-muted-foreground">Sources: {c.sources.map((s) => `${s.field}: ${s.source}`).join(" · ")}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {found.leads.length ? (
            <ul className="space-y-1 text-[12.5px]">
              {found.leads.map((l) => (
                <li key={l.id}>
                  <Link href={`/leads/${l.id}`} className="font-medium text-brand hover:underline">
                    {l.company}
                  </Link>
                  <span className="text-muted-foreground">
                    {" "}
                    · {l.status.replace(/_/g, " ")}
                    {l.hidden ? " · hidden" : ""} · found {new Date(l.foundAt).toLocaleDateString("en-GB")}
                    {l.sourceUrl ? (
                      <>
                        {" · "}
                        <a href={l.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                          original post
                        </a>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const lines = [`What we hold about ${found.value}`, ...found.contacts.map((c) => `Person: ${[c.name, c.role, c.company, c.email, c.phone].filter(Boolean).join(", ")} (source: ${c.sourceUrl ?? c.source ?? "public page"})`), ...found.companies.map((c) => `Company: ${[c.name, c.domain, c.email, c.phone].filter(Boolean).join(", ")}`), ...found.leads.map((l) => `Lead: ${l.company}, found ${l.foundAt.slice(0, 10)} from ${l.sourceUrl ?? l.sourceKind}`)];
                copyText(lines.join("\n"), "Summary copied: paste it into your reply");
              }}
            >
              <Copy /> Copy summary for your reply
            </Button>
            {total || !found.onDnc ? (
              <Button size="sm" variant="ghost" className="text-hot hover:bg-hot/10" onClick={() => setConfirming(true)}>
                <UserX /> {total ? "Erase and block" : "Block"}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {found && confirming ? (
        <Modal
          open
          onOpenChange={setConfirming}
          title={total ? `Erase ${found.value}?` : `Block ${found.value}?`}
          icon={<UserX />}
          description={total ? "This deletes the person's details and blocks them from being collected again. It can't be undone." : "Nothing is stored about them. This adds them to the Do-Not-Contact list so they're never collected or contacted."}
        >
          {total ? (
            <ul className="mb-4 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
              <li>Deletes {count(found.contacts.length, "contact", "contacts")} (name, role, email, phone, links)</li>
              <li>Removes their name from {count(found.leads.length, "lead", "leads")}, and hides those leads</li>
              <li>Adds {found.value} to the Do-Not-Contact list</li>
              <li>The company record and the public post stay, without their personal details</li>
            </ul>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="bg-hot from-hot to-hot"
              disabled={erasing}
              onClick={() =>
                startErase(async () => {
                  const result = await erasePersonalData({ kind: found.kind, value: found.value });
                  if (result.ok) {
                    toast.success(result.message);
                    setConfirming(false);
                    setFound(null);
                    setQuery("");
                  } else toast.error(result.error);
                })
              }
              data-testid="confirm-erase"
            >
              {total ? "Erase and block" : "Block"}
            </Button>
          </div>
        </Modal>
      ) : null}
    </Panel>
  );
}

function HiddenLeads({ data, now }: { data: CompliancePageData; now: number }) {
  return (
    <Panel title="Hidden leads" icon={<EyeOff />} description="Leads that matched the list. Reps never see them; managers can, here.">
      {data.hidden.length ? (
        <ul className="divide-y divide-border/80" data-testid="hidden-leads">
          {data.hidden.slice(0, 50).map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <Link href={`/leads/${l.id}`} className="font-medium hover:underline">
                  {l.company}
                </Link>
                <p className="truncate text-[12px] text-muted-foreground">
                  {[l.person, l.domain].filter(Boolean).join(" · ") || "No contact"}
                  {l.updatedAt ? ` · ${timeAgo(l.updatedAt, new Date(now))}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted-foreground">No hidden leads.</p>
      )}
    </Panel>
  );
}

const RULES: { title: string; where: string; points: string[]; source: { label: string; url: string } }[] = [
  {
    title: "CAN-SPAM",
    where: "Commercial email to the USA",
    points: [
      "Accurate “From”, reply-to and a subject line that isn't misleading.",
      "Say who you are, and include your business's physical postal address.",
      "Every email needs a clear way to opt out (the portal's opt-out link), and opt-outs must be honoured within 10 business days. The portal does it instantly.",
      "Never sell or pass on opted-out addresses. Using a contractor doesn't move the responsibility.",
    ],
    source: { label: "FTC compliance guide", url: "https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business" },
  },
  {
    title: "UAE PDPL",
    where: "Personal data of people in the UAE (Federal Decree-Law No. 45 of 2021)",
    points: [
      "Names, work emails and phone numbers of people are personal data, even at work.",
      "Marketing to individuals generally needs their consent. The safest outreach answers a request they made in public, about that request, and stops at the first “no”.",
      "People can ask what you hold and where it came from, object to marketing, and ask for deletion. Use Data requests above.",
      "Keep only what you need. The portal stores business contact details only, with their source.",
    ],
    source: { label: "UAE legislation portal", url: "https://uaelegislation.gov.ae/en/legislations/1972" },
  },
  {
    title: "UAE telemarketing rules",
    where: "Marketing calls from a UAE-licensed company (Cabinet Resolution No. 56 of 2024)",
    points: [
      "Call only between 9:00 am and 6:00 pm UAE time.",
      "Check the TDRA Do Not Call Register (DNCR) before calling a UAE number, and never call numbers on it.",
      "Say who you are and why you're calling, no pressure or misleading claims, and don't keep calling someone who said no.",
      "Fines are high, so when in doubt, email instead.",
    ],
    source: { label: "UAE legislation portal", url: "https://uaelegislation.gov.ae/en/legislations/2519" },
  },
];

function RulesPanel() {
  return (
    <Panel title="The rules we follow" icon={<ShieldCheck />} description="A short summary to keep the team safe. It isn't legal advice: check with a lawyer for your situation.">
      <div className="grid gap-3 lg:grid-cols-3">
        {RULES.map((r) => (
          <section key={r.title} className="rounded-2xl bg-white/70 p-4 ring-1 ring-border/80">
            <h3 className="text-[14px] font-semibold">{r.title}</h3>
            <p className="text-[12px] text-muted-foreground">{r.where}</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[12.5px]">
              {r.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <a href={r.source.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[12px] font-medium text-brand hover:underline">
              {r.source.label} ↗
            </a>
          </section>
        ))}
      </div>
      <div className="mt-4 rounded-2xl bg-success/[0.06] p-4 ring-1 ring-success/20">
        <h3 className="text-[13.5px] font-semibold">Built into the portal</h3>
        <ul className="mt-1.5 grid gap-1 text-[12.5px] text-muted-foreground sm:grid-cols-2">
          <li>Only public intent signals, from official APIs and feeds</li>
          <li>Never scrapes LinkedIn, Facebook, Instagram or Upwork</li>
          <li>Business contact details only, each with its source</li>
          <li>Guessed emails are labelled; only the mail server is checked</li>
          <li>Do-Not-Contact matches are hidden from reps and never collected again</li>
          <li>Every change to a lead is in its activity log</li>
        </ul>
      </div>
    </Panel>
  );
}

export function ComplianceCenter({ data }: { data: CompliancePageData }) {
  const now = useNow(data.renderedAt);
  const optOuts = data.entries.filter((e) => e.reason?.startsWith("Opted out")).length;
  return (
    <div className="space-y-5" data-testid="compliance-center">
      {data.mode === "demo" ? <p className="rounded-2xl bg-brand/[0.06] px-4 py-3 text-[13px] text-brand ring-1 ring-brand/15">Demo mode: changes here last until the demo restarts.</p> : null}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Do-Not-Contact" value={data.entries.length} hint="Emails, websites and phone numbers" />
        <Stat label="Hidden leads" value={data.hidden.length} hint={data.canManage ? "Matched the list" : "Managers can see these"} />
        <Stat label="Opted out by link" value={optOuts} hint="From your cold emails" />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <DncList entries={data.entries} canManage={data.canManage} now={now} />
        </div>
        <div className="min-w-0 space-y-5">
          <OptOutLinks ready={data.optOutReady} problem={data.optOutProblem} />
          {data.canManage ? <DataRequests /> : null}
          {data.canManage ? <HiddenLeads data={data} now={now} /> : null}
        </div>
      </div>
      <RulesPanel />
    </div>
  );
}
