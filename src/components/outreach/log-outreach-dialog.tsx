"use client";

import { BellRing, CalendarClock, Send, Sparkles } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { logOutreach, reviewMessage } from "@/app/(portal)/leads/actions";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  ACTION_LABELS,
  DAILY_LIMIT_LABELS,
  PLATFORMS,
  PLATFORM_LABELS,
  dailyLimitKey,
  defaultAction,
  stepLabel,
  type OutreachAction,
  type Platform,
} from "@/lib/outreach/constants";
import { isLastCheck, nextFollowUpDue } from "@/lib/outreach/follow-up";
import { fillTemplate } from "@/lib/outreach/review-rules";
import type { DailyUsage, MessageReview, OutreachSettings, PersonCard, TemplateItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { ComplianceNote } from "./compliance-note";
import { ChoicePills, Select, Textarea } from "./controls";
import { PlatformIcon } from "./platform";
import { ReviewCard, ScoreChip } from "./review-card";
import { useAction } from "./use-action";

const DAY = 86_400_000;

/** The lead being messaged, as much as the dialog needs. */
export type OutreachTarget = {
  leadId: string;
  title: string;
  companyName: string | null;
  personName: string | null;
  personRole: string | null;
  city: string | null;
  summary: string | null;
  firstTouchAt: string | null;
  outreachCount: number;
  lastPlatform: Platform | null;
};

export type OutreachPrefill = {
  platform?: Platform;
  action?: OutreachAction;
  subject?: string | null;
  message?: string;
  contactId?: string;
  aiScore?: number | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: OutreachTarget;
  people?: PersonCard[];
  templates?: TemplateItem[];
  settings: OutreachSettings;
  usageToday: DailyUsage;
  aiAvailable?: boolean;
  prefill?: OutreachPrefill;
  onLogged?: () => void;
};

export function LogOutreachDialog(props: Props) {
  const step = props.target.outreachCount + 1;
  return (
    <Modal
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={step === 1 ? "Log outreach" : `Log ${stepLabel(step).toLowerCase()}`}
      description={
        <>
          Record a message you sent to <span className="font-medium text-foreground">{props.target.title}</span>, in the portal or
          directly on LinkedIn, email or WhatsApp. We&apos;ll remind you to follow up if they don&apos;t reply.
        </>
      }
      icon={<Send />}
      className="max-w-2xl"
    >
      <LogOutreachForm {...props} step={step} />
    </Modal>
  );
}

function nowLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function LogOutreachForm({ target, people = [], templates = [], settings, usageToday, prefill, onOpenChange, onLogged, step }: Props & { step: number }) {
  const defaultPerson = people.find((p) => p.id === prefill?.contactId) ?? people.find((p) => p.isPrimary) ?? people[0] ?? null;
  const [platform, setPlatform] = useState<Platform>(prefill?.platform ?? target.lastPlatform ?? "linkedin");
  const [action, setAction] = useState<OutreachAction>(prefill?.action ?? defaultAction(prefill?.platform ?? target.lastPlatform ?? "linkedin"));
  const [contactId, setContactId] = useState<string>(defaultPerson?.id ?? "other");
  const [recipientName, setRecipientName] = useState(defaultPerson ? "" : (target.personName ?? ""));
  const [recipientRole, setRecipientRole] = useState(defaultPerson ? "" : (target.personRole ?? ""));
  const [subject, setSubject] = useState(prefill?.subject ?? "");
  const [message, setMessage] = useState(prefill?.message ?? "");
  const [when, setWhen] = useState<"now" | "earlier">("now");
  const [sentAt, setSentAt] = useState(nowLocal);
  const [followUp, setFollowUp] = useState<"schedule" | "custom" | "none">("schedule");
  const [customDays, setCustomDays] = useState("3");
  const [templateId, setTemplateId] = useState("");
  const [aiScore, setAiScore] = useState<number | null>(prefill?.aiScore ?? null);
  const [review, setReview] = useState<MessageReview | null>(null);
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [reviewing, startReview] = useTransition();
  const [pending, run] = useAction();

  const person = people.find((p) => p.id === contactId) ?? null;
  const limitKey = dailyLimitKey(platform, action);
  const used = limitKey ? usageToday[limitKey] : 0;
  const limit = limitKey ? settings.dailyLimits[limitKey] : 0;
  const atLimit = limitKey !== null && limit > 0 && used >= limit;
  const noteLimit = platform === "linkedin" && action === "connection_request" ? 300 : null;
  const tooLong = noteLimit !== null && message.length > noteLimit;
  const platformTemplates = templates.filter((t) => t.platform === platform);

  const reminder = useMemo(() => {
    const sent = when === "now" ? new Date() : new Date(sentAt);
    if (Number.isNaN(sent.getTime())) return null;
    if (followUp === "none") return { text: "No reminder. Follow-ups for this lead stop until you log the next message.", date: null };
    if (followUp === "custom") {
      const days = Number(customDays);
      if (!Number.isInteger(days) || days < 1) return null;
      return { text: `Remind me in ${days} day${days === 1 ? "" : "s"} if they don't reply`, date: new Date(sent.getTime() + days * DAY) };
    }
    const first = target.firstTouchAt ? new Date(target.firstTouchAt) : sent;
    const due = nextFollowUpDue(first < sent ? first : sent, sent, step, settings.followUpDays);
    if (!due) return { text: "This was the last follow-up in your schedule. No more automatic reminders.", date: null };
    const last = isLastCheck(step, settings.followUpDays);
    return {
      text: last ? "One last check if they still haven't replied" : `Follow-up ${step} reminder if they don't reply`,
      date: due,
    };
  }, [when, sentAt, followUp, customDays, target.firstTouchAt, step, settings.followUpDays]);

  function choosePlatform(next: Platform) {
    setPlatform(next);
    setAction(next === "linkedin" && step === 1 ? "connection_request" : defaultAction(next));
    setTemplateId("");
    setReview(null);
  }

  function applyTemplate(id: string) {
    setTemplateId(id);
    const template = templates.find((t) => t.id === id);
    if (!template) return;
    const facts = {
      personName: person?.name ?? (recipientName || target.personName),
      companyName: target.companyName,
      problem: target.summary,
      city: target.city,
      role: person?.role ?? (recipientRole || target.personRole),
    };
    setMessage(fillTemplate(template.body, facts));
    if (template.subject) setSubject(fillTemplate(template.subject, facts));
    setAiScore(template.reviewScore);
    setReview(null);
  }

  function check() {
    if (message.trim().length < 10) {
      toast.error("Write or paste the message first (at least a sentence).");
      return;
    }
    startReview(async () => {
      const result = await reviewMessage({ message, subject: subject || undefined, platform, step, leadId: target.leadId });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setReview(result.data ?? null);
      setReviewNote(result.message ?? null);
      setAiScore(result.data?.score ?? null);
    });
  }

  function submit() {
    const days = followUp === "schedule" ? null : followUp === "none" ? 0 : Number(customDays);
    run(
      () =>
        logOutreach({
          leadId: target.leadId,
          platform,
          action,
          message: message || undefined,
          subject: platform === "email" ? subject || undefined : undefined,
          contactId: person?.id,
          recipientName: person ? undefined : recipientName || undefined,
          recipientRole: person ? undefined : recipientRole || undefined,
          sentAt: when === "now" ? undefined : sentAt,
          followUpDays: days,
          templateId: templateId || undefined,
          aiScore,
        }),
      {
        onSuccess: () => {
          onOpenChange(false);
          onLogged?.();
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
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium">Where did you send it?</p>
        <ChoicePills
          label="Platform"
          value={platform}
          onChange={choosePlatform}
          options={PLATFORMS.map((p) => ({
            value: p,
            label: (
              <>
                <PlatformIcon platform={p} colored={p !== platform} className={p === platform ? "text-white" : undefined} />
                {PLATFORM_LABELS[p]}
              </>
            ),
          }))}
        />
      </div>

      {platform === "linkedin" ? (
        <ChoicePills
          label="LinkedIn action"
          size="sm"
          value={action}
          onChange={setAction}
          options={(["connection_request", "message"] as const).map((a) => ({
            value: a,
            label: a === "connection_request" ? "Connection request (with note)" : "Message / InMail",
          }))}
        />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {people.length > 0 ? (
          <Field label="Who did you contact?" htmlFor="log-person">
            <Select id="log-person" value={contactId} onChange={(e) => setContactId(e.target.value)}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.role ? ` · ${p.role}` : ""}
                </option>
              ))}
              <option value="other">Someone else…</option>
            </Select>
          </Field>
        ) : null}
        {!person ? (
          <>
            <Field label="Their name" htmlFor="log-name">
              <TextInput id="log-name" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} placeholder="e.g. Dana Reyes" maxLength={120} />
            </Field>
            <Field label="Their role" htmlFor="log-role">
              <TextInput id="log-role" value={recipientRole} onChange={(e) => setRecipientRole(e.target.value)} placeholder="e.g. Founder" maxLength={120} />
            </Field>
          </>
        ) : null}
        <Field label={`Step · ${stepLabel(step)}`} htmlFor="log-template" hint={platformTemplates.length === 0 ? "No saved templates for this platform yet." : undefined}>
          <Select id="log-template" value={templateId} onChange={(e) => applyTemplate(e.target.value)} disabled={platformTemplates.length === 0}>
            <option value="">{platformTemplates.length ? "Start from a template (optional)" : "No templates"}</option>
            {platformTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.reviewScore !== null ? ` · score ${t.reviewScore}` : ""}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {platform === "email" ? (
        <Field label="Subject" htmlFor="log-subject">
          <TextInput id="log-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} placeholder="Subject line" />
        </Field>
      ) : null}

      <Field
        label={action === "call" ? "Call notes (what you said)" : "What did you send? (optional, but it helps the team)"}
        htmlFor="log-message"
        error={tooLong ? `LinkedIn connection notes are limited to ${noteLimit} characters.` : null}
        hint={
          <span className="flex items-center justify-between gap-2">
            <span>Paste the message so teammates can see the conversation.</span>
            <span className={cn("tabular-nums", tooLong && "text-hot")}>
              {message.length}
              {noteLimit ? ` / ${noteLimit}` : ""}
            </span>
          </span>
        }
      >
        <Textarea
          id="log-message"
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            if (review) setReview(null);
          }}
          rows={5}
          maxLength={8000}
          placeholder={action === "call" ? "Spoke to their office manager, they asked for an email…" : "Hi Dana, saw your post about…"}
        />
      </Field>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={check} disabled={reviewing || message.trim().length < 10}>
          <Sparkles className="text-brand" /> {reviewing ? "Checking…" : "Check & score this message"}
        </Button>
        {aiScore !== null && !review ? <ScoreChip score={aiScore} /> : null}
        {reviewNote ? <span className="text-[12px] text-subtle-foreground">{reviewNote}</span> : null}
      </div>
      {review ? (
        <ReviewCard
          review={review}
          onUseImproved={(body, improvedSubject) => {
            setMessage(body);
            if (improvedSubject) setSubject(improvedSubject);
            setReview(null);
            setAiScore(null);
            toast.success("Suggested version added. Check it again if you like.");
          }}
        />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <CalendarClock className="size-3.5 text-muted-foreground" aria-hidden /> When did you send it?
          </p>
          <ChoicePills
            label="When"
            size="sm"
            value={when}
            onChange={setWhen}
            options={[
              { value: "now", label: "Just now" },
              { value: "earlier", label: "Earlier" },
            ]}
          />
          {when === "earlier" ? (
            <TextInput type="datetime-local" aria-label="Sent at" value={sentAt} max={nowLocal()} onChange={(e) => setSentAt(e.target.value)} />
          ) : null}
        </div>
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <BellRing className="size-3.5 text-muted-foreground" aria-hidden /> Follow-up reminder
          </p>
          <ChoicePills
            label="Follow-up reminder"
            size="sm"
            value={followUp}
            onChange={setFollowUp}
            options={[
              { value: "schedule", label: `Team schedule (day ${settings.followUpDays.join(" & ")})` },
              { value: "custom", label: "Custom" },
              { value: "none", label: "None" },
            ]}
          />
          {followUp === "custom" ? (
            <div className="flex items-center gap-2 text-[13px]">
              Remind me in
              <TextInput
                type="number"
                min={1}
                max={365}
                aria-label="Days until the reminder"
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
                className="h-8 w-20"
              />
              days
            </div>
          ) : null}
        </div>
      </div>

      {reminder ? (
        <p className="flex items-start gap-2 rounded-xl bg-brand/[0.06] px-3 py-2 text-[12.5px] text-foreground/85 ring-1 ring-inset ring-brand/15" data-testid="reminder-preview">
          <BellRing className="mt-px size-3.5 shrink-0 text-brand" aria-hidden />
          <span>
            {reminder.text}
            {reminder.date ? (
              <span className="font-semibold">
                {": "}
                {reminder.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
              </span>
            ) : null}
            .
          </span>
        </p>
      ) : null}

      {limitKey ? (
        <div className={cn("space-y-1 rounded-xl px-3 py-2 text-[12.5px] ring-1 ring-inset", atLimit ? "bg-warm-soft ring-warm/30" : "bg-white ring-border")}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              Your {DAILY_LIMIT_LABELS[limitKey]} today
            </span>
            <span className="tabular-nums">
              {used} / {limit}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", atLimit ? "bg-warm" : "bg-gradient-brand")}
              style={{ width: `${limit > 0 ? Math.min(100, (used / limit) * 100) : 0}%` }}
            />
          </div>
          {atLimit ? (
            <p className="text-[#9a5b00]">
              You&apos;ve reached today&apos;s limit. Sending more can get accounts restricted; consider waiting until tomorrow.
            </p>
          ) : null}
        </div>
      ) : null}

      <ComplianceNote platform={platform} />

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending || tooLong}>
          <Send /> {pending ? "Saving…" : `Log ${ACTION_LABELS[action].toLowerCase()} on ${PLATFORM_LABELS[platform]}`}
        </Button>
      </div>
    </form>
  );
}
