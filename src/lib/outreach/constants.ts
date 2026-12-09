import { z } from "zod";
import type { LeadStatus } from "@/lib/leads/types";

/** Where a message went. Mirrors the check constraints in 20261211000001_outreach.sql. */
export const PLATFORMS = ["linkedin", "email", "whatsapp", "phone", "instagram", "facebook", "x", "other"] as const;
export const platformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof platformSchema>;

export const PLATFORM_LABELS: Record<Platform, string> = {
  linkedin: "LinkedIn",
  email: "Email",
  whatsapp: "WhatsApp",
  phone: "Phone call",
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
  other: "Other",
};

export const OUTREACH_ACTIONS = ["message", "connection_request", "call"] as const;
export const outreachActionSchema = z.enum(OUTREACH_ACTIONS);
export type OutreachAction = z.infer<typeof outreachActionSchema>;

export const ACTION_LABELS: Record<OutreachAction, string> = {
  message: "Message",
  connection_request: "Connection request",
  call: "Call",
};

/** The action that fits a platform when the rep doesn't choose one. */
export function defaultAction(platform: Platform): OutreachAction {
  return platform === "phone" ? "call" : "message";
}

/** "First message", "Follow-up 1", "Follow-up 2"… */
export function stepLabel(step: number): string {
  return step <= 1 ? "First message" : `Follow-up ${step - 1}`;
}

// ---------------------------------------------------------------------------
// How the lead answered
// ---------------------------------------------------------------------------
export const OUTCOMES = [
  "positive",
  "meeting",
  "later",
  "not_interested",
  "do_not_continue",
  "no_response",
  "wrong_contact",
] as const;
export const outcomeSchema = z.enum(OUTCOMES);
export type Outcome = z.infer<typeof outcomeSchema>;

export type OutcomeInfo = {
  label: string;
  short: string;
  description: string;
  tone: "good" | "neutral" | "bad";
  /** The stage the lead moves to (never backwards for good news; see record_response()). */
  status: LeadStatus;
  /** Suggested reminder, in days (0 = none). */
  followUpDays: number;
  followUpLabel?: string;
  /** Did they actually answer? Counts towards reply rate. */
  isReply: boolean;
};

export const OUTCOME_INFO: Record<Outcome, OutcomeInfo> = {
  positive: {
    label: "Interested",
    short: "Interested",
    description: "They replied and want to know more.",
    tone: "good",
    status: "replied",
    followUpDays: 2,
    followUpLabel: "Remind me about the next step in",
    isReply: true,
  },
  meeting: {
    label: "Meeting booked",
    short: "Meeting",
    description: "A call or meeting is in the calendar.",
    tone: "good",
    status: "meeting_booked",
    followUpDays: 1,
    followUpLabel: "Remind me to prepare in",
    isReply: true,
  },
  later: {
    label: "Not now, maybe later",
    short: "Later",
    description: "They replied, but the timing isn't right.",
    tone: "neutral",
    status: "replied",
    followUpDays: 30,
    followUpLabel: "Check back in",
    isReply: true,
  },
  not_interested: {
    label: "Not interested",
    short: "Not interested",
    description: "They said no. Follow-ups stop.",
    tone: "bad",
    status: "lost",
    followUpDays: 0,
    isReply: true,
  },
  do_not_continue: {
    label: "Stop: don't contact again",
    short: "Stop",
    description: "They asked us not to contact them again, or we decided to stop for good.",
    tone: "bad",
    status: "not_a_fit",
    followUpDays: 0,
    isReply: true,
  },
  no_response: {
    label: "No response",
    short: "No response",
    description: "No answer after the follow-ups. Close it for now.",
    tone: "bad",
    status: "lost",
    followUpDays: 0,
    isReply: false,
  },
  wrong_contact: {
    label: "Wrong person",
    short: "Wrong person",
    description: "Bounced, wrong number, or not the decision maker.",
    tone: "neutral",
    status: "researching",
    followUpDays: 2,
    followUpLabel: "Remind me to find the right person in",
    isReply: false,
  },
};

