import { z } from "zod";
import { buildContactChannels } from "./channels";
import {
  intentTypeSchema,
  leadStatusSchema,
  scoreTierSchema,
  urgencySchema,
  type FeedLead,
  type IcpSummary,
} from "./types";

/** PostgREST select for one feed card: the lead + ICP + company + primary contact in one round trip. */
export const FEED_SELECT = `
  id, created_at, company_name, person_name, person_role, country, city,
  intent_type, intent_score, urgency, lead_score, score_tier, summary, evidence_quote,
  source_kind, source_url, signal_posted_at, status, owner_id, is_sample,
  icp:icps ( id, slug, name, color ),
  company:companies ( website, domain, email, phone, whatsapp, linkedin_url, x_url, instagram_url, facebook_url, enriched_at ),
  contact:contacts!primary_contact_id ( email, email_status, phone, whatsapp, linkedin_url, linkedin_confidence, x_url, instagram_url )
`.replace(/\s+/g, " ").trim();

export const FEED_PAGE_SIZE = 40;

const nullableText = z.string().nullable().optional().transform((v) => v ?? null);

/** PostgREST returns a to-one embed as an object, but tolerate an array too. */
function toOne<T extends z.ZodType>(schema: T) {
  return z
    .union([schema, z.array(schema)])
    .nullable()
    .optional()
    .transform((v) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null)));
}

const icpEmbed = z.object({ id: z.string(), slug: z.string(), name: z.string(), color: z.string() });
const companyEmbed = z.object({
  website: nullableText,
  domain: nullableText,
  email: nullableText,
  phone: nullableText,
  whatsapp: nullableText,
  linkedin_url: nullableText,
  x_url: nullableText,
  instagram_url: nullableText,
  facebook_url: nullableText,
  enriched_at: nullableText,
});
const contactEmbed = z.object({
  email: nullableText,
  email_status: nullableText,
  phone: nullableText,
  whatsapp: nullableText,
  linkedin_url: nullableText,
  linkedin_confidence: nullableText,
  x_url: nullableText,
  instagram_url: nullableText,
});

export const feedRowSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  company_name: nullableText,
  person_name: nullableText,
  person_role: nullableText,
  country: nullableText,
  city: nullableText,
  intent_type: intentTypeSchema.catch("other"),
  intent_score: z.number(),
  urgency: urgencySchema.catch("medium"),
  lead_score: z.number(),
  score_tier: scoreTierSchema.catch("cold"),
  summary: nullableText,
  evidence_quote: nullableText,
  source_kind: z.string(),
  source_url: nullableText,
  signal_posted_at: nullableText,
  status: leadStatusSchema.catch("new"),
  owner_id: nullableText,
  is_sample: z.boolean().optional().default(false),
  icp: toOne(icpEmbed),
  company: toOne(companyEmbed),
  contact: toOne(contactEmbed),
});
export type FeedRow = z.input<typeof feedRowSchema>;

export function mapFeedRow(input: unknown): FeedLead {
  const row = feedRowSchema.parse(input);
  const icp: IcpSummary | null = row.icp;
  return {
    id: row.id,
    createdAt: row.created_at,
    companyName: row.company_name,
    personName: row.person_name,
    personRole: row.person_role,
    country: row.country,
    city: row.city,
    icp,
    intentType: row.intent_type,
    intentScore: row.intent_score,
    urgency: row.urgency,
    leadScore: row.lead_score,
    scoreTier: row.score_tier,
    summary: row.summary,
    evidenceQuote: row.evidence_quote,
    sourceKind: row.source_kind,
    sourceUrl: row.source_url,
    signalPostedAt: row.signal_posted_at,
    status: row.status,
    ownerId: row.owner_id,
    isSample: row.is_sample,
    enrichment: row.company ? (row.company.enriched_at ? "done" : "pending") : null,
    channels: buildContactChannels({
      company: row.company,
      contact: row.contact,
      personName: row.person_name,
      companyName: row.company_name,
      sourceUrl: row.source_url,
    }),
  };
}

/** Maps a page of rows, skipping (and logging) any row that fails validation instead of breaking the feed. */
export function mapFeedRows(rows: unknown[]): FeedLead[] {
  const leads: FeedLead[] = [];
  for (const row of rows) {
    try {
      leads.push(mapFeedRow(row));
    } catch (error) {
      console.error("[feed] skipped malformed lead row", error);
    }
  }
  return leads;
}
