"use client";

import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  Copy,
  CopyCheck,
  Filter,
  Hourglass,
  Loader2,
  MousePointerClick,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { captureSignal, forceCapture, type CaptureInput } from "@/app/(portal)/capture/actions";
import { ScoreBadge } from "@/components/feed/score-badge";
import { copyText, Field, inputClass, TextInput } from "@/components/forms/fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CaptureData, CaptureOutcome, RecentCapture } from "@/lib/capture/types";
import { useNow } from "@/lib/feed/use-now";
import { timeAgo } from "@/lib/leads/format";
import { cn } from "@/lib/utils";

const EMPTY: CaptureInput = { url: "", title: "", text: "", author: "", icpSlug: "", note: "" };

/**
 * The bookmarklet: opens this page with the current tab's link, title and selected text filled in.
 * It only reads what the person is looking at and selected; it never fetches, clicks or logs in.
 */
function bookmarkletSource(origin: string): string {
  const js = `(function(){var s=String(window.getSelection()||'').slice(0,3000);var u='${origin}/capture?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title.slice(0,300))+'&text='+encodeURIComponent(s);window.open(u,'_blank');})();`;
  return `javascript:${js}`;
}

export function CaptureWorkspace({ data }: { data: CaptureData }) {
  const now = new Date(useNow(data.renderedAt));
  const [form, setForm] = useState<CaptureInput>({ ...EMPTY, ...data.prefill });
  const [outcome, setOutcome] = useState<CaptureOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (key: keyof CaptureInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await captureSignal(form);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setOutcome(r.outcome);
      if (r.outcome.status === "accepted" && !r.outcome.alreadyCaptured && !r.outcome.preview) toast.success("Saved as a new lead");
      if (!r.outcome.alreadyCaptured && !r.outcome.preview) setForm(EMPTY);
    });

  return (
    <div className="space-y-6">
      {data.mode === "demo" ? (
        <p className="rounded-xl bg-brand/5 p-3 text-[13px] text-muted-foreground ring-1 ring-brand/15" role="note">
          Demo mode: posts are checked with the keyword rules and nothing is saved. Connect Supabase to save real leads.
        </p>
      ) : !data.canProcess ? (
        <p className="rounded-xl bg-warm-soft p-3 text-[13px]" role="note">
          Captures are saved and checked on the next automatic run. Add <span className="font-mono">SUPABASE_SECRET_KEY</span> on the server to
          check them instantly.
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <form
          className="glass space-y-4 rounded-[20px] p-5"
          data-testid="capture-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Link to the post" htmlFor="cap-url">
            <TextInput
              id="cap-url"
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={form.url}
              onChange={set("url")}
              required
              autoFocus={!data.prefill.url}
            />
          </Field>
          <Field label="Title" htmlFor="cap-title" hint="Optional: the post's headline, if it has one.">
            <TextInput id="cap-title" value={form.title} onChange={set("title")} maxLength={300} />
          </Field>
          <Field label="What the post says" htmlFor="cap-text" error={error}>
            <textarea
              id="cap-text"
              className={cn(inputClass, "h-40 resize-y py-2.5 leading-relaxed")}
              placeholder="Paste the post text. Tip: select it on the page and use the bookmarklet."
              value={form.text}
              onChange={set("text")}
              maxLength={8000}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Who posted it" htmlFor="cap-author" hint="Business or person, optional.">
              <TextInput id="cap-author" value={form.author} onChange={set("author")} maxLength={120} />
            </Field>
            <Field label="Which ICP" htmlFor="cap-icp" hint="Leave on auto unless you're sure.">
              <select id="cap-icp" className={inputClass} value={form.icpSlug} onChange={set("icpSlug")}>
                <option value="">Auto-detect</option>
                {data.icps.map((icp) => (
                  <option key={icp.slug} value={icp.slug}>
                    {icp.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Note for the team" htmlFor="cap-note" hint="Optional, e.g. where you found it.">
            <TextInput id="cap-note" value={form.note} onChange={set("note")} maxLength={500} />
          </Field>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {form.url || form.text ? (
              <Button type="button" variant="ghost" onClick={() => (setForm(EMPTY), setOutcome(null), setError(null))}>
                Clear
              </Button>
            ) : null}
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {pending ? "Checking…" : data.mode === "demo" ? "Check post" : "Check & save"}
            </Button>
          </div>
        </form>

        <div className="space-y-4">
          {outcome ? <OutcomeCard outcome={outcome} onChange={setOutcome} /> : <HowItWorks />}
          <BookmarkletCard />
        </div>
      </div>

      <RecentCaptures items={data.recent} now={now} />
    </div>
  );
}

function HowItWorks() {
  return (
    <div className="glass space-y-3 rounded-[20px] p-5">
      <h2 className="flex items-center gap-2 font-semibold">
        <Sparkles className="size-4 text-brand" /> What happens when you save
      </h2>
      <ol className="list-decimal space-y-1.5 pl-5 text-[13.5px] text-muted-foreground">
        <li>Duplicate check: the same link or a near-identical post is caught.</li>
        <li>AI reads the post: is this a business that needs leads, ads or an agency? Which ICP?</li>
        <li>Good fits become a scored lead in the Live Feed for the whole team.</li>
      </ol>
      <p className="flex items-start gap-2 rounded-xl bg-muted/50 p-3 text-[12.5px] text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
        Only capture public business posts. Don&apos;t paste private messages, private groups or anyone&apos;s personal details.
      </p>
    </div>
  );
}

function OutcomeCard({ outcome, onChange }: { outcome: CaptureOutcome; onChange: (o: CaptureOutcome) => void }) {
  const [forcing, start] = useTransition();
  const tone =
    outcome.status === "accepted"
      ? { icon: <CheckCircle2 className="size-5" />, box: "bg-success/10 text-success", title: outcome.alreadyCaptured ? "Already a lead" : outcome.preview ? "This would be a lead" : "New lead saved" }
      : outcome.status === "rejected"
        ? { icon: <Filter className="size-5" />, box: "bg-warm-soft text-warm", title: outcome.preview ? "This would be filtered out" : "Filtered out" }
        : outcome.status === "duplicate"
          ? { icon: <CopyCheck className="size-5" />, box: "bg-brand/10 text-brand", title: "Already in the portal" }
          : outcome.status === "error"
            ? { icon: <AlertTriangle className="size-5" />, box: "bg-hot-soft text-hot", title: "Couldn't check it yet" }
            : { icon: <Hourglass className="size-5" />, box: "bg-muted text-muted-foreground", title: "Saved, checking soon" };

  return (
    <div className="glass space-y-3 rounded-[20px] p-5" data-testid="capture-outcome" data-status={outcome.status} aria-live="polite">
      <div className="flex items-center gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tone.box)}>{tone.icon}</span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{tone.title}</h2>
          <p className="text-[12.5px] text-muted-foreground">
            {outcome.alreadyCaptured
              ? "This link was captured before."
              : outcome.preview
                ? "Preview with keyword rules (demo)"
                : outcome.engine === "ai"
                  ? "Checked by AI"
                  : outcome.engine === "rules"
                    ? "Checked with keyword rules"
                    : outcome.status === "pending"
                      ? "It will be checked on the next automatic run."
                      : null}
          </p>
        </div>
        {outcome.score !== null && outcome.tier ? <ScoreBadge score={outcome.score} tier={outcome.tier} /> : null}
      </div>

      {outcome.icpName || outcome.companyName ? (
        <div className="flex flex-wrap gap-1.5">
          {outcome.icpName ? <Badge variant="brand">{outcome.icpName}</Badge> : null}
          {outcome.companyName ? <Badge variant="outline">{outcome.companyName}</Badge> : null}
        </div>
      ) : null}
      {outcome.summary ? <p className="text-[13.5px]">{outcome.summary}</p> : null}
      {outcome.reason && outcome.status !== "accepted" ? (
        <p className="rounded-xl bg-muted/50 p-3 text-[13px] text-muted-foreground">
          <span className="font-medium text-foreground">Why: </span>
          {outcome.reason}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        {outcome.leadId && !outcome.preview ? (
          <Button asChild size="sm" variant="secondary">
            <Link href="/">
              Open Live Feed <ArrowUpRight />
            </Link>
          </Button>
        ) : null}
        {outcome.canForce && outcome.signalId ? (
          <Button
            size="sm"
            variant="primary"
            disabled={forcing}
            onClick={() =>
              start(async () => {
                const r = await forceCapture({ signalId: outcome.signalId! });
                if (!r.ok) toast.error(r.error);
                else {
                  onChange(r.outcome);
                  if (r.outcome.status === "accepted") toast.success("Saved as a lead");
                }
              })
            }
          >
            {forcing ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Save as lead anyway
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function BookmarkletCard() {
  const ref = useRef<HTMLAnchorElement>(null);
  const [source, setSource] = useState("");

  // React refuses javascript: URLs in href, so the bookmarklet link is set directly on the element.
  useEffect(() => {
    const code = bookmarkletSource(window.location.origin);
    ref.current?.setAttribute("href", code);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSource(code);
  }, []);

  return (
    <div className="glass space-y-3 rounded-[20px] p-5" data-testid="bookmarklet-card">
      <h2 className="flex items-center gap-2 font-semibold">
        <Bookmark className="size-4 text-brand" /> One-click capture
      </h2>
      <ol className="list-decimal space-y-1.5 pl-5 text-[13.5px] text-muted-foreground">
        <li>
          Show your bookmarks bar (<span className="font-mono text-[12px]">Ctrl/⌘ + Shift + B</span>).
        </li>
        <li>Drag the button below onto the bar.</li>
        <li>On any public post, select its text and click the bookmark. This page opens, already filled in.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <a
          ref={ref}
          data-testid="bookmarklet"
          className="bg-gradient-brand inline-flex h-9 cursor-grab items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white shadow-sm active:cursor-grabbing"
          onClick={(e) => {
            e.preventDefault();
            toast("Drag this button to your bookmarks bar", { icon: <MousePointerClick className="size-4" /> });
          }}
          draggable
        >
          <Bookmark className="size-3.5" /> Save to Madvert
        </a>
        <Button size="sm" variant="ghost" type="button" disabled={!source} onClick={() => copyText(source, "Bookmarklet code copied")}>
          <Copy /> Copy code
        </Button>
      </div>
      <p className="text-[12px] text-subtle-foreground">
        It only sends the link, title and the text you selected. It doesn&apos;t read anything else, click, or log in anywhere.
      </p>
    </div>
  );
}

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  accepted: { label: "Lead", className: "bg-success/10 text-success" },
  rejected: { label: "Filtered out", className: "bg-warm-soft text-warm" },
  duplicate: { label: "Duplicate", className: "bg-brand/10 text-brand" },
  error: { label: "Retrying", className: "bg-hot-soft text-hot" },
  pending: { label: "Waiting", className: "bg-muted text-muted-foreground" },
  processing: { label: "Checking", className: "bg-muted text-muted-foreground" },
};

function RecentCaptures({ items, now }: { items: RecentCapture[]; now: Date }) {
  return (
    <section className="space-y-3">
      <h2 className="text-[15px] font-semibold">Recent captures by the team</h2>
      {items.length === 0 ? (
        <p className="glass rounded-[18px] p-5 text-[13.5px] text-muted-foreground">Nothing captured yet. Paste a post above to start.</p>
      ) : (
        <ul className="glass divide-y divide-border/70 overflow-hidden rounded-[18px]" data-testid="recent-captures">
          {items.map((item) => {
            const status = STATUS_LABEL[item.status] ?? STATUS_LABEL.pending;
            let host = "";
            try {
              host = new URL(item.url).host.replace(/^www\./, "");
            } catch {
              host = item.url;
            }
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-medium", status.className)}>{status.label}</span>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="min-w-0 flex-1 truncate text-[13.5px] font-medium hover:underline"
                >
                  {item.title || host}
                </a>
                {item.score !== null && item.tier ? <ScoreBadge score={item.score} tier={item.tier} /> : null}
                <span className="text-[12px] whitespace-nowrap text-muted-foreground">
                  {item.capturedBy ? `${item.capturedBy} · ` : ""}
                  {timeAgo(item.createdAt, now)}
                </span>
                {item.reason && item.status !== "accepted" ? (
                  <p className="basis-full truncate text-[12px] text-muted-foreground">{item.reason}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
