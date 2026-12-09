import type { LeadStatus } from "@/lib/leads/types";
import { OUTCOME_INFO, type Outcome } from "./constants";

const DAY = 86_400_000;
const PIPELINE_ORDER: LeadStatus[] = ["new", "researching", "contacted", "connected", "replied", "meeting_booked", "proposal", "won"];

/**
 * When the next "no reply yet" reminder is due after the step-th message (same rule as the SQL
 * function next_follow_up_due): day `days[n]` after the first touch, but never sooner than the
 * usual gap after the message just sent. After the last scheduled follow-up there is one
 * "last check" reminder, then nothing.
 */
export function nextFollowUpDue(firstTouch: Date, sentAt: Date, step: number, days: number[]): Date | null {
  const n = days.length;
  if (n === 0 || step < 1) return null;
  if (step <= n) {
    const gap = step === 1 ? days[0] : Math.max(1, days[step - 1] - days[step - 2]);
    return new Date(Math.max(firstTouch.getTime() + days[step - 1] * DAY, sentAt.getTime() + gap * DAY));
  }
  if (step === n + 1) {
    const gap = n === 1 ? days[0] : Math.max(1, days[n - 1] - days[n - 2]);
    return new Date(sentAt.getTime() + gap * DAY);
  }
  return null;
}

/** True when this message ends the automatic sequence (its reminder is the "last check"). */
export function isLastCheck(step: number, days: number[]): boolean {
  return days.length > 0 && step === days.length + 1;
}

/** The stage a lead moves to when an answer is recorded (mirrors record_response()). */
export function statusAfterOutcome(current: LeadStatus, outcome: Outcome): LeadStatus {
  if (current === "won") return "won";
  const target = OUTCOME_INFO[outcome].status;
  if (outcome === "positive" || outcome === "later" || outcome === "meeting") {
    const rank = PIPELINE_ORDER.indexOf(current);
    return rank >= 0 && rank >= PIPELINE_ORDER.indexOf(target) ? current : target;
  }
  if (outcome === "wrong_contact") {
    return current === "new" || current === "contacted" || current === "connected" ? target : current;
  }
  return target;
}

/** "today", "tomorrow", "in 3 days", "2 days overdue". */
export function dueLabel(dueAt: string | Date, now: Date = new Date()): { text: string; overdue: boolean; today: boolean } {
  const due = typeof dueAt === "string" ? new Date(dueAt) : dueAt;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(due) - startOfDay(now)) / DAY);
  const overdue = due.getTime() < now.getTime();
  if (days === 0) return { text: overdue ? "due now" : "today", overdue, today: true };
  if (days === 1) return { text: "tomorrow", overdue: false, today: false };
  if (days === -1) return { text: "1 day overdue", overdue: true, today: false };
  if (days < 0) return { text: `${-days} days overdue`, overdue: true, today: false };
  if (days < 7) return { text: `in ${days} days`, overdue: false, today: false };
  return {
    text: due.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    overdue: false,
    today: false,
  };
}
