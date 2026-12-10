"use client";

import {
  ArrowRight,
  Ban,
  BellRing,
  CalendarPlus,
  Check,
  CircleDot,
  Clock,
  Eye,
  ListChecks,
  Lock,
  MessageCircleReply,
  NotebookPen,
  Plus,
  Send,
  SkipForward,
  Sparkles,
  UserRound,
  UserX,
} from "lucide-react";
import { useState } from "react";
import { addNote, createTask, updateTask } from "@/app/(portal)/leads/actions";
import { TextInput } from "@/components/forms/fields";
import { Panel, Select, Textarea } from "@/components/outreach/controls";
import { PlatformIcon } from "@/components/outreach/platform";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { STATUS_LABELS, sourceLabel, timeAgo } from "@/lib/leads/format";
import type { LeadStatus } from "@/lib/leads/types";
import { OUTCOME_INFO, PLATFORM_LABELS, stepLabel, type Outcome, type Platform } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import { TASK_KINDS, type TaskKind } from "@/lib/outreach/schemas";
import type { ActivityItem, TaskItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";
import { useLead } from "./lead-context";

const TASK_KIND_LABELS: Record<TaskKind, string> = {
  follow_up: "Follow-up",
  call: "Call",
  email: "Email",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  research: "Research",
  other: "Other",
};

function statusLabel(value: string | null): string {
  return value && value in STATUS_LABELS ? STATUS_LABELS[value as LeadStatus] : (value ?? "");
}

function describe(event: ActivityItem, nameOf: (id: string | null) => string | null): { icon: React.ReactNode; text: React.ReactNode } {
  const actor = event.actor?.name ?? "The portal";
  switch (event.type) {
    case "created":
      return { icon: <Sparkles />, text: <>Lead found ({sourceLabel(String(event.payload.source_kind ?? "manual"))})</> };
    case "status_changed":
      return {
        icon: <ArrowRight />,
        text: (
          <>
            {actor} moved it from <b>{statusLabel(event.fromValue)}</b> to <b>{statusLabel(event.toValue)}</b>
          </>
        ),
      };
    case "assigned":
      return { icon: <UserRound />, text: <>{actor} assigned it to <b>{nameOf(event.toValue) ?? "a teammate"}</b></> };
    case "unassigned":
      return { icon: <UserRound />, text: <>{actor} released the lead</> };
    case "locked":
      return { icon: <Lock />, text: <>{actor} locked the lead</> };
    case "unlocked":
      return { icon: <Lock />, text: <>Lock released</> };
    case "outreach_sent": {
      const platform = (event.toValue ?? "other") as Platform;
      const step = Number(event.payload.step ?? 1);
      const recipient = typeof event.payload.recipient === "string" ? event.payload.recipient : null;
      return {
        icon: <PlatformIcon platform={PLATFORM_LABELS[platform] ? platform : "other"} />,
        text: (
          <>
            {actor} sent the {stepLabel(step).toLowerCase()} on {PLATFORM_LABELS[platform] ?? platform}
            {recipient ? <> to <b>{recipient}</b></> : null}
            {event.payload.outside === true ? " (outside the portal)" : ""}
          </>
        ),
      };
    }
    case "response_logged": {
      const outcome = event.toValue as Outcome | null;
      return {
        icon: <MessageCircleReply />,
        text: (
          <>
            {actor} recorded a response: <b>{outcome && OUTCOME_INFO[outcome] ? OUTCOME_INFO[outcome].label : outcome}</b>
          </>
        ),
      };
    }
    case "dnc_hidden": {
      const reason = typeof event.payload.reason === "string" ? event.payload.reason : null;
      return { icon: <Ban />, text: <>Hidden: matches the Do-Not-Contact list{reason ? <> ({reason})</> : null}</> };
    }
    case "dnc_unhidden":
      return { icon: <Eye />, text: <>{actor} removed it from the Do-Not-Contact list, so it&apos;s visible again</> };
    case "personal_data_erased":
      return { icon: <UserX />, text: <>{actor} erased the person&apos;s details on their request</> };
    case "alert_sent":
      return { icon: <BellRing />, text: <>Hot-lead alert sent{event.toValue ? <> (score {event.toValue})</> : null}</> };
    default:
      return { icon: <CircleDot />, text: <>{actor}: {event.type.replace(/_/g, " ")}</> };
  }
}

export function ActivityPanel({ now }: { now: number }) {
  const { detail } = useLead();
  const [text, setText] = useState("");
  const [pending, run] = useAction();
  const [showAll, setShowAll] = useState(false);
  const nameOf = (id: string | null) => detail.team.find((m) => m.id === id)?.name ?? null;
  const events = detail.activity;
  const visible = showAll ? events : events.slice(0, 12);

  return (
    <Panel id="activity" title="Notes & activity" icon={<NotebookPen />}>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => addNote({ leadId: detail.lead.id, text }), { onSuccess: () => setText("") });
        }}
      >
        <Textarea
          aria-label="New note"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={4000}
          placeholder="Add a note for the team: what you learned, who to talk to, next steps…"
          className="min-h-16"
        />
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" type="submit" disabled={pending || !text.trim()}>
            <Plus /> Add note
          </Button>
        </div>
      </form>

      <ol className="mt-3 space-y-2.5" data-testid="activity-list">
        {visible.map((event) =>
          event.type === "note" ? (
            <li key={event.id} className="rounded-2xl bg-warm-soft/60 p-3 ring-1 ring-inset ring-warm/20">
              <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{String(event.payload.text ?? event.toValue ?? "")}</p>
              <p className="mt-1 text-[11.5px] text-subtle-foreground">
                {event.actor?.name ?? "Someone"} · {timeAgo(event.createdAt, new Date(now))}
              </p>
            </li>
          ) : (
            <ActivityRow key={event.id} event={event} nameOf={nameOf} now={now} />
          ),
        )}
      </ol>
      {events.length > 12 ? (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show less" : `Show all ${events.length}`}
        </Button>
      ) : null}
    </Panel>
  );
}

