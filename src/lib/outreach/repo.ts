import "server-only";

import type { AnalyticsRaw } from "@/lib/analytics/compute";
import type { CurrentMember } from "@/lib/auth";
import type { IcpSummary, LeadStatus } from "@/lib/leads/types";
import type { Outcome, Platform } from "./constants";
import type { LeadQuery } from "./lead-query";
import type {
  AddPersonInput,
  CreateTaskInput,
  DraftChannel,
  LogOutreachData,
  OutsideOutreachData,
  Tone,
} from "./schemas";
import type {
  DailyUsage,
  LeadDetail,
  LeadListItem,
  MemberOption,
  MessageReview,
  OutreachLogItem,
  OutreachSettings,
  TaskItem,
  TemplateItem,
} from "./types";

/** A user-facing error from a write (permission, lock, Do-Not-Contact…). */
export class RepoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepoError";
  }
}

export type OutreachResult = { leadId: string; step: number; nextFollowUpAt: string | null; createdLead?: boolean };
export type ResponseResult = { status: LeadStatus; nextFollowUpAt: string | null };
export type PipelineFilter = { icpId: string | null; owner: string; q: string };
export type PipelineColumn = { status: LeadStatus; rows: LeadListItem[]; total: number };
export type TaskFilter = { scope: "mine" | "all"; includeDone: boolean };
export type OutreachLogFilter = { platform: Platform | null; sentBy: string | null; outcome: Outcome | "waiting" | null; limit: number };
export type Preferences = {
  savedViews?: { name: string; query: string }[];
  /** Which emails this person gets (morning digest, hot-lead alerts). */
  notifications?: { digestEmail?: boolean; hotAlertEmail?: boolean };
};
export type DraftToSave = { channel: DraftChannel; subject: string | null; body: string };
export type AiUsageRecord = {
  model: string;
  purpose: "draft" | "review";
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  leadId?: string | null;
};
export type OutsideOutreachRecord = OutsideOutreachData & {
  companyDomain: string | null;
  leadScore: number;
  scoreTier: "hot" | "warm" | "cold";
  scoreBreakdown: Record<string, unknown>;
  channels: string[];
};

/**
 * Everything Phase 4 reads and writes. Two implementations: Supabase (live, as the signed-in
 * user so RLS applies) and an in-memory store for demo mode and end-to-end tests.
 */
export interface OutreachRepo {
  readonly mode: "live" | "demo";

  team(): Promise<MemberOption[]>;
  icps(): Promise<IcpSummary[]>;
  settings(): Promise<OutreachSettings>;
  usageToday(memberId: string, timezone: string): Promise<DailyUsage>;
  dueTaskCount(memberId: string): Promise<number>;

  leadDetail(id: string, me: CurrentMember): Promise<LeadDetail | null>;
  /** A raw value from the settings table (status written by background jobs), or null. */
  readSetting(key: string): Promise<unknown>;
  /** Saves a workspace setting. Admins only (enforced by row-level security when live). */
  writeSetting(key: string, value: unknown, me: CurrentMember): Promise<void>;
  listLeads(query: LeadQuery, me: CurrentMember): Promise<{ rows: LeadListItem[]; total: number }>;
  /**
   * Every lead in a Leads view (same filters and sort), or just the given ids, for exports.
   * Never returns more than `limit` rows; `total` says how many matched.
   */
  exportLeads(query: LeadQuery, me: CurrentMember, opts: { ids: string[] | null; limit: number }): Promise<{ rows: LeadListItem[]; total: number }>;
  pipeline(filter: PipelineFilter, me: CurrentMember): Promise<PipelineColumn[]>;
  tasks(filter: TaskFilter, me: CurrentMember): Promise<TaskItem[]>;
  outreachLog(filter: OutreachLogFilter, me: CurrentMember): Promise<OutreachLogItem[]>;
  templates(me: CurrentMember): Promise<TemplateItem[]>;
  preferences(me: CurrentMember): Promise<Preferences>;
  /** What the AI needs about a lead to write or check a message. */
  leadBrief(id: string): Promise<LeadBrief | null>;

