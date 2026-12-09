"use client";

import { AlarmClock, CalendarDays, CalendarPlus, Check, CheckCircle2, MessageCircleReply, Send, SkipForward, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { updateTask } from "@/app/(portal)/leads/actions";
import { NewTaskForm } from "@/components/lead/activity-panel";
import { LogOutreachDialog, type OutreachTarget } from "@/components/outreach/log-outreach-dialog";
import { PlatformIcon } from "@/components/outreach/platform";
import { ResponseDialog, type ResponseTarget } from "@/components/outreach/response-dialog";
import { StatusPill } from "@/components/outreach/status";
import { useAction } from "@/components/outreach/use-action";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/feed/use-now";
import type { TasksData } from "@/lib/outreach/load";
import { stepLabel } from "@/lib/outreach/constants";
import { dueLabel } from "@/lib/outreach/follow-up";
import type { TaskItem } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;

type Section = { key: string; title: string; icon: React.ReactNode; tone: string; tasks: TaskItem[]; empty?: string };

export function TasksBoard({ data, scope, showDone, renderedAt }: { data: TasksData; scope: "mine" | "all"; showDone: boolean; renderedAt: number }) {
  const now = useNow(renderedAt);
  const [adding, setAdding] = useState(false);
  const [logTarget, setLogTarget] = useState<OutreachTarget | null>(null);
  const [respondTarget, setRespondTarget] = useState<ResponseTarget | null>(null);
  const isManager = data.me.role !== "sdr";

  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const open = data.tasks.filter((t) => t.status === "open").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const overdue = open.filter((t) => new Date(t.dueAt).getTime() < now && dueLabel(t.dueAt, new Date(now)).overdue && !dueLabel(t.dueAt, new Date(now)).today);
  const today = open.filter((t) => !overdue.includes(t) && new Date(t.dueAt).getTime() <= endOfToday.getTime());
  const week = open.filter((t) => !overdue.includes(t) && !today.includes(t) && new Date(t.dueAt).getTime() <= endOfToday.getTime() + 6 * DAY);
  const later = open.filter((t) => !overdue.includes(t) && !today.includes(t) && !week.includes(t));
  const done = data.tasks.filter((t) => t.status !== "open").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));

  const sections: Section[] = [
    { key: "overdue", title: "Overdue", icon: <AlarmClock />, tone: "text-hot", tasks: overdue },
    { key: "today", title: "Today", icon: <CalendarDays />, tone: "text-[#9a5b00]", tasks: today, empty: overdue.length ? undefined : "Nothing due today. Nice!" },
    { key: "week", title: "Next 7 days", icon: <CalendarDays />, tone: "text-brand", tasks: week },
    { key: "later", title: "Later", icon: <CalendarDays />, tone: "text-muted-foreground", tasks: later },
  ];

  function openLog(task: TaskItem) {
    if (!task.leadId) return;
    setLogTarget({
      leadId: task.leadId,
      title: task.leadTitle ?? task.leadPerson ?? "this lead",
      companyName: task.leadTitle,
      personName: task.leadPerson,
      personRole: null,
      city: null,
      summary: null,
      firstTouchAt: null,
      outreachCount: task.outreachCount,
      lastPlatform: task.lastPlatform,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full bg-white p-1 ring-1 ring-border" role="tablist" aria-label="Whose tasks">
          <ScopeLink href={`/tasks${showDone ? "?done=1" : ""}`} active={scope === "mine"}>
            My tasks
          </ScopeLink>
          {isManager ? (
            <ScopeLink href={`/tasks?scope=all${showDone ? "&done=1" : ""}`} active={scope === "all"}>
              Whole team
            </ScopeLink>
          ) : null}
        </div>
        <Link
          href={`/tasks?${new URLSearchParams({ ...(scope === "all" ? { scope: "all" } : {}), ...(showDone ? {} : { done: "1" }) }).toString()}`}
          className="text-[13px] font-medium text-muted-foreground hover:text-foreground"
          scroll={false}
        >
          {showDone ? "Hide done" : "Show done (last 7 days)"}
        </Link>
        <Button variant="primary" size="sm" className="ml-auto" onClick={() => setAdding((v) => !v)}>
          <CalendarPlus /> New task
        </Button>
      </div>

      {adding ? (
        <NewTaskForm onDone={() => setAdding(false)} assignees={isManager ? data.team.filter((m) => m.isActive && m.id !== data.me.id) : undefined} />
      ) : null}

      {scope === "all" ? <RepSummary tasks={open} now={now} team={data.team} /> : null}

      {open.length === 0 && !adding ? (
        <div className="glass rounded-[20px] p-8 text-center">
          <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
          <p className="mt-3 text-[15px] font-semibold">You&apos;re all caught up</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted-foreground">
            When you log outreach, follow-up tasks appear here on day {data.settings.followUpDays.join(" and ")} if the lead hasn&apos;t replied.
          </p>
        </div>
      ) : null}

      {sections
        .filter((s) => s.tasks.length > 0 || (s.empty && open.length > 0))
        .map((section) => (
          <section key={section.key} className="glass rounded-[20px] p-4 sm:p-5" aria-label={section.title} data-testid={`tasks-${section.key}`}>
            <h2 className={cn("mb-3 flex items-center gap-2 text-[14.5px] font-semibold [&_svg]:size-4", section.tone)}>
              {section.icon} {section.title}
              <span className="rounded-full bg-muted px-2 text-[12px] font-medium text-muted-foreground">{section.tasks.length}</span>
            </h2>
            {section.tasks.length === 0 ? <p className="text-[13px] text-muted-foreground">{section.empty}</p> : null}
            <ul className="space-y-2">
              {section.tasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  now={now}
                  showAssignee={scope === "all"}
                  onLog={() => openLog(task)}
                  onReply={() =>
                    task.leadId &&
                    setRespondTarget({
                      leadId: task.leadId,
                      title: task.leadPerson ?? task.leadTitle ?? "this lead",
                      status: task.leadStatus ?? "contacted",
                      lastPlatform: task.lastPlatform,
                    })
                  }
                />
              ))}
            </ul>
          </section>
        ))}

      {showDone && done.length > 0 ? (
        <section className="glass rounded-[20px] p-4 opacity-80 sm:p-5" aria-label="Done">
          <h2 className="mb-3 flex items-center gap-2 text-[14.5px] font-semibold text-success">
            <Check className="size-4" /> Done & skipped
          </h2>
          <ul className="space-y-2">
            {done.map((task) => (
              <TaskCard key={task.id} task={task} now={now} showAssignee={scope === "all"} />
            ))}
          </ul>
        </section>
      ) : null}

      {logTarget ? (
        <LogOutreachDialog
          open
          onOpenChange={(o) => !o && setLogTarget(null)}
          target={logTarget}
          templates={data.templates}
          settings={data.settings}
          usageToday={data.usageToday}
          prefill={{ platform: logTarget.lastPlatform ?? undefined }}
        />
      ) : null}
      {respondTarget ? <ResponseDialog open onOpenChange={(o) => !o && setRespondTarget(null)} target={respondTarget} /> : null}
    </div>
  );
}

function ScopeLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      role="tab"
      aria-selected={active}
      scroll={false}
      className={cn("rounded-full px-3 py-1 text-[13px] font-medium transition", active ? "bg-ink text-white" : "text-muted-foreground hover:text-foreground")}
    >
      {children}
    </Link>
  );
}

function TaskCard({
  task,
  now,
  showAssignee,
  onLog,
  onReply,
}: {
  task: TaskItem;
  now: number;
  showAssignee: boolean;
  onLog?: () => void;
  onReply?: () => void;
}) {
  const [pending, run] = useAction();
  const due = dueLabel(task.dueAt, new Date(now));
  const isOpen = task.status === "open";
  const isFollowUp = task.reason === "no_reply" && task.leadId;

  return (
    <li
      className={cn(
        "flex flex-col gap-2.5 rounded-2xl bg-white p-3 ring-1 sm:flex-row sm:items-center",
        isOpen && due.overdue && !due.today ? "ring-hot/30" : "ring-border",
      )}
      data-testid="task-card"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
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
        <div className="min-w-0">
          <p className={cn("flex items-center gap-1.5 text-[14px] font-medium", !isOpen && "line-through")}>
            {task.lastPlatform && isFollowUp ? <PlatformIcon platform={task.lastPlatform} /> : null}
            {task.title}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
            <span className={cn(isOpen && due.overdue && "font-semibold text-hot", isOpen && due.today && !due.overdue && "font-semibold text-[#9a5b00]")}>
              {isOpen ? due.text : task.status}
            </span>
            {task.leadId && task.leadTitle ? (
              <Link href={`/leads/${task.leadId}`} className="font-medium text-brand hover:underline">
                {task.leadTitle}
              </Link>
            ) : null}
            {task.leadStatus ? <StatusPill status={task.leadStatus} /> : null}
            {isFollowUp && task.outreachCount > 0 ? <span>{task.outreachCount} sent so far</span> : null}
            {showAssignee && task.assignee ? (
              <span className="inline-flex items-center gap-1">
                <InitialsAvatar name={task.assignee.name} className="size-4 text-[8px] ring-1" /> {task.assignee.name}
              </span>
            ) : null}
          </p>
          {task.notes ? <p className="mt-1 text-[12.5px] text-muted-foreground">{task.notes}</p> : null}
        </div>
      </div>
      {isOpen ? (
        <div className="flex shrink-0 flex-wrap items-center gap-1 pl-8 sm:pl-0">
          {isFollowUp && onLog ? (
            <Button size="sm" variant="ink" className="h-7 px-2.5 text-[12px]" onClick={onLog}>
              <Send className="size-3.5" /> Log {stepLabel(task.outreachCount + 1).toLowerCase()}
            </Button>
          ) : null}
          {task.leadId && onReply ? (
            <Button size="sm" variant="secondary" className="h-7 px-2.5 text-[12px]" onClick={onReply}>
              <MessageCircleReply className="size-3.5" /> Got a reply
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[12px]" disabled={pending} onClick={() => run(() => updateTask({ id: task.id, snoozeDays: 1 }))}>
            +1 day
          </Button>
          <Button size="icon-sm" variant="ghost" className="size-7" aria-label="Skip" disabled={pending} onClick={() => run(() => updateTask({ id: task.id, status: "skipped" }))}>
            <SkipForward className="size-3.5" />
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** Per-rep dashboard for managers: who has what, and what's overdue. */
function RepSummary({ tasks, now, team }: { tasks: TaskItem[]; now: number; team: TasksData["team"] }) {
  const rows = team
    .filter((m) => m.isActive)
    .map((m) => {
      const mine = tasks.filter((t) => t.assignee?.id === m.id);
      const overdue = mine.filter((t) => dueLabel(t.dueAt, new Date(now)).overdue).length;
      const today = mine.filter((t) => dueLabel(t.dueAt, new Date(now)).today).length;
      return { member: m, open: mine.length, overdue, today };
    })
    .sort((a, b) => b.overdue - a.overdue || b.open - a.open);
  return (
    <section className="glass rounded-[20px] p-4 sm:p-5" aria-label="Team workload">
      <h2 className="mb-3 flex items-center gap-2 text-[14.5px] font-semibold">
        <Users className="size-4 text-brand" /> Team workload
      </h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => (
          <Link
            key={row.member.id}
            href="/tasks?scope=all"
            className="flex items-center gap-2.5 rounded-2xl bg-white p-3 ring-1 ring-border"
          >
            <InitialsAvatar name={row.member.name} className="size-8" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold">{row.member.name}</p>
              <p className="text-[12px] text-muted-foreground">
                {row.open} open · {row.today} today
              </p>
            </div>
            {row.overdue > 0 ? (
              <span className="rounded-full bg-hot-soft px-2 py-0.5 text-[12px] font-semibold text-hot">{row.overdue} overdue</span>
            ) : (
              <span className="rounded-full bg-success/10 px-2 py-0.5 text-[12px] font-medium text-success">on track</span>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}
