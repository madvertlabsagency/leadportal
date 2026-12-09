"use client";

import { Copy, MessagesSquare, Pencil, Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteTemplate, reviewMessage, saveTemplate } from "@/app/(portal)/leads/actions";
import { Field, TextInput, copyText } from "@/components/forms/fields";
import { ComplianceNote } from "@/components/outreach/compliance-note";
import { Panel, Select, Textarea } from "@/components/outreach/controls";
import { PlatformChip } from "@/components/outreach/platform";
import { ReviewCard, ScoreRing } from "@/components/outreach/review-card";
import { useAction } from "@/components/outreach/use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { IcpSummary } from "@/lib/leads/types";
import type { TemplatesData } from "@/lib/outreach/load";
import { PLATFORMS, PLATFORM_LABELS, stepLabel, type Platform } from "@/lib/outreach/constants";
import type { MessageReview, TemplateItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";

const PLACEHOLDERS = ["{first_name}", "{company}", "{their_problem}", "{city}", "{role}"];

export function TemplatesBoard({ data }: { data: TemplatesData }) {
  const [editing, setEditing] = useState<TemplateItem | "new" | null>(null);
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const list = data.templates.filter((t) => platform === "all" || t.platform === platform);
  const platformsInUse = PLATFORMS.filter((p) => data.templates.some((t) => t.platform === p));

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <Panel
          title="Your templates"
          icon={<MessagesSquare />}
          description="Reusable messages with placeholders. Scored 0–100 for how well they fit your business and ICPs."
          actions={
            <Button size="sm" variant="primary" onClick={() => setEditing("new")}>
              <Plus /> New template
            </Button>
          }
        >
          {platformsInUse.length > 1 ? (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(["all", ...platformsInUse] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={cn(
                    "h-7 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset",
                    platform === p ? "bg-ink text-white ring-ink" : "bg-white ring-border hover:bg-muted/60",
                  )}
                >
                  {p === "all" ? "All" : PLATFORM_LABELS[p]}
                </button>
              ))}
            </div>
          ) : null}
          {list.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-white/60 p-6 text-center">
              <p className="text-[14px] font-medium">No templates yet</p>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted-foreground">
                Save the messages that work, like your LinkedIn connection note or first email, and the whole team can reuse them.
              </p>
              <Button className="mt-3" size="sm" variant="primary" onClick={() => setEditing("new")}>
                <Plus /> Create your first template
              </Button>
            </div>
          ) : (
            <ul className="space-y-3" data-testid="templates-list">
              {list.map((t) => (
                <TemplateCard key={t.id} template={t} onEdit={() => setEditing(t)} aiAvailable={data.aiAvailable} />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="space-y-4 lg:sticky lg:top-6">
        <QuickChecker icps={data.icps} aiAvailable={data.aiAvailable} aiNote={data.aiNote} />
      </div>

      <Modal
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing && editing !== "new" ? "Edit template" : "New template"}
        description="Use placeholders and the portal fills them in for each lead."
        icon={<MessagesSquare />}
        className="max-w-2xl"
      >
        {editing ? <TemplateForm template={editing === "new" ? null : editing} icps={data.icps} onDone={() => setEditing(null)} /> : null}
      </Modal>
    </div>
  );
}

function TemplateCard({ template, onEdit, aiAvailable }: { template: TemplateItem; onEdit: () => void; aiAvailable: boolean }) {
  const [open, setOpen] = useState(false);
  const [scoring, startScoring] = useTransition();
  const [pending, run] = useAction();
  const review = template.review;

  function score() {
    startScoring(async () => {
      const result = await reviewMessage({
        message: template.body,
        subject: template.subject ?? undefined,
        platform: template.platform,
        step: template.step,
        icpId: template.icp?.id,
        templateId: template.id,
      });
      if (!result.ok) toast.error(result.error);
      else {
        toast.success(`Scored ${result.data?.score}/100`, { description: result.message ?? result.data?.verdict });
        setOpen(true);
      }
    });
  }

  return (
    <li className="rounded-2xl bg-white p-3.5 ring-1 ring-border" data-testid="template-card">
      <div className="flex items-start gap-3">
        {template.reviewScore !== null ? (
          <ScoreRing score={template.reviewScore} size={44} />
        ) : (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-[10.5px] font-medium text-subtle-foreground">
            No score
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold">{template.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted-foreground">
            <PlatformChip platform={template.platform} />
            <span>{stepLabel(template.step)}</span>
            {template.icp ? (
              <Badge variant="outline" className="gap-1.5">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: template.icp.color }} aria-hidden />
                {template.icp.name}
              </Badge>
            ) : null}
            {template.uses > 0 ? <span>used {template.uses}×</span> : null}
            {template.createdBy ? <span>by {template.createdBy.name}</span> : null}
          </p>
        </div>
      </div>
      {template.subject ? <p className="mt-2.5 text-[13px] font-medium">Subject: {template.subject}</p> : null}
      <p className={cn("mt-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground/90", !open && "line-clamp-3")}>{template.body}</p>
      {review && open ? <ReviewCard className="mt-3" review={review} /> : null}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" onClick={score} disabled={scoring}>
          <Sparkles className="text-brand" /> {scoring ? "Scoring…" : review ? "Re-score" : aiAvailable ? "Score with AI" : "Score it"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>
          {open ? "Collapse" : review ? "Show score details" : "Show all"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => copyText(template.body, "Template copied")}>
          <Copy /> Copy
        </Button>
        {template.canEdit ? (
          <>
            <Button size="sm" variant="ghost" onClick={onEdit}>
              <Pencil /> Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="hover:text-hot"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Delete “${template.name}”?`)) run(() => deleteTemplate({ id: template.id }));
              }}
            >
              <Trash2 /> Delete
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

function TemplateForm({ template, icps, onDone }: { template: TemplateItem | null; icps: IcpSummary[]; onDone: () => void }) {
  const [name, setName] = useState(template?.name ?? "");
  const [platform, setPlatform] = useState<Platform>(template?.platform ?? "linkedin");
  const [step, setStep] = useState(String(template?.step ?? 1));
  const [icpId, setIcpId] = useState(template?.icp?.id ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [pending, run] = useAction();
  const limit = platform === "linkedin" && step === "1" ? 300 : null;

  function insert(token: string) {
    setBody((b) => (b.endsWith(" ") || b === "" ? b : `${b} `) + token);
  }

  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveTemplate({
              id: template?.id,
              name,
              platform,
              step: Number(step),
              icpId: icpId || null,
              subject: platform === "email" ? subject || undefined : undefined,
              body,
            }),
          { onSuccess: onDone },
        );
      }}
    >
      <Field label="Name" htmlFor="tpl-name">
        <TextInput id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Real estate · LinkedIn note" maxLength={120} required autoFocus />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Platform" htmlFor="tpl-platform">
          <Select id="tpl-platform" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Step" htmlFor="tpl-step">
          <Select id="tpl-step" value={step} onChange={(e) => setStep(e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {stepLabel(n)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="For which ICP?" htmlFor="tpl-icp">
          <Select id="tpl-icp" value={icpId} onChange={(e) => setIcpId(e.target.value)}>
            <option value="">Any business</option>
            {icps.map((icp) => (
              <option key={icp.id} value={icp.id}>
                {icp.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {platform === "email" ? (
        <Field label="Subject" htmlFor="tpl-subject">
          <TextInput id="tpl-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Quick idea for {company}" maxLength={300} />
        </Field>
      ) : null}
      <Field
        label="Message"
        htmlFor="tpl-body"
        error={limit && body.length > limit ? `LinkedIn connection notes are limited to ${limit} characters (placeholders get longer when filled in).` : null}
        hint={
          <span className="flex flex-wrap items-center gap-1.5">
            Insert:
            {PLACEHOLDERS.map((p) => (
              <button key={p} type="button" onClick={() => insert(p)} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11.5px] text-foreground/80 hover:bg-brand/10 hover:text-brand">
                {p}
              </button>
            ))}
            <span className="ml-auto tabular-nums">
              {body.length}
              {limit ? ` / ${limit}` : ""}
            </span>
          </span>
        }
      >
        <Textarea
          id="tpl-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={7}
          maxLength={5000}
          placeholder={"Hi {first_name}, saw your post about {their_problem}. We help {city} businesses like {company}…"}
        />
      </Field>
      {template?.review ? <p className="text-[12px] text-subtle-foreground">Saving changes clears the old score; score it again after saving.</p> : null}
      <ComplianceNote platform={platform} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending || !name.trim() || body.trim().length < 10}>
          {pending ? "Saving…" : "Save template"}
        </Button>
      </div>
    </form>
  );
}

/** Paste any message (one you wrote, or one a teammate wants to send) and get a score for your business. */
function QuickChecker({ icps, aiAvailable, aiNote }: { icps: IcpSummary[]; aiAvailable: boolean; aiNote: string | null }) {
  const [message, setMessage] = useState("");
  const [subject, setSubject] = useState("");
  const [platform, setPlatform] = useState<Platform>("linkedin");
  const [step, setStep] = useState("1");
  const [icpId, setIcpId] = useState(icps[0]?.id ?? "");
  const [review, setReview] = useState<MessageReview | null>(null);
  const [pending, start] = useTransition();

  return (
    <Panel
      title="Check a message"
      icon={<Wand2 />}
      description={aiAvailable ? "AI scores it against your ICP, brand voice and outreach rules." : (aiNote ?? "Scored with the built-in rules.")}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const result = await reviewMessage({
              message,
              subject: platform === "email" ? subject || undefined : undefined,
              platform,
              step: Number(step),
              icpId: icpId || undefined,
            });
            if (!result.ok) toast.error(result.error);
            else setReview(result.data ?? null);
          });
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <Select aria-label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABELS[p]}
              </option>
            ))}
          </Select>
          <Select aria-label="Step" value={step} onChange={(e) => setStep(e.target.value)}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {stepLabel(n)}
              </option>
            ))}
          </Select>
        </div>
        {icps.length ? (
          <Select aria-label="ICP" value={icpId} onChange={(e) => setIcpId(e.target.value)}>
            <option value="">Any business</option>
            {icps.map((icp) => (
              <option key={icp.id} value={icp.id}>
                For: {icp.name}
              </option>
            ))}
          </Select>
        ) : null}
        {platform === "email" ? <TextInput aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" /> : null}
        <Textarea
          aria-label="Message to check"
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            setReview(null);
          }}
          rows={6}
          maxLength={5000}
          placeholder="Paste the message you want to send…"
        />
        <Button type="submit" variant="primary" className="w-full" disabled={pending || message.trim().length < 10}>
          <Sparkles /> {pending ? "Scoring…" : "Score this message"}
        </Button>
      </form>
      {review ? (
        <ReviewCard
          className="mt-3"
          review={review}
          onUseImproved={(body, improvedSubject) => {
            setMessage(body);
            if (improvedSubject) setSubject(improvedSubject);
            setReview(null);
          }}
        />
      ) : null}
    </Panel>
  );
}