// ---------------------------------------------------------------------------
// Pipeline stages
// ---------------------------------------------------------------------------
export const STATUS_STYLE: Record<LeadStatus, { dot: string; soft: string; text: string; description: string }> = {
  new: { dot: "#94a3b8", soft: "bg-slate-100", text: "text-slate-600", description: "Not worked yet" },
  researching: { dot: "#38bdf8", soft: "bg-sky-50", text: "text-sky-700", description: "Finding the right person" },
  contacted: { dot: "#0f6bff", soft: "bg-blue-50", text: "text-blue-700", description: "Message sent, waiting" },
  connected: { dot: "#6366f1", soft: "bg-indigo-50", text: "text-indigo-700", description: "Accepted / talking" },
  replied: { dot: "#0ea5a4", soft: "bg-teal-50", text: "text-teal-700", description: "They answered" },
  meeting_booked: { dot: "#8b5cf6", soft: "bg-violet-50", text: "text-violet-700", description: "Call in the calendar" },
  proposal: { dot: "#f59e0b", soft: "bg-amber-50", text: "text-amber-700", description: "Offer sent" },
  won: { dot: "#16a34a", soft: "bg-emerald-50", text: "text-emerald-700", description: "Client" },
  lost: { dot: "#ef4444", soft: "bg-rose-50", text: "text-rose-700", description: "Not now" },
  not_a_fit: { dot: "#64748b", soft: "bg-slate-100", text: "text-slate-600", description: "Wrong fit / stop" },
};

/** Stages where "no reply yet" reminders make sense. */
export const WAITING_STATUSES: readonly LeadStatus[] = ["contacted", "connected"];
export const CLOSED_STATUSES: readonly LeadStatus[] = ["won", "lost", "not_a_fit"];

// ---------------------------------------------------------------------------
// Daily limits (settings.daily_limits) keep reps inside each platform's own limits.
// ---------------------------------------------------------------------------
export const DAILY_LIMIT_KEYS = ["linkedin_requests", "linkedin_messages", "emails", "whatsapp", "calls"] as const;
export type DailyLimitKey = (typeof DAILY_LIMIT_KEYS)[number];
export type DailyLimits = Record<DailyLimitKey, number>;

export const DAILY_LIMIT_LABELS: Record<DailyLimitKey, string> = {
  linkedin_requests: "LinkedIn requests",
  linkedin_messages: "LinkedIn messages",
  emails: "Emails",
  whatsapp: "WhatsApp",
  calls: "Calls",
};

export const DEFAULT_DAILY_LIMITS: DailyLimits = {
  linkedin_requests: 20,
  linkedin_messages: 50,
  emails: 40,
  whatsapp: 30,
  calls: 60,
};

const limitNumber = z.number().int().min(0).max(1000);
export const dailyLimitsSchema = z.object({
  linkedin_requests: limitNumber,
  linkedin_messages: limitNumber,
  emails: limitNumber,
  whatsapp: limitNumber,
  calls: limitNumber,
});

/** settings.daily_limits with defaults for anything missing or invalid. */
export function parseDailyLimits(value: unknown): DailyLimits {
  const out = { ...DEFAULT_DAILY_LIMITS };
  if (value && typeof value === "object") {
    for (const key of DAILY_LIMIT_KEYS) {
      const n = Number((value as Record<string, unknown>)[key]);
      if (Number.isInteger(n) && n >= 0 && n <= 1000) out[key] = n;
    }
  }
  return out;
}

/** Which daily counter a send uses (null = no limit for that platform). */
export function dailyLimitKey(platform: Platform, action: OutreachAction): DailyLimitKey | null {
  switch (platform) {
    case "linkedin":
      return action === "connection_request" ? "linkedin_requests" : "linkedin_messages";
    case "email":
      return "emails";
    case "whatsapp":
      return "whatsapp";
    case "phone":
      return "calls";
    default:
      return null;
  }
}

export const DEFAULT_FOLLOW_UP_DAYS = [3, 7];

export function parseFollowUpDays(value: unknown): number[] {
  const raw = (value as { days_after_first_touch?: unknown } | null)?.days_after_first_touch;
  if (!Array.isArray(raw)) return DEFAULT_FOLLOW_UP_DAYS;
  return raw
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 365)
    .sort((a, b) => a - b);
}