function ActivityRow({ event, nameOf, now }: { event: ActivityItem; nameOf: (id: string | null) => string | null; now: number }) {
  const { icon, text } = describe(event, nameOf);
  return (
    <li className="flex items-start gap-2.5 text-[13px]">
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      <span className="min-w-0 flex-1 text-foreground/85 [&_b]:font-semibold">
        {text}
        <span className="ml-1.5 text-[11.5px] text-subtle-foreground">{timeAgo(event.createdAt, new Date(now))}</span>
      </span>
    </li>
  );
}

function inDays(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function LeadTasksPanel({ now }: { now: number }) {
  const { detail } = useLead();
  const [adding, setAdding] = useState(false);
  const open = detail.tasks.filter((t) => t.status === "open").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const done = detail.tasks.filter((t) => t.status !== "open").slice(0, 3);

  return (
    <Panel
      id="tasks"
      title="Tasks"
      icon={<ListChecks />}
      actions={
        detail.canWork ? (
          <Button size="sm" variant="ghost" onClick={() => setAdding((v) => !v)}>
            <CalendarPlus /> Add
          </Button>
        ) : null
      }
    >
      {adding ? <NewTaskForm leadId={detail.lead.id} onDone={() => setAdding(false)} /> : null}
      {open.length === 0 && !adding ? <p className="text-[13px] text-muted-foreground">No open tasks. Follow-ups appear here automatically after you log outreach.</p> : null}
      <ul className="space-y-2">
        {open.map((task) => (
          <TaskRow key={task.id} task={task} now={now} />
        ))}
        {done.map((task) => (
          <TaskRow key={task.id} task={task} now={now} />
        ))}
      </ul>
    </Panel>
  );
}

export function TaskRow({ task, now, showLead = false }: { task: TaskItem; now: number; showLead?: boolean }) {
  const [pending, run] = useAction();
  const due = dueLabel(task.dueAt, new Date(now));
  const isOpen = task.status === "open";
  return (
    <li className={cn("flex items-start gap-2.5 rounded-2xl bg-white p-2.5 ring-1 ring-border", !isOpen && "opacity-60")}>
      <button
        type="button"
        aria-label={isOpen ? `Mark “${task.title}” done` : `Re-open “${task.title}”`}
        disabled={pending}
        onClick={() => run(() => updateTask({ id: task.id, status: isOpen ? "done" : "open" }))}
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ring-1 ring-inset transition",
          isOpen ? "ring-border hover:bg-success/10 hover:ring-success" : "bg-success text-white ring-success",
        )}
      >
        {!isOpen ? <Check className="size-3" aria-hidden /> : null}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[13.5px] font-medium", !isOpen && "line-through")}>{task.title}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-muted-foreground">
          <span className={cn("inline-flex items-center gap-1", isOpen && due.overdue && "font-semibold text-hot", isOpen && due.today && !due.overdue && "font-semibold text-[#9a5b00]")}>
            <Clock className="size-3" aria-hidden /> {isOpen ? due.text : task.status === "done" ? "done" : "skipped"}
          </span>
          {task.assignee ? <span>{task.assignee.name}</span> : null}
          {showLead && task.leadTitle ? <span>{task.leadTitle}</span> : null}
        </p>
        {task.notes ? <p className="mt-1 text-[12.5px] text-muted-foreground">{task.notes}</p> : null}
      </div>
      {isOpen ? (
        <div className="flex shrink-0 items-center">
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[12px]" disabled={pending} onClick={() => run(() => updateTask({ id: task.id, snoozeDays: 1 }))}>
            +1 day
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-7"
            aria-label="Skip"
            disabled={pending}
            onClick={() => run(() => updateTask({ id: task.id, status: "skipped" }))}
          >
            <SkipForward className="size-3.5" />
          </Button>
        </div>
      ) : null}
    </li>
  );
}

export function NewTaskForm({ leadId, onDone, assignees }: { leadId?: string; onDone: () => void; assignees?: { id: string; name: string }[] }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<TaskKind>("follow_up");
  const [dueAt, setDueAt] = useState(inDays(1));
  const [assigneeId, setAssigneeId] = useState("");
  const [pending, run] = useAction();
  return (
    <form
      className="mb-3 space-y-2 rounded-2xl bg-white p-3 ring-1 ring-border"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createTask({ leadId, title, kind, dueAt, assigneeId: assigneeId || undefined }), { onSuccess: onDone });
      }}
    >
      <TextInput aria-label="Task title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Call Dana about the proposal" maxLength={200} autoFocus />
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Task type" value={kind} onChange={(e) => setKind(e.target.value as TaskKind)} className="w-36">
          {TASK_KINDS.map((k) => (
            <option key={k} value={k}>
              {TASK_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
        <TextInput aria-label="Due date" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className="w-40" />
        {assignees && assignees.length > 1 ? (
          <Select aria-label="Assign to" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="w-40">
            <option value="">Me</option>
            {assignees.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        ) : null}
        <div className="ml-auto flex gap-1.5">
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={pending || !title.trim()}>
            <Send /> Add task
          </Button>
        </div>
      </div>
    </form>
  );
}
