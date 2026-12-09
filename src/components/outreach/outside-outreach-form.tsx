"use client";

import { ArrowRight, BellRing, Building2, Sparkles, UserRound, UserRoundPlus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { addOutsideOutreach, reviewMessage } from "@/app/(portal)/leads/actions";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { countryName } from "@/lib/leads/format";
import type { IcpSummary } from "@/lib/leads/types";
import { PLATFORMS, PLATFORM_LABELS, defaultAction, type OutreachAction, type Platform } from "@/lib/outreach/constants";
import { fillTemplate } from "@/lib/outreach/review-rules";
import type { MessageReview, OutreachSettings, TemplateItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { ComplianceNote } from "./compliance-note";
import { Checkbox, ChoicePills, Select, Textarea } from "./controls";
import { PlatformIcon } from "./platform";
import { ReviewCard, ScoreChip } from "./review-card";
import { useAction } from "./use-action";

const COUNTRIES = ["AE", "SA", "QA", "KW", "BH", "OM", "EG", "PK", "IN", "GB", "US", "CA", "AU", "NZ", "IE", "DE", "NL", "SG", "ZA"];

function nowLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * For prospects the team finds and pitches directly (e.g. a founder on LinkedIn): who, which
 * company, where and what we sent. Creates the company, person and lead if they're new, logs
 * the message and schedules the "no reply" follow-up.
 */
export function OutsideOutreachForm({ icps, templates, settings }: { icps: IcpSummary[]; templates: TemplateItem[]; settings: OutreachSettings }) {
  const [personName, setPersonName] = useState("");
  const [personRole, setPersonRole] = useState("Founder");
  const [isDecisionMaker, setIsDecisionMaker] = useState(true);
  const [companyName, setCompanyName] = useState("");
  const [companyWebsite, setCompanyWebsite] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("AE");
  const [city, setCity] = useState("");
  const [icpId, setIcpId] = useState("");
  const [platform, setPlatform] = useState<Platform>("linkedin");
  const [action, setAction] = useState<OutreachAction>("connection_request");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  const [when, setWhen] = useState<"now" | "earlier">("now");
  const [sentAt, setSentAt] = useState(nowLocal);
  const [followUp, setFollowUp] = useState<"schedule" | "custom" | "none">("schedule");
  const [customDays, setCustomDays] = useState("3");
  const [templateId, setTemplateId] = useState("");
  const [aiScore, setAiScore] = useState<number | null>(null);
  const [review, setReview] = useState<MessageReview | null>(null);
  const [reviewing, startReview] = useTransition();
  const [pending, run] = useAction();
  const [lastLead, setLastLead] = useState<{ id: string; name: string } | null>(null);

  const platformTemplates = templates.filter((t) => t.platform === platform);
  const noteLimit = platform === "linkedin" && action === "connection_request" ? 300 : null;
  const tooLong = noteLimit !== null && message.length > noteLimit;
  const firstDays = settings.followUpDays[0];
  const reminder = useMemo(() => {
    if (followUp === "none") return null;
    const sent = when === "now" ? new Date() : new Date(sentAt);
    if (Number.isNaN(sent.getTime())) return null;
    const days = followUp === "custom" ? Number(customDays) : firstDays;
    if (!Number.isInteger(days) || days < 1) return null;
    return new Date(sent.getTime() + days * 86_400_000);
  }, [followUp, when, sentAt, customDays, firstDays]);

  function choosePlatform(next: Platform) {
    setPlatform(next);
    setAction(next === "linkedin" ? "connection_request" : defaultAction(next));
    setTemplateId("");
    setReview(null);
  }

  function applyTemplate(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    const facts = { personName, companyName, city, role: personRole };
    setMessage(fillTemplate(t.body, facts));
    if (t.subject) setSubject(fillTemplate(t.subject, facts));
    setAiScore(t.reviewScore);
    setReview(null);
  }

  function reset() {
    setPersonName("");
    setPersonRole("Founder");
    setCompanyName("");
    setCompanyWebsite("");
    setLinkedinUrl("");
    setEmail("");
    setPhone("");
    setCity("");
    setSubject("");
    setMessage("");
    setNote("");
    setTemplateId("");
    setAiScore(null);
    setReview(null);
    setWhen("now");
  }

  function check() {
    startReview(async () => {
      const result = await reviewMessage({ message, subject: subject || undefined, platform, step: 1, icpId: icpId || undefined });
      if (!result.ok) toast.error(result.error);
      else {
        setReview(result.data ?? null);
        setAiScore(result.data?.score ?? null);
      }
    });
  }

  return (
    <form
      className="space-y-5"
      data-testid="outside-outreach-form"
      onSubmit={(e) => {
        e.preventDefault();
        const name = personName;
        run(
          () =>
            addOutsideOutreach({
              personName,
              personRole: personRole || undefined,
              isDecisionMaker,
              companyName,
              companyWebsite: companyWebsite || undefined,
              linkedinUrl: linkedinUrl || undefined,
              email: email || undefined,
              phone: phone || undefined,
              country: country || undefined,
              city: city || undefined,
              icpId: icpId || undefined,
              platform,
              action,
              message: message || undefined,
              subject: platform === "email" ? subject || undefined : undefined,
              sentAt: when === "now" ? undefined : sentAt,
              note: note || undefined,
              followUpDays: followUp === "schedule" ? null : followUp === "none" ? 0 : Number(customDays),
              templateId: templateId || undefined,
              aiScore,
            }),
          {
            onSuccess: (data) => {
              if (data?.leadId) setLastLead({ id: data.leadId, name });
              reset();
            },
          },
        );
      }}
    >
      {lastLead ? (
        <p className="flex flex-wrap items-center gap-2 rounded-xl bg-success/10 px-3 py-2 text-[13px] text-[#0c7a47]">
          Saved {lastLead.name}.
          <Link href={`/leads/${lastLead.id}`} className="inline-flex items-center gap-1 font-semibold hover:underline">
            Open the lead <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </p>
      ) : null}

      <fieldset className="space-y-3">
        <legend className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
          <UserRound className="size-3.5" aria-hidden /> Who did you pitch?
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Their name" htmlFor="oo-name">
            <TextInput id="oo-name" required value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder="Dana Reyes" maxLength={120} />
          </Field>
          <Field label="Role" htmlFor="oo-role">
            <TextInput id="oo-role" value={personRole} onChange={(e) => setPersonRole(e.target.value)} placeholder="Founder, CEO, Marketing Manager…" maxLength={120} />
          </Field>
        </div>
        <Field label="LinkedIn profile link" htmlFor="oo-li" hint="Copy it from your browser's address bar, e.g. linkedin.com/in/dana-reyes">
          <TextInput id="oo-li" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…" inputMode="url" />
        </Field>
        <Checkbox id="oo-dm" checked={isDecisionMaker} onChange={setIsDecisionMaker} label="Decision maker" description="Founder, owner, CEO, MD or head of marketing/sales." />
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
          <Building2 className="size-3.5" aria-hidden /> Their company
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company" htmlFor="oo-company">
            <TextInput id="oo-company" required value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Pinnacle Gate Realty" maxLength={160} />
          </Field>
          <Field label="Website" htmlFor="oo-web" hint="Helps us match them if they're already in the portal.">
            <TextInput id="oo-web" value={companyWebsite} onChange={(e) => setCompanyWebsite(e.target.value)} placeholder="pinnaclegate.ae" inputMode="url" />
          </Field>
          <Field label="Country" htmlFor="oo-country">
            <Select id="oo-country" value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">Not sure</option>
              {COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="City" htmlFor="oo-city">
            <TextInput id="oo-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Dubai" maxLength={80} />
          </Field>
          <Field label="Business email (optional)" htmlFor="oo-email">
            <TextInput id="oo-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="dana@company.com" />
          </Field>
          <Field label="Business phone / WhatsApp (optional)" htmlFor="oo-phone">
            <TextInput id="oo-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 123 4567" />
          </Field>
        </div>
        {icps.length ? (
          <Field label="Which ICP are they?" htmlFor="oo-icp">
            <Select id="oo-icp" value={icpId} onChange={(e) => setIcpId(e.target.value)}>
              <option value="">Not sure</option>
              {icps.map((icp) => (
                <option key={icp.id} value={icp.id}>
                  {icp.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
          <UserRoundPlus className="size-3.5" aria-hidden /> What did you send?
        </legend>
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
        {platform === "linkedin" ? (
          <ChoicePills
            label="LinkedIn action"
            size="sm"
            value={action}
            onChange={setAction}
            options={[
              { value: "connection_request" as const, label: "Connection request (with note)" },
              { value: "message" as const, label: "Message / InMail" },
            ]}
          />
        ) : null}
        {platformTemplates.length ? (
          <Select aria-label="Start from a template" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">Start from a template (optional)</option>
            {platformTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.reviewScore !== null ? ` · score ${t.reviewScore}` : ""}
              </option>
            ))}
          </Select>
        ) : null}
        {platform === "email" ? (
          <TextInput aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" maxLength={300} />
        ) : null}
        <Field
          label="Your message (paste it)"
          htmlFor="oo-message"
          error={tooLong ? `LinkedIn connection notes are limited to ${noteLimit} characters.` : null}
          hint={
            <span className="flex justify-between">
              <span>So the team can see exactly what you pitched.</span>
              <span className={cn("tabular-nums", tooLong && "text-hot")}>
                {message.length}
                {noteLimit ? ` / ${noteLimit}` : ""}
              </span>
            </span>
          }
        >
          <Textarea
            id="oo-message"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setReview(null);
            }}
            rows={5}
            maxLength={8000}
            placeholder="Hi Dana, saw your post about…"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={check} disabled={reviewing || message.trim().length < 10}>
            <Sparkles className="text-brand" /> {reviewing ? "Checking…" : "Check & score this message"}
          </Button>
          {aiScore !== null && !review ? <ScoreChip score={aiScore} /> : null}
        </div>
        {review ? (
          <ReviewCard
            review={review}
            onUseImproved={(body, s) => {
              setMessage(body);
              if (s) setSubject(s);
              setReview(null);
              setAiScore(null);
            }}
          />
        ) : null}
        <Field label="Note for the team (optional)" htmlFor="oo-note">
          <TextInput id="oo-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Met at the Cityscape event, interested in Meta ads" maxLength={1000} />
        </Field>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">When did you send it?</p>
          <ChoicePills
            label="When"
            size="sm"
            value={when}
            onChange={setWhen}
            options={[
              { value: "now" as const, label: "Just now" },
              { value: "earlier" as const, label: "Earlier" },
            ]}
          />
          {when === "earlier" ? <TextInput type="datetime-local" aria-label="Sent at" value={sentAt} max={nowLocal()} onChange={(e) => setSentAt(e.target.value)} /> : null}
        </div>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">Follow-up reminder</p>
          <ChoicePills
            label="Follow-up reminder"
            size="sm"
            value={followUp}
            onChange={setFollowUp}
            options={[
              { value: "schedule" as const, label: `In ${firstDays} days (team schedule)` },
              { value: "custom" as const, label: "Custom" },
              { value: "none" as const, label: "None" },
            ]}
          />
          {followUp === "custom" ? (
            <div className="flex items-center gap-2 text-[13px]">
              In
              <TextInput type="number" min={1} max={365} aria-label="Days until the reminder" value={customDays} onChange={(e) => setCustomDays(e.target.value)} className="h-8 w-20" />
              days
            </div>
          ) : null}
        </div>
      </div>
      {reminder ? (
        <p className="flex items-center gap-2 rounded-xl bg-brand/[0.06] px-3 py-2 text-[12.5px] ring-1 ring-inset ring-brand/15">
          <BellRing className="size-3.5 text-brand" aria-hidden />
          If they don&apos;t reply, you&apos;ll get a follow-up task on{" "}
          <b>{reminder.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</b>.
        </p>
      ) : null}

      <ComplianceNote platform={platform} />

      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="lg" disabled={pending || tooLong || personName.trim().length < 2 || !companyName.trim()}>
          {pending ? "Saving…" : "Save outreach"}
        </Button>
      </div>
    </form>
  );
}
