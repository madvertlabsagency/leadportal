"use client";

import { Copy, Crown, Mail, Phone, Search, Send, Star, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { addPerson } from "@/app/(portal)/leads/actions";
import { BrandIcon } from "@/components/icons/brand-icons";
import { Field, TextInput, copyText } from "@/components/forms/fields";
import { Checkbox, Panel } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Tooltip } from "@/components/ui/tooltip";
import { EMAIL_STATUS_NOTE, normalizePhone, safeUrl } from "@/lib/leads/channels";
import type { PersonCard } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { useLead } from "./lead-context";

const EMAIL_BADGE: Record<PersonCard["emailStatus"], { label: string; className: string }> = {
  public: { label: "public", className: "bg-success/10 text-success" },
  mx_valid: { label: "guessed · domain ok", className: "bg-warm-soft text-[#9a5b00]" },
  guessed: { label: "guessed", className: "bg-warm-soft text-[#9a5b00]" },
  provided: { label: "added by team", className: "bg-brand/10 text-brand" },
  unknown: { label: "unverified", className: "bg-muted text-muted-foreground" },
};

/** Decision makers first: names, roles, LinkedIn (exact profile or a search link), business email/phone. */
export function PeoplePanel() {
  const { detail, openLog } = useLead();
  const [adding, setAdding] = useState(false);
  const people = detail.people;
  const companyName = detail.lead.companyName;

  return (
    <Panel
      id="people"
      title="Decision makers & people"
      icon={<Users />}
      description="Business contacts only. LinkedIn links open in your own browser; the portal never logs in to LinkedIn."
      actions={
        detail.canWork ? (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <UserPlus /> Add
          </Button>
        ) : null
      }
    >
      {people.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white/60 p-4 text-[13px] text-muted-foreground">
          <p>No named people yet.</p>
          {companyName ? (
            <a
              className="mt-2 inline-flex items-center gap-1.5 font-medium text-brand hover:underline"
              href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${companyName} founder OR owner OR CEO`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Search className="size-3.5" aria-hidden /> Find the founder on LinkedIn
            </a>
          ) : null}
          <p className="mt-1">Found someone? Add them so the team knows who to pitch.</p>
        </div>
      ) : (
        <ul className="space-y-2.5" data-testid="people-list">
          {people.map((person) => (
            <PersonRow key={person.id} person={person} canWork={detail.canWork} onMessage={() => openLog({ contactId: person.id })} />
          ))}
        </ul>
      )}
      <AddPersonDialog open={adding} onOpenChange={setAdding} leadId={detail.lead.id} hasPrimary={people.some((p) => p.isPrimary)} />
    </Panel>
  );
}

function whatsappHref(value: string | null): string | null {
  if (!value) return null;
  if (/^https?:/i.test(value)) return safeUrl(value);
  const phone = normalizePhone(value);
  return phone ? `https://wa.me/${phone.replace(/\D/g, "")}` : null;
}

function PersonRow({ person, canWork, onMessage }: { person: PersonCard; canWork: boolean; onMessage: () => void }) {
  const email = EMAIL_BADGE[person.emailStatus] ?? EMAIL_BADGE.unknown;
  return (
    <li className={cn("rounded-2xl bg-white p-3 ring-1", person.isDecisionMaker ? "ring-brand/20" : "ring-border")}>
      <div className="flex items-start gap-2.5">
        <InitialsAvatar name={person.name} className="size-9" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold">
            {person.name}
            {person.isDecisionMaker ? (
              <Badge variant="brand" className="gap-1">
                <Crown aria-hidden /> Decision maker
              </Badge>
            ) : null}
            {person.isPrimary ? (
              <Tooltip content="The main person for this lead">
                <Star className="size-3.5 fill-warm text-warm" aria-label="Primary contact" />
              </Tooltip>
            ) : null}
          </p>
          {person.role ? <p className="text-[12.5px] text-muted-foreground">{person.role}</p> : null}
        </div>
        {canWork ? (
          <Tooltip content={`Log a message to ${person.name.split(" ")[0]}`}>
            <Button size="icon-sm" variant="ghost" aria-label={`Log outreach to ${person.name}`} onClick={onMessage}>
              <Send />
            </Button>
          </Tooltip>
        ) : null}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {person.linkedinUrl ? (
          <a
            href={safeUrl(person.linkedinUrl) ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#0A66C2]/10 px-2.5 text-[12px] font-medium text-[#0A66C2] hover:bg-[#0A66C2]/15"
          >
            <BrandIcon name="linkedin" className="size-3.5" /> LinkedIn profile
          </a>
        ) : person.linkedinSearchUrl ? (
          <a
            href={person.linkedinSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 text-[12px] font-medium text-foreground/80 hover:bg-muted/70"
          >
            <Search className="size-3.5 text-[#0A66C2]" aria-hidden /> Search on LinkedIn
          </a>
        ) : null}
        {person.email ? (
          <Tooltip content={EMAIL_STATUS_NOTE[person.emailStatus] ?? "Click to copy"}>
            <button
              type="button"
              onClick={() => copyText(person.email!, "Email copied")}
              className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-muted px-2.5 text-[12px] font-medium text-foreground/85 hover:bg-muted/70"
            >
              <Mail className="size-3.5 text-brand" aria-hidden />
              <span className="truncate">{person.email}</span>
              <span className={cn("rounded-full px-1.5 text-[10.5px]", email.className)}>{email.label}</span>
              <Copy className="size-3 text-subtle-foreground" aria-hidden />
            </button>
          </Tooltip>
        ) : null}
        {person.phone ? (
          <button
            type="button"
            onClick={() => copyText(person.phone!, "Phone copied")}
            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 text-[12px] font-medium text-foreground/85 hover:bg-muted/70"
          >
            <Phone className="size-3.5 text-success" aria-hidden /> {person.phone}
            <Copy className="size-3 text-subtle-foreground" aria-hidden />
          </button>
        ) : null}
        {whatsappHref(person.whatsapp) ? (
          <a
            href={whatsappHref(person.whatsapp)!}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#25D366]/10 px-2.5 text-[12px] font-medium text-[#128C3E] hover:bg-[#25D366]/15"
          >
            <BrandIcon name="whatsapp" className="size-3.5" /> WhatsApp
          </a>
        ) : null}
      </div>
      {person.source ? (
        <p className="mt-2 text-[11.5px] text-subtle-foreground">
          {/^added by/i.test(person.source) ? person.source : `Found via ${person.source}`}
          {person.sourceUrl ? (
            <>
              {" · "}
              <a href={safeUrl(person.sourceUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                source page
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

function AddPersonDialog({
  open,
  onOpenChange,
  leadId,
  hasPrimary,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
  hasPrimary: boolean;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Add a person"
      description="A founder, owner or manager you found yourself, e.g. on their website or LinkedIn. Business details only."
      icon={<UserPlus />}
    >
      <AddPersonForm leadId={leadId} hasPrimary={hasPrimary} onDone={() => onOpenChange(false)} />
    </Modal>
  );
}

function AddPersonForm({ leadId, hasPrimary, onDone }: { leadId: string; hasPrimary: boolean; onDone: () => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [isDecisionMaker, setIsDecisionMaker] = useState(true);
  const [makePrimary, setMakePrimary] = useState(!hasPrimary);
  const [pending, run] = useAction();

  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            addPerson({
              leadId,
              name,
              role: role || undefined,
              linkedinUrl: linkedinUrl || undefined,
              email: email || undefined,
              phone: phone || undefined,
              isDecisionMaker,
              makePrimary,
            }),
          { onSuccess: onDone },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="ap-name">
          <TextInput id="ap-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Dana Reyes" maxLength={120} autoFocus />
        </Field>
        <Field label="Role" htmlFor="ap-role">
          <TextInput id="ap-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Founder & CEO" maxLength={120} />
        </Field>
      </div>
      <Field label="LinkedIn profile link" htmlFor="ap-li" hint="Paste the link from your browser, e.g. linkedin.com/in/dana-reyes">
        <TextInput id="ap-li" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…" inputMode="url" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Business email" htmlFor="ap-email">
          <TextInput id="ap-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="dana@company.com" />
        </Field>
        <Field label="Business phone / WhatsApp" htmlFor="ap-phone">
          <TextInput id="ap-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 123 4567" />
        </Field>
      </div>
      <div className="space-y-2">
        <Checkbox id="ap-dm" checked={isDecisionMaker} onChange={setIsDecisionMaker} label="Decision maker" description="Founder, owner, CEO, MD or head of marketing/sales." />
        <Checkbox id="ap-primary" checked={makePrimary} onChange={setMakePrimary} label="Make them the main contact for this lead" />
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending || name.trim().length < 2}>
          {pending ? "Adding…" : "Add person"}
        </Button>
      </div>
    </form>
  );
}
