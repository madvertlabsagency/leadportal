"use client";

import { Copy, PenLine, RefreshCw, Save, Send, Sparkles, Wand2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { generateDrafts, reviewMessage, saveDraft } from "@/app/(portal)/leads/actions";
import { TextInput, copyText } from "@/components/forms/fields";
import { ComplianceNote } from "@/components/outreach/compliance-note";
import { ChoicePills, Panel, Textarea } from "@/components/outreach/controls";
import { PlatformIcon } from "@/components/outreach/platform";
import { ReviewCard, ScoreChip } from "@/components/outreach/review-card";
import { useAction } from "@/components/outreach/use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DRAFT_CHANNEL_INFO, TONES, TONE_LABELS, type DraftChannel, type Tone } from "@/lib/outreach/schemas";
import type { DraftItem, MessageReview } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { useLead } from "./lead-context";

const GROUPS = [
  { key: "linkedin", label: "LinkedIn", channels: ["linkedin_note", "linkedin_followup_1", "linkedin_followup_2", "linkedin_followup_3"] },
  { key: "email", label: "Email", channels: ["email", "email_followup_1", "email_followup_2"] },
  { key: "whatsapp", label: "WhatsApp", channels: ["whatsapp"] },
  { key: "phone", label: "Call", channels: ["call_opener"] },
] as const satisfies readonly { key: "linkedin" | "email" | "whatsapp" | "phone"; label: string; channels: readonly DraftChannel[] }[];
type GroupKey = (typeof GROUPS)[number]["key"];

function isTone(value: string): value is Tone {
  return (TONES as readonly string[]).includes(value);
}

export function DraftsPanel() {
  const { detail } = useLead();
  const drafts = detail.drafts;
  const initialTone = drafts[0] && isTone(drafts[0].tone) ? drafts[0].tone : "friendly";
  const [tone, setTone] = useState<Tone>(initialTone);
  const [group, setGroup] = useState<GroupKey>(detail.lead.lastOutreachPlatform === "email" ? "email" : "linkedin");
  const [pending, run] = useAction();
  const byChannel = new Map(drafts.map((d) => [d.channel, d]));
  const active = GROUPS.find((g) => g.key === group)!;
  const model = drafts.find((d) => d.model)?.model ?? null;

  function generate() {
    run(() => generateDrafts({ leadId: detail.lead.id, tone }));
  }

  return (
    <Panel
      id="drafts"
      title="Outreach drafts"
      icon={<PenLine />}
      description="Ready-to-send messages that mention what they posted, without sounding like we watch them. Edit anything."
    >
      <div className="flex flex-wrap items-center gap-2">
        <ChoicePills
          label="Tone"
          size="sm"
          value={tone}
          onChange={setTone}
          options={TONES.map((t) => ({ value: t, label: TONE_LABELS[t] }))}
        />
        <Button size="sm" variant={drafts.length ? "secondary" : "primary"} onClick={generate} disabled={pending || !detail.canWork} className="ml-auto">
          {drafts.length ? <RefreshCw className={cn(pending && "animate-spin")} /> : <Sparkles />}
          {pending ? "Writing…" : drafts.length ? "Regenerate" : "Write drafts"}
        </Button>
      </div>
      <p className="mt-2 text-[12px] text-subtle-foreground">
        {detail.aiAvailable
          ? `Written by AI${model ? ` (${model})` : ""} from the lead's signal, ICP and your brand voice. Costs about a cent per set.`
          : (detail.aiNote ?? "Using the built-in templates.")}
      </p>

      {drafts.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-dashed border-border bg-white/60 p-5 text-center text-[13px] text-muted-foreground">
          One click writes a LinkedIn connection note (under 300 characters), 3 LinkedIn follow-ups, a cold email with 2 follow-ups, a WhatsApp message and a
          call opener for this lead.
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <ChoicePills
            label="Channel"
            value={group}
            onChange={setGroup}
            options={GROUPS.map((g) => ({
              value: g.key,
              label: (
                <>
                  <PlatformIcon platform={g.key} colored={g.key !== group} className={g.key === group ? "text-white" : undefined} />
                  {g.label}
                </>
              ),
            }))}
          />
          <div className="space-y-3">
            {active.channels.map((channel) => {
              const draft = byChannel.get(channel);
              return draft ? <DraftEditor key={`${draft.id}-${draft.updatedAt}`} draft={draft} /> : null;
            })}
          </div>
          <ComplianceNote platform={active.key} />
        </div>
      )}
    </Panel>
  );
}

function DraftEditor({ draft }: { draft: DraftItem }) {
  const { detail, openLog } = useLead();
  const info = DRAFT_CHANNEL_INFO[draft.channel];
  const [subject, setSubject] = useState(draft.subject ?? "");
  const [body, setBody] = useState(draft.body);
  const [review, setReview] = useState<MessageReview | null>(null);
  const [reviewing, startReview] = useTransition();
  const [saving, run] = useAction();
  const dirty = body !== draft.body || (draft.subject ?? "") !== subject;
  const over = info.maxChars !== undefined && body.length > info.maxChars;
  const isEmail = info.platform === "email";

  function check() {
    startReview(async () => {
      const result = await reviewMessage({
        message: body,
        subject: isEmail ? subject || undefined : undefined,
        platform: info.platform,
        step: info.step,
        leadId: detail.lead.id,
      });
      if (!result.ok) toast.error(result.error);
      else {
        setReview(result.data ?? null);
        if (result.message) toast.info(result.message);
      }
    });
  }

  return (
    <article className="rounded-2xl bg-white p-3.5 ring-1 ring-border" data-testid="draft" data-channel={draft.channel}>
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-[13.5px] font-semibold">{info.label}</h3>
        {draft.isEdited ? <Badge variant="outline">edited</Badge> : null}
        {review ? <ScoreChip score={review.score} /> : null}
        <span className={cn("ml-auto text-[12px] tabular-nums text-subtle-foreground", over && "font-semibold text-hot")}>
          {body.length}
          {info.maxChars ? ` / ${info.maxChars}` : ""} characters
        </span>
      </header>
      {isEmail && draft.channel === "email" ? (
        <TextInput aria-label={`${info.label} subject`} value={subject} onChange={(e) => setSubject(e.target.value)} className="mb-2" placeholder="Subject" />
      ) : null}
      <Textarea
        aria-label={info.label}
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          setReview(null);
        }}
        rows={draft.channel === "linkedin_note" || draft.channel === "whatsapp" ? 4 : 6}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => copyText(isEmail && subject ? `Subject: ${subject}\n\n${body}` : body, "Draft copied")}>
          <Copy /> Copy
        </Button>
        {dirty ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={saving}
            onClick={() => run(() => saveDraft({ id: draft.id, subject: subject || undefined, body }))}
          >
            <Save /> Save edits
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={check} disabled={reviewing}>
          <Wand2 className="text-brand" /> {reviewing ? "Checking…" : "Score it"}
        </Button>
        {detail.canWork ? (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() =>
              openLog({
                platform: info.platform,
                action: draft.channel === "linkedin_note" ? "connection_request" : info.platform === "phone" ? "call" : "message",
                message: body,
                subject: isEmail ? subject : undefined,
                aiScore: review?.score ?? null,
              })
            }
          >
            <Send /> I sent this
          </Button>
        ) : null}
      </div>
      {review ? (
        <ReviewCard
          className="mt-3"
          review={review}
          onUseImproved={(improved, improvedSubject) => {
            setBody(improved);
            if (improvedSubject) setSubject(improvedSubject);
            setReview(null);
          }}
        />
      ) : null}
    </article>
  );
}
