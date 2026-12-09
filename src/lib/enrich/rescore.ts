import type { SupabaseClient } from "@supabase/supabase-js";
import { buildContactChannels, countReachableChannels } from "@/lib/leads/channels";
import { scoreLead, type ScoringConfig } from "@/lib/leads/scoring";
import type { Channel } from "@/lib/leads/types";
import { decisionMakerRank } from "./people";

/**
 * Recomputes the contact channels and Lead Score of a company's leads from what is stored now
 * (company + primary contact). Called after enrichment, and when a new lead joins an enriched company.
 * Leads without a contact get the company's best decision maker as their primary contact.
 */

export const COMPANY_CHANNEL_FIELDS = "id, name, website, domain, email, phone, whatsapp, linkedin_url, x_url, instagram_url, facebook_url";
export const CONTACT_FIELDS =
  "id, full_name, role, is_decision_maker, email, email_status, phone, whatsapp, linkedin_url, linkedin_confidence, x_url, instagram_url";

type ContactRow = {
  id: string;
  full_name: string | null;
  role: string | null;
  is_decision_maker: boolean;
  email: string | null;
  email_status: string | null;
  phone: string | null;
  whatsapp: string | null;
  linkedin_url: string | null;
  linkedin_confidence: string | null;
  x_url: string | null;
  instagram_url: string | null;
};

type LeadRow = {
  id: string;
  intent_score: number;
  signal_posted_at: string | null;
  country: string | null;
  icp_id: string | null;
  primary_contact_id: string | null;
  person_name: string | null;
  person_role: string | null;
  company_name: string | null;
  source_url: string | null;
  score_breakdown: Record<string, unknown> | null;
};

export type RescoreOptions = {
  scoring: ScoringConfig;
  /** The contact to give leads that have none (default: the company's highest-ranked decision maker). */
  bestContactId?: string | null;
  /** Only these leads (default: every lead of the company). */
  leadIds?: string[];
  now?: Date;
};

export async function rescoreCompanyLeads(db: SupabaseClient, companyId: string, options: RescoreOptions): Promise<number> {
  const company = await db.from("companies").select(COMPANY_CHANNEL_FIELDS).eq("id", companyId).maybeSingle();
  if (company.error || !company.data) return 0;

  let leadQuery = db
    .from("leads")
    .select("id, intent_score, signal_posted_at, country, icp_id, primary_contact_id, person_name, person_role, company_name, source_url, score_breakdown")
    .eq("company_id", companyId);
  if (options.leadIds?.length) leadQuery = leadQuery.in("id", options.leadIds);
  const leads = await leadQuery.limit(200);
  if (leads.error) throw new Error(`Could not load leads to re-score: ${leads.error.message}`);
  const rows = (leads.data ?? []) as LeadRow[];
  if (rows.length === 0) return 0;

  const contacts = await db.from("contacts").select(CONTACT_FIELDS).eq("company_id", companyId).limit(50);
  if (contacts.error) throw new Error(`Could not load contacts: ${contacts.error.message}`);
  const byId = new Map(((contacts.data ?? []) as ContactRow[]).map((c) => [c.id, c]));
  // Contacts linked to a lead may belong to no company (the poster of a post): fetch those too.
  const missing = [...new Set(rows.map((l) => l.primary_contact_id).filter((id): id is string => !!id && !byId.has(id)))];
  if (missing.length) {
    const extra = await db.from("contacts").select(CONTACT_FIELDS).in("id", missing);
    for (const c of (extra.data ?? []) as ContactRow[]) byId.set(c.id, c);
  }
  const rank = (c: ContactRow) => (c.is_decision_maker ? (decisionMakerRank(c.role) ?? 8) : 99);
  const best = options.bestContactId
    ? (byId.get(options.bestContactId) ?? null)
    : ([...byId.values()].filter((c) => c.is_decision_maker).sort((a, b) => rank(a) - rank(b))[0] ?? null);

  const icpIds = [...new Set(rows.map((l) => l.icp_id).filter((id): id is string => !!id))];
  const icps = icpIds.length ? await db.from("icps").select("id, countries").in("id", icpIds) : { data: [] as { id: string; countries: string[] }[] };
  const countries = new Map(((icps.data ?? []) as { id: string; countries: string[] }[]).map((i) => [i.id, i.countries ?? []]));

  let updated = 0;
  for (const lead of rows) {
    const contact = (lead.primary_contact_id ? byId.get(lead.primary_contact_id) : null) ?? (!lead.primary_contact_id ? best : null);
    const personName = lead.person_name ?? contact?.full_name ?? null;
    const channels = buildContactChannels({
      company: company.data,
      contact,
      personName,
      companyName: lead.company_name ?? (company.data.name as string),
      sourceUrl: lead.source_url,
    });
    const breakdown = scoreLead(
      {
        intentScore: lead.intent_score,
        postedAt: lead.signal_posted_at ? new Date(lead.signal_posted_at) : null,
        now: options.now,
        country: lead.country,
        icpCountries: lead.icp_id ? (countries.get(lead.icp_id) ?? []) : [],
        reachableChannels: countReachableChannels(channels),
      },
      options.scoring,
    );
    const found = (Object.entries(channels) as [Channel, unknown][]).filter(([k, v]) => v !== null && k !== "post").map(([k]) => k);
    const patch: Record<string, unknown> = {
      channels: found,
      lead_score: breakdown.score,
      score_tier: breakdown.tier,
      score_breakdown: { ...breakdown, enriched: true },
    };
    if (!lead.primary_contact_id && contact) {
      patch.primary_contact_id = contact.id;
      if (!lead.person_name) patch.person_name = contact.full_name;
      if (!lead.person_role) patch.person_role = contact.role;
    }
    const res = await db.from("leads").update(patch).eq("id", lead.id);
    if (res.error) throw new Error(`Could not re-score lead: ${res.error.message}`);
    updated++;
  }
  return updated;
}
