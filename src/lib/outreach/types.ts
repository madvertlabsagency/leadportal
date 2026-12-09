import type { FeedLead, IcpSummary, LeadStatus } from "@/lib/leads/types";
import type { Role } from "@/lib/team/schemas";
import type { DailyLimitKey, DailyLimits, Outcome, OutreachAction, Platform } from "./constants";
import type { DraftChannel, TaskKind, Tone } from "./schemas";

export type MemberOption = { id: string; name: string; role: Role; isActive: boolean };
export type Actor = { id: string; name: string } | null;

export type EmailStatus = "public" | "guessed" | "mx_valid" | "unknown" | "provided";

/** A person at the company: decision makers first. */
export type PersonCard = {
  id: string;
  name: string;
  role: string | null;
  isDecisionMaker: boolean;
  isPrimary: boolean;
  email: string | null;
  emailStatus: EmailStatus;
  phone: string | null;
  whatsapp: string | null;
  linkedinUrl: string | null;
  linkedinConfidence: "exact" | "search" | null;
  /** Always available: a LinkedIn people search for "name company". */
  linkedinSearchUrl: string | null;
  source: string | null;
  sourceUrl: string | null;
};

export type Provenance = { source?: string; url?: string };

export type CompanyCard = {
  id: string;
  name: string;
  domain: string | null;
  website: string | null;
  description: string | null;
  industry: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  linkedinUrl: string | null;
  xUrl: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  enrichedAt: string | null;
  /** Where each field was found (companies.enrichment). */
  provenance: Record<string, Provenance>;
};

export type OutreachMessage = {
  id: string;
  leadId: string;
  platform: Platform;
  action: OutreachAction;
  step: number;
  recipientName: string | null;
  recipientRole: string | null;
  subject: string | null;
  message: string | null;
  sentAt: string;
  loggedOutside: boolean;
  sentBy: Actor;
  aiScore: number | null;
};

export type TaskItem = {
  id: string;
  leadId: string | null;
  leadTitle: string | null;
  leadPerson: string | null;
  leadStatus: LeadStatus | null;
  lastPlatform: Platform | null;
  outreachCount: number;
  kind: TaskKind;
  reason: "no_reply" | "next_step" | null;
  title: string;
  notes: string | null;
  dueAt: string;
  status: "open" | "done" | "skipped";
  completedAt: string | null;
  assignee: Actor;
};

export type ActivityItem = {
  id: string;
  type: string;
  actor: Actor;
  fromValue: string | null;
  toValue: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
};

export type DraftItem = {
  id: string;
  channel: DraftChannel;
  tone: Tone | string;
  subject: string | null;
  body: string;
  isEdited: boolean;
  model: string | null;
  updatedAt: string;
};

export type MessageReview = {
  score: number;
  verdict: string;
  /** 0–10 each. */
  checks: { key: string; label: string; score: number; note: string }[];
  strengths: string[];
  issues: string[];
  improved: string | null;
  improvedSubject: string | null;
  mode: "ai" | "rules";
  model: string | null;
  checkedAt: string;
  costUsd?: number;
};

export type TemplateItem = {
  id: string;
  name: string;
  platform: Platform;
  step: number;
  icp: IcpSummary | null;
  subject: string | null;
  body: string;
  review: MessageReview | null;
  reviewScore: number | null;
  uses: number;
  createdBy: Actor;
  updatedAt: string;
  canEdit: boolean;
};

/** Extra fields the detail page and table need on top of the feed card. */
export type LeadExtras = {
  ownerId: string | null;
  owner: Actor;
  lockedBy: Actor;
  lockedUntil: string | null;
  tags: string[];
  isDnc: boolean;
  outcome: Outcome | null;
  outcomeAt: string | null;
  outcomePlatform: Platform | null;
  outcomeNote: string | null;
  outreachCount: number;
  lastOutreachAt: string | null;
  lastOutreachPlatform: Platform | null;
  nextFollowUpAt: string | null;
  firstTouchAt: string | null;
  lastActivityAt: string | null;
  aiReasoning: string | null;
  scoreBreakdown: Record<string, unknown>;
  companyId: string | null;
  primaryContactId: string | null;
};

export type LeadSignal = {
  title: string | null;
  body: string | null;
  author: string | null;
  url: string | null;
  postedAt: string | null;
};

export type OutreachSettings = {
  followUpDays: number[];
  dailyLimits: DailyLimits;
  brandName: string;
  timezone: string;
};

export type DailyUsage = Record<DailyLimitKey, number>;

export type LeadDetail = {
  mode: "live" | "demo";
  lead: FeedLead & LeadExtras;
  signal: LeadSignal | null;
  company: CompanyCard | null;
  people: PersonCard[];
  messages: OutreachMessage[];
  tasks: TaskItem[];
  activity: ActivityItem[];
  drafts: DraftItem[];
  team: MemberOption[];
  templates: TemplateItem[];
  icps: IcpSummary[];
  me: { id: string; role: Role; name: string };
  /** The signed-in rep may log outreach / move this lead (manager, owner, or unowned). */
  canWork: boolean;
  settings: OutreachSettings;
  usageToday: DailyUsage;
  aiAvailable: boolean;
  /** Why AI is off (no key, budget used up, rules-only mode…), shown next to AI buttons. */
  aiNote?: string | null;
};

/** A row in the Leads table and a card on the Pipeline board. */
export type LeadListItem = FeedLead & {
  owner: Actor;
  outcome: Outcome | null;
  outreachCount: number;
  lastOutreachAt: string | null;
  lastOutreachPlatform: Platform | null;
  nextFollowUpAt: string | null;
  lastActivityAt: string | null;
  lockedUntil: string | null;
  lockedBy: Actor;
};

export type OutreachLogItem = OutreachMessage & {
  leadTitle: string;
  leadStatus: LeadStatus;
  leadOutcome: Outcome | null;
  nextFollowUpAt: string | null;
};
