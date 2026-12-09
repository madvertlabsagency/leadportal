import { z } from "zod";
import { decisionMakerRank } from "@/lib/enrich/people";
import { feedRowSchema, mapFeedRow } from "@/lib/leads/feed-query";
import { linkedinPeopleSearchUrl } from "@/lib/leads/channels";
import { leadStatusSchema, type IcpSummary } from "@/lib/leads/types";
import { outcomeSchema, outreachActionSchema, platformSchema } from "./constants";
import { draftChannelSchema, taskKindSchema } from "./schemas";
import type {
  Actor,
  ActivityItem,
  CompanyCard,
  DraftItem,
  LeadExtras,
  LeadListItem,
  MemberOption,
  MessageReview,
  OutreachMessage,
  PersonCard,
  TaskItem,
  TemplateItem,
} from "./types";

/**
 * Database rows → UI types. Shared by the live (Supabase) and demo data sources, so both
 * render exactly the same way. Every parser tolerates missing optional columns.
 */

const text = z.string().nullable().optional().transform((v) => v ?? null);
const num = z.number().nullable().optional().transform((v) => v ?? 0);

export type MemberLookup = Map<string, MemberOption>;
export const actorOf = (members: MemberLookup, id: string | null | undefined): Actor => {
  if (!id) return null;
  const m = members.get(id);
  return { id, name: m?.name ?? "Former teammate" };
};

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------
export const LEAD_EXTRA_COLUMNS =
  "raw_signal_id, company_id, primary_contact_id, locked_by, locked_until, tags, is_dnc, outcome, outcome_at, outcome_platform, outcome_note, outreach_count, last_outreach_at, last_outreach_platform, next_follow_up_at, first_touch_at, last_activity_at, ai_reasoning, score_breakdown";

/** Columns the table and board need on top of FEED_SELECT. */
export const LEAD_LIST_EXTRA_COLUMNS =
  "outcome, outreach_count, last_outreach_at, last_outreach_platform, next_follow_up_at, last_activity_at, locked_by, locked_until";

const leadExtrasSchema = z.object({
  raw_signal_id: text,
  company_id: text,
  primary_contact_id: text,
  owner_id: text,
  locked_by: text,
  locked_until: text,
  tags: z.array(z.string()).nullable().optional().transform((v) => v ?? []),
  is_dnc: z.boolean().nullable().optional().transform((v) => v ?? false),
  outcome: outcomeSchema.nullable().optional().catch(null).transform((v) => v ?? null),
  outcome_at: text,
  outcome_platform: platformSchema.nullable().optional().catch(null).transform((v) => v ?? null),
  outcome_note: text,
  outreach_count: num,
  last_outreach_at: text,
  last_outreach_platform: platformSchema.nullable().optional().catch(null).transform((v) => v ?? null),
  next_follow_up_at: text,
  first_touch_at: text,
  last_activity_at: text,
  ai_reasoning: text,
  score_breakdown: z.record(z.string(), z.unknown()).nullable().optional().catch({}).transform((v) => v ?? {}),
});

export function mapLeadExtras(row: unknown, members: MemberLookup): LeadExtras & { rawSignalId: string | null } {
  const r = leadExtrasSchema.parse(row);
  return {
    rawSignalId: r.raw_signal_id,
    ownerId: r.owner_id,
    owner: actorOf(members, r.owner_id),
    lockedBy: actorOf(members, r.locked_by),
    lockedUntil: r.locked_until,
    tags: r.tags,
    isDnc: r.is_dnc,
    outcome: r.outcome,
    outcomeAt: r.outcome_at,
    outcomePlatform: r.outcome_platform,
    outcomeNote: r.outcome_note,
    outreachCount: r.outreach_count,
    lastOutreachAt: r.last_outreach_at,
    lastOutreachPlatform: r.last_outreach_platform,
    nextFollowUpAt: r.next_follow_up_at,
    firstTouchAt: r.first_touch_at,
    lastActivityAt: r.last_activity_at,
    aiReasoning: r.ai_reasoning,
    scoreBreakdown: r.score_breakdown,
    companyId: r.company_id,
    primaryContactId: r.primary_contact_id,
  };
}

