"use client";

import { Globe2, Pencil, Plus, Target } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { saveIcp, setIcpActive } from "@/app/(portal)/settings/workspace-actions";
import { Field, TextInput } from "@/components/forms/fields";
import { Panel, Textarea } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import type { IcpsTabData } from "@/lib/settings/workspace-load";
import { ICP_COLORS, icpInputSchema, type IcpRecord } from "@/lib/workspace/icps";
import { cn } from "@/lib/utils";

type Draft = {
  id: string | null;
  name: string;
  geography: string;
  countries: string;
  cities: string;
  industryKeywords: string;
  intentKeywords: string;
  negativeKeywords: string;
  description: string;
  color: string;
  isActive: boolean;
};

const lines = (list: string[]) => list.join("\n");

function draftFor(icp: IcpRecord | null, used: string[]): Draft {
  if (!icp) {
    return {
      id: null,
      name: "",
      geography: "",
      countries: "",
      cities: "",
      industryKeywords: "",
      intentKeywords: "",
      negativeKeywords: "hire me\nopen to work\nwe offer\nour agency\njob seeker",
      description: "",
      color: ICP_COLORS.find((c) => !used.includes(c)) ?? ICP_COLORS[0],
      isActive: true,
    };
  }
  return {
    id: icp.id,
    name: icp.name,
    geography: icp.geography,
    countries: icp.countries.join(", "),
    cities: lines(icp.cities),
    industryKeywords: lines(icp.industryKeywords),
    intentKeywords: lines(icp.intentKeywords),
    negativeKeywords: lines(icp.negativeKeywords),
    description: icp.description,
    color: icp.color,
    isActive: icp.isActive,
  };
}