  recordOutreach(input: LogOutreachData, me: CurrentMember): Promise<OutreachResult>;
  recordResponse(
    input: { leadId: string; outcome: Outcome; platform?: Platform; note?: string; followUpDays?: number; optOut?: boolean },
    me: CurrentMember,
  ): Promise<ResponseResult>;
  moveLead(leadId: string, status: LeadStatus, me: CurrentMember): Promise<void>;
  addOutsideOutreach(input: OutsideOutreachRecord, me: CurrentMember): Promise<OutreachResult>;
  addNote(leadId: string, text: string, me: CurrentMember): Promise<void>;
  assign(leadIds: string[], ownerId: string | null, me: CurrentMember): Promise<number>;
  bulkStatus(leadIds: string[], status: LeadStatus, me: CurrentMember): Promise<number>;
  lock(leadId: string, minutes: number, me: CurrentMember): Promise<string | null>;
  addPerson(input: Required<Pick<AddPersonInput, "leadId" | "name">> & Omit<AddPersonInput, "leadId" | "name">, me: CurrentMember): Promise<string>;
  createTask(input: CreateTaskInput & { dueAt: string }, me: CurrentMember): Promise<string>;
  updateTask(input: { id: string; status?: "open" | "done" | "skipped"; snoozeDays?: number }, me: CurrentMember): Promise<void>;
  saveTemplate(
    input: { id?: string; name: string; platform: Platform; step: number; icpId: string | null; subject?: string; body: string },
    me: CurrentMember,
  ): Promise<string>;
  deleteTemplate(id: string, me: CurrentMember): Promise<void>;
  saveTemplateReview(id: string, review: MessageReview, me: CurrentMember): Promise<void>;
  saveDrafts(leadId: string, drafts: DraftToSave[], tone: Tone, model: string | null, me: CurrentMember): Promise<void>;
  updateDraft(id: string, subject: string | null, body: string, me: CurrentMember): Promise<void>;
  savePreferences(prefs: Preferences, me: CurrentMember): Promise<void>;
  /** Rows for Analytics: leads found in [from, to), messages sent and stage changes in [from, to). */
  analyticsRaw(fromIso: string, toIso: string, me: CurrentMember): Promise<AnalyticsRaw>;
}

/** The facts about a lead that drafting and message checks use. Business facts only. */
export type LeadBrief = {
  id: string;
  companyName: string | null;
  personName: string | null;
  personRole: string | null;
  country: string | null;
  city: string | null;
  icpId: string | null;
  icpName: string | null;
  icpDescription: string | null;
  intentType: string;
  summary: string | null;
  evidenceQuote: string | null;
  sourceKind: string;
  signalPostedAt: string | null;
  companyDescription: string | null;
  website: string | null;
};

/** Turns a Postgres/PostgREST error from our functions into a sentence for the user. */
export function friendlyDbError(error: { message?: string; code?: string } | null | undefined, fallback: string): string {
  const message = error?.message ?? "";
  const ours = /MADVERT_[A-Z_]+:\s*([\s\S]+)$/.exec(message);
  if (ours) return ours[1].trim();
  const locked = /locked by another rep until (.+)$/i.exec(message);
  if (locked) {
    const until = new Date(locked[1]);
    return `Another rep has locked this lead${Number.isNaN(until.getTime()) ? "" : ` until ${until.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}.`;
  }
  if (/only lock a lead for yourself/i.test(message)) return "You can only lock a lead for yourself.";
  if (error?.code === "42501" || /row-level security|permission denied/i.test(message)) {
    return "You don't have permission to do that. Ask a manager.";
  }
  if (/Could not find the function|schema cache|does not exist/i.test(message)) {
    return "The Phase 4 database update hasn't been applied yet. Run supabase/migrations/20261211000001_outreach.sql in the Supabase SQL editor (README → Phase 4).";
  }
  return fallback;
}

/** Midnight today in `timeZone`, as a UTC instant (for "today's" daily-limit counters). */
export function startOfDayIn(timeZone: string, now: Date = new Date()): Date {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    );
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    const offset = Math.round((asUtc - now.getTime()) / 60_000) * 60_000;
    return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
  } catch {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
}