export function mapLeadListItem(row: unknown, members: MemberLookup): LeadListItem {
  const lead = mapFeedRow(row);
  const extras = mapLeadExtras(row, members);
  return {
    ...lead,
    owner: extras.owner,
    outcome: extras.outcome,
    outreachCount: extras.outreachCount,
    lastOutreachAt: extras.lastOutreachAt,
    lastOutreachPlatform: extras.lastOutreachPlatform,
    nextFollowUpAt: extras.nextFollowUpAt,
    lastActivityAt: extras.lastActivityAt,
    lockedUntil: extras.lockedUntil,
    lockedBy: extras.lockedBy,
  };
}

export function mapLeadListItems(rows: unknown[], members: MemberLookup): LeadListItem[] {
  const out: LeadListItem[] = [];
  for (const row of rows) {
    try {
      out.push(mapLeadListItem(row, members));
    } catch (error) {
      console.error("[leads] skipped malformed lead row", error);
    }
  }
  return out;
}

export { feedRowSchema };

// ---------------------------------------------------------------------------
// Companies & people
// ---------------------------------------------------------------------------
export const companyRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: text,
  website: text,
  description: text,
  industry: text,
  country: text,
  city: text,
  address: text,
  email: text,
  phone: text,
  whatsapp: text,
  linkedin_url: text,
  x_url: text,
  instagram_url: text,
  facebook_url: text,
  enriched_at: text,
  enrichment: z.record(z.string(), z.unknown()).nullable().optional().catch({}).transform((v) => v ?? {}),
});
export const COMPANY_COLUMNS =
  "id, name, domain, website, description, industry, country, city, address, email, phone, whatsapp, linkedin_url, x_url, instagram_url, facebook_url, enriched_at, enrichment";

export function mapCompany(row: unknown): CompanyCard {
  const r = companyRowSchema.parse(row);
  const provenance: CompanyCard["provenance"] = {};
  for (const [key, value] of Object.entries(r.enrichment)) {
    if (key.startsWith("_") || !value || typeof value !== "object") continue;
    const v = value as { url?: unknown; source?: unknown };
    provenance[key] = {
      url: typeof v.url === "string" ? v.url : undefined,
      source: typeof v.source === "string" ? v.source : undefined,
    };
  }
  return {
    id: r.id,
    name: r.name,
    domain: r.domain,
    website: r.website,
    description: r.description,
    industry: r.industry,
    country: r.country,
    city: r.city,
    address: r.address,
    email: r.email,
    phone: r.phone,
    whatsapp: r.whatsapp,
    linkedinUrl: r.linkedin_url,
    xUrl: r.x_url,
    instagramUrl: r.instagram_url,
    facebookUrl: r.facebook_url,
    enrichedAt: r.enriched_at,
    provenance,
  };
}

export const contactRowSchema = z.object({
  id: z.string(),
  full_name: text,
  role: text,
  is_decision_maker: z.boolean().nullable().optional().transform((v) => v ?? false),
  email: text,
  email_status: z.enum(["public", "guessed", "mx_valid", "unknown", "provided"]).catch("unknown"),
  phone: text,
  whatsapp: text,
  linkedin_url: text,
  linkedin_confidence: z.enum(["exact", "search"]).nullable().optional().catch(null).transform((v) => v ?? null),
  data_source: text,
  source_url: text,
});
export const CONTACT_COLUMNS =
  "id, full_name, role, is_decision_maker, email, email_status, phone, whatsapp, linkedin_url, linkedin_confidence, data_source, source_url";