function IcpCard({ icp, canEdit, onEdit }: { icp: IcpRecord; canEdit: boolean; onEdit: () => void }) {
  const [pending, run] = useAction();
  return (
    <li className={cn("glass flex flex-col gap-3 rounded-[18px] p-4", !icp.isActive && "opacity-70")} data-testid="icp-card">
      <div className="flex items-start gap-3">
        <span className="mt-1 size-3 shrink-0 rounded-full ring-2 ring-white" style={{ backgroundColor: icp.color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold tracking-tight">{icp.name}</p>
          <p className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
            <Globe2 className="size-3.5" aria-hidden /> {icp.geography || "Anywhere"}
            {icp.countries.length ? <span className="text-subtle-foreground">· {icp.countries.join(", ")}</span> : null}
          </p>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
          <Switch
            checked={icp.isActive}
            disabled={!canEdit || pending}
            onCheckedChange={(on) => run(() => setIcpActive(icp.id, on))}
            aria-label={`${icp.name} is active`}
          />
          {icp.isActive ? "On" : "Paused"}
        </label>
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        {icp.intentKeywords.length} intent phrases · {icp.industryKeywords.length} industry words · {icp.negativeKeywords.length} excluded
        {icp.leads30d !== null ? (
          <>
            {" "}
            · <span className="font-medium text-foreground">{icp.leads30d}</span> leads in 30 days
          </>
        ) : null}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {icp.intentKeywords.slice(0, 5).map((k) => (
          <span key={k} className="rounded-full bg-muted px-2 py-0.5 text-[11.5px] text-foreground/80">
            {k}
          </span>
        ))}
        {icp.intentKeywords.length > 5 ? <span className="px-1 text-[11.5px] text-subtle-foreground">+{icp.intentKeywords.length - 5} more</span> : null}
      </div>
      {canEdit ? (
        <div>
          <Button size="sm" variant="secondary" onClick={onEdit}>
            <Pencil /> Edit
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function IcpDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [form, setForm] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useAction();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((f) => ({ ...f, [key]: value }));
  const area = (key: "cities" | "industryKeywords" | "intentKeywords" | "negativeKeywords", rows = 4) => (
    <Textarea id={`icp-${key}`} rows={rows} value={form[key]} onChange={(e) => set(key, e.target.value)} className="text-[13.5px]" />
  );

  function submit() {
    const parsed = icpInputSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check the form");
      return;
    }
    setError(null);
    run(() => saveIcp(form), { onSuccess: onClose });
  }

  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title={form.id ? `Edit ${draft.name}` : "Add an ICP"} icon={<Target />} className="max-w-2xl" description="Who you sell to, and the words that show they need you right now.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        data-testid="icp-form"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="icp-name">
            <TextInput id="icp-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Dental clinics — UK" maxLength={80} />
          </Field>
          <Field label="Where" htmlFor="icp-geo" hint="Shown on lead cards.">
            <TextInput id="icp-geo" value={form.geography} onChange={(e) => set("geography", e.target.value)} placeholder="United Kingdom" />
          </Field>
          <Field label="Country codes" htmlFor="icp-countries" hint="Two letters each, e.g. GB, AE, US. Leave empty for anywhere.">
            <TextInput id="icp-countries" value={form.countries} onChange={(e) => set("countries", e.target.value)} placeholder="GB" />
          </Field>
          <Field label="Cities (optional)" htmlFor="icp-cities" hint="One per line.">
            {area("cities", 2)}
          </Field>
        </div>
        <Field label="Intent phrases" htmlFor="icp-intentKeywords" hint="One per line. Words that show they need help now: “need more patients”, “recommend a marketing agency”.">
          {area("intentKeywords", 5)}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Industry words" htmlFor="icp-industryKeywords" hint="What the business is: dentist, dental clinic…">
            {area("industryKeywords")}
          </Field>
          <Field label="Exclude (negative words)" htmlFor="icp-negativeKeywords" hint="Job seekers, agencies selling, spam.">
            {area("negativeKeywords")}
          </Field>
        </div>
        <Field label="Description for the AI" htmlFor="icp-description" hint="Who exactly, their size and budget, their pain, and what you offer them.">
          <Textarea id="icp-description" rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} className="text-[13.5px]" />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-1.5">
            {ICP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={form.color === c}
                aria-label={`Colour ${c}`}
                onClick={() => set("color", c)}
                className={cn("size-6 rounded-full ring-2 ring-offset-2 transition", form.color === c ? "ring-ink" : "ring-transparent hover:ring-border")}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} aria-label="Active" /> Find leads for this ICP
          </label>
        </div>
        {error ? (
          <p className="text-[12.5px] text-hot" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {form.id ? "Save ICP" : "Add ICP"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function IcpsPanel({ data }: { data: IcpsTabData }) {
  const [editing, setEditing] = useState<Draft | null>(null);
  const used = data.icps.map((i) => i.color);
  return (
    <div className="space-y-4" data-testid="icps-settings">
      <Panel
        title="Ideal customer profiles"
        icon={<Target />}
        description={
          data.canEdit
            ? "Every post is checked against the active ICPs. Changes apply from the next collection run."
            : "Only managers and admins can change ICPs."
        }
        actions={
          data.canEdit ? (
            <Button size="sm" variant="primary" onClick={() => setEditing(draftFor(null, used))} data-testid="add-icp">
              <Plus /> Add ICP
            </Button>
          ) : null
        }
      >
        {data.icps.length ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {data.icps.map((icp) => (
              <IcpCard key={icp.id} icp={icp} canEdit={data.canEdit} onEdit={() => setEditing(draftFor(icp, used))} />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">No ICPs yet. Add your first one to start collecting leads.</p>
        )}
        <p className="mt-4 text-[12px] text-subtle-foreground">
          Sources and RSS feeds are switched on and off on{" "}
          <Link href="/sources" className="font-medium text-brand hover:underline">
            Source health
          </Link>
          .
        </p>
      </Panel>
      {editing ? <IcpDialog key={editing.id ?? "new"} draft={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