/** Decision makers first (founder → CEO → marketing head…), then the primary contact, then the rest. */
export function mapPeople(rows: unknown[], primaryId: string | null, companyName: string | null): PersonCard[] {
  const people: PersonCard[] = [];
  for (const row of rows) {
    const parsed = contactRowSchema.safeParse(row);
    if (!parsed.success || !parsed.data.full_name) continue;
    const r = parsed.data;
    const name = r.full_name!;
    people.push({
      id: r.id,
      name,
      role: r.role,
      isDecisionMaker: r.is_decision_maker || decisionMakerRank(r.role) !== null,
      isPrimary: r.id === primaryId,
      email: r.email,
      emailStatus: r.email_status,
      phone: r.phone,
      whatsapp: r.whatsapp,
      linkedinUrl: r.linkedin_confidence === "search" ? null : r.linkedin_url,
      linkedinConfidence: r.linkedin_url ? (r.linkedin_confidence === "search" ? "search" : "exact") : null,
      linkedinSearchUrl: linkedinPeopleSearchUrl(name, companyName),
      source: r.data_source,
      sourceUrl: r.source_url,
    });
  }
  const rank = (p: PersonCard) => decisionMakerRank(p.role) ?? (p.isDecisionMaker ? 6 : 9);
  return people.sort((a, b) => rank(a) - rank(b) || Number(b.isPrimary) - Number(a.isPrimary) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Outreach log, tasks, activity, drafts, templates
// ---------------------------------------------------------------------------
export const MESSAGE_COLUMNS =
  "id, lead_id, platform, action, step, recipient_name, recipient_role, subject, message, sent_at, logged_outside, sent_by, ai_score";

const messageRowSchema = z.object({
  id: z.string(),
  lead_id: z.string(),
  platform: platformSchema.catch("other"),
  action: outreachActionSchema.catch("message"),
  step: num,
  recipient_name: text,
  recipient_role: text,
  subject: text,
  message: text,
  sent_at: z.string(),
  logged_outside: z.boolean().nullable().optional().transform((v) => v ?? false),
  sent_by: text,
  ai_score: z.number().nullable().optional().transform((v) => v ?? null),
});

export function mapMessage(row: unknown, members: MemberLookup): OutreachMessage {
  const r = messageRowSchema.parse(row);
  return {
    id: r.id,
    leadId: r.lead_id,
    platform: r.platform,
    action: r.action,
    step: r.step || 1,
    recipientName: r.recipient_name,
    recipientRole: r.recipient_role,
    subject: r.subject,
    message: r.message,
    sentAt: r.sent_at,
    loggedOutside: r.logged_outside,
    sentBy: actorOf(members, r.sent_by),
    aiScore: r.ai_score,
  };
}

export const TASK_COLUMNS = "id, lead_id, assignee_id, kind, reason, title, notes, due_at, status, completed_at";
export const TASK_LEAD_EMBED =
  "lead:leads ( company_name, person_name, status, last_outreach_platform, outreach_count )";

const taskRowSchema = z.object({
  id: z.string(),
  lead_id: text,
  assignee_id: text,
  kind: taskKindSchema.catch("other"),
  reason: z.enum(["no_reply", "next_step"]).nullable().optional().catch(null).transform((v) => v ?? null),
  title: z.string(),
  notes: text,
  due_at: z.string(),
  status: z.enum(["open", "done", "skipped"]).catch("open"),
  completed_at: text,
  lead: z
    .union([
      z.object({
        company_name: text,
        person_name: text,
        status: leadStatusSchema.nullable().optional().catch(null),
        last_outreach_platform: platformSchema.nullable().optional().catch(null),
        outreach_count: num,
      }),
      z.array(z.any()),
    ])
    .nullable()
    .optional()
    .transform((v) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))),
});

export function mapTask(row: unknown, members: MemberLookup): TaskItem {
  const r = taskRowSchema.parse(row);
  const lead = r.lead as
    | { company_name: string | null; person_name: string | null; status?: string | null; last_outreach_platform?: string | null; outreach_count?: number }
    | null;
  return {
    id: r.id,
    leadId: r.lead_id,
    leadTitle: lead?.company_name ?? lead?.person_name ?? null,
    leadPerson: lead?.company_name ? (lead?.person_name ?? null) : null,
    leadStatus: (lead?.status as TaskItem["leadStatus"]) ?? null,
    lastPlatform: (lead?.last_outreach_platform as TaskItem["lastPlatform"]) ?? null,
    outreachCount: lead?.outreach_count ?? 0,
    kind: r.kind,
    reason: r.reason,
    title: r.title,
    notes: r.notes,
    dueAt: r.due_at,
    status: r.status,
    completedAt: r.completed_at,
    assignee: actorOf(members, r.assignee_id),
  };
}

const eventRowSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  type: z.string(),
  actor_id: text,
  from_value: text,
  to_value: text,
  payload: z.record(z.string(), z.unknown()).nullable().optional().catch({}).transform((v) => v ?? {}),
  created_at: z.string(),
});

export function mapEvent(row: unknown, members: MemberLookup): ActivityItem {
  const r = eventRowSchema.parse(row);
  return {
    id: r.id,
    type: r.type,
    actor: actorOf(members, r.actor_id),
    fromValue: r.from_value,
    toValue: r.to_value,
    payload: r.payload,
    createdAt: r.created_at,
  };
}

const draftRowSchema = z.object({
  id: z.string(),
  channel: draftChannelSchema,
  tone: z.string().catch("friendly"),
  subject: text,
  body: z.string(),
  is_edited: z.boolean().nullable().optional().transform((v) => v ?? false),
  model: text,
  updated_at: z.string(),
});

/** Newest draft per channel. */
export function mapDrafts(rows: unknown[]): DraftItem[] {
  const byChannel = new Map<string, DraftItem>();
  for (const row of rows) {
    const parsed = draftRowSchema.safeParse(row);
    if (!parsed.success) continue;
    const r = parsed.data;
    const current = byChannel.get(r.channel);
    if (current && current.updatedAt >= r.updated_at) continue;
    byChannel.set(r.channel, {
      id: r.id,
      channel: r.channel,
      tone: r.tone,
      subject: r.subject,
      body: r.body,
      isEdited: r.is_edited,
      model: r.model,
      updatedAt: r.updated_at,
    });
  }
  return [...byChannel.values()];
}

export const TEMPLATE_COLUMNS =
  "id, name, platform, step, icp_id, subject, body, review, review_score, uses, created_by, updated_at, is_archived";

const reviewSchema = z
  .object({
    score: z.number(),
    verdict: z.string(),
    checks: z.array(z.object({ key: z.string(), label: z.string(), score: z.number(), note: z.string() })).catch([]),
    strengths: z.array(z.string()).catch([]),
    issues: z.array(z.string()).catch([]),
    improved: z.string().nullable().catch(null),
    improvedSubject: z.string().nullable().catch(null),
    mode: z.enum(["ai", "rules"]).catch("rules"),
    model: z.string().nullable().catch(null),
    checkedAt: z.string(),
  })
  .nullable()
  .optional()
  .catch(null)
  .transform((v) => (v ?? null) as MessageReview | null);

const templateRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  platform: platformSchema.catch("other"),
  step: num,
  icp_id: text,
  subject: text,
  body: z.string(),
  review: reviewSchema,
  review_score: z.number().nullable().optional().transform((v) => v ?? null),
  uses: num,
  created_by: text,
  updated_at: z.string(),
});

export function mapTemplate(
  row: unknown,
  members: MemberLookup,
  icps: IcpSummary[],
  me: { id: string; isManager: boolean },
): TemplateItem {
  const r = templateRowSchema.parse(row);
  return {
    id: r.id,
    name: r.name,
    platform: r.platform,
    step: r.step || 1,
    icp: icps.find((i) => i.id === r.icp_id) ?? null,
    subject: r.subject,
    body: r.body,
    review: r.review,
    reviewScore: r.review_score,
    uses: r.uses,
    createdBy: actorOf(members, r.created_by),
    updatedAt: r.updated_at,
    canEdit: me.isManager || r.created_by === me.id,
  };
}

export function parseMessageReview(value: unknown): MessageReview | null {
  return reviewSchema.parse(value);
}
