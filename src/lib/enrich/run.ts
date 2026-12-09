import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PoliteHttp } from "@/connectors/http";
import { log } from "@/lib/log";
import type { AiUsage } from "@/lib/pipeline/classify-ai";
import { isDoNotContact } from "@/lib/pipeline/dnc";
import { currentAiMode, loadPipelineContext, type PipelineContext } from "@/lib/pipeline/process";
import { createWebSearch } from "@/lib/pipeline/web-search";
import { createPeopleAi } from "./ai-people";
import { createDnsChecks } from "./dns";
import { enrichCompany, type CompanyField, type EnrichDeps, type EnrichResult } from "./enrich-company";
import { sameName } from "./people";
import { CONTACT_FIELDS, rescoreCompanyLeads } from "./rescore";
import { createCompanySearch } from "./search";
import { parseEnrichmentSettings, type EnrichmentSettings } from "./settings";

/**
 * The enrichment queue. Each scheduler tick, after new signals are processed, companies that have a
 * lead but haven't been enriched are claimed (newest first), enriched from public sources, saved
 * with per-field provenance, and their leads re-scored. The feed updates live (realtime UPDATE).
 *
 * State lives in `companies.enriched_at` and `companies.enrichment._job` (lock, attempts, back-off),
 * so no extra table is needed. Values already on a company are never overwritten.
 */

export type EnrichmentRunSummary = {
  attempted: number;
  enriched: number;
  noWebsite: number;
  failed: number;
  leadsUpdated: number;
  searches: number;
  skipped: string | null;
};

const MAX_ATTEMPTS = 3;
const LOCK_MS = 4 * 60_000;
const MIN_COMPANY_MS = 10_000;

const COMPANY_SELECT =
  "id, name, domain, website, country, city, address, email, phone, whatsapp, linkedin_url, x_url, instagram_url, facebook_url, description, enrichment, enriched_at, updated_at";

const jobSchema = z
  .object({
    locked_until: z.string().nullable().optional(),
    next_attempt_at: z.string().nullable().optional(),
    attempts: z.number().int().min(0).optional().default(0),
    last_error: z.string().nullable().optional(),
  })
  .catch({ attempts: 0 });
type Job = z.infer<typeof jobSchema>;

const companyRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string().nullable(),
  website: z.string().nullable(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  address: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  linkedin_url: z.string().nullable(),
  x_url: z.string().nullable(),
  instagram_url: z.string().nullable(),
  facebook_url: z.string().nullable(),
  description: z.string().nullable(),
  enrichment: z.record(z.string(), z.unknown()).catch({}),
  enriched_at: z.string().nullable(),
  updated_at: z.string(),
  leads: z.array(z.object({ id: z.string(), source_url: z.string().nullable() })).optional().default([]),
});
type CompanyRow = z.infer<typeof companyRowSchema>;

const today = () => new Date().toISOString().slice(0, 10);
const jobOf = (row: { enrichment: Record<string, unknown> }): Job => jobSchema.parse(row.enrichment._job ?? {});

export async function loadEnrichmentSettings(db: SupabaseClient): Promise<EnrichmentSettings> {
  const row = await db.from("settings").select("value").eq("key", "enrichment").maybeSingle();
  return parseEnrichmentSettings(row.data?.value);
}

async function recordUsage(db: SupabaseClient, ctx: PipelineContext, usage: AiUsage) {
  ctx.monthSpendUsd += usage.costUsd;
  const { error } = await db.from("ai_usage").insert({
    model: usage.model,
    purpose: "enrich",
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    cache_read_tokens: usage.cacheReadTokens,
    cache_write_tokens: usage.cacheWriteTokens,
    cost_usd: Number(usage.costUsd.toFixed(6)),
  });
  if (error) log.error("enrich.ai_usage_insert_failed", { error: error.message });
}

/** Companies with a visible lead that still need enriching, newest first, not locked or backing off. */
async function loadQueue(db: SupabaseClient, limit: number, companyId?: string): Promise<CompanyRow[]> {
  let query = db
    .from("companies")
    .select(`${COMPANY_SELECT}, leads!inner(id, source_url)`)
    .is("enriched_at", null)
    .eq("leads.is_dnc", false)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (companyId) query = query.eq("id", companyId);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load the enrichment queue: ${error.message}`);
  const now = Date.now();
  const rows: CompanyRow[] = [];
  for (const raw of data ?? []) {
    const parsed = companyRowSchema.safeParse(raw);
    if (!parsed.success) continue;
    const job = jobOf(parsed.data);
    if (job.locked_until && Date.parse(job.locked_until) > now) continue;
    if (job.next_attempt_at && Date.parse(job.next_attempt_at) > now) continue;
    rows.push(parsed.data);
  }
  return rows;
}

/** Optimistic claim: succeeds only if nobody else touched the company since we read it. */
async function claim(db: SupabaseClient, row: CompanyRow): Promise<CompanyRow | null> {
  const job = jobOf(row);
  const next: Job = { ...job, attempts: job.attempts + 1, locked_until: new Date(Date.now() + LOCK_MS).toISOString() };
  const res = await db
    .from("companies")
    .update({ enrichment: { ...row.enrichment, _job: next } })
    .eq("id", row.id)
    .eq("updated_at", row.updated_at)
    .is("enriched_at", null)
    .select("updated_at");
  if (res.error || !res.data?.length) return null;
  return { ...row, enrichment: { ...row.enrichment, _job: next }, updated_at: res.data[0].updated_at as string };
}

async function giveUp(db: SupabaseClient, row: CompanyRow, reason: string) {
  const { _job, ...rest } = row.enrichment;
  void _job;
  await db
    .from("companies")
    .update({ enriched_at: new Date().toISOString(), enrichment: { ...rest, status: "failed", error: reason.slice(0, 300) } })
    .eq("id", row.id);
}

async function backOff(db: SupabaseClient, row: CompanyRow, reason: string) {
  const job = jobOf(row);
  if (job.attempts >= MAX_ATTEMPTS) return giveUp(db, row, reason);
  const delayMin = 20 * 2 ** Math.max(0, job.attempts - 1);
  await db
    .from("companies")
    .update({
      enrichment: {
        ...row.enrichment,
        _job: { ...job, locked_until: null, next_attempt_at: new Date(Date.now() + delayMin * 60_000).toISOString(), last_error: reason.slice(0, 300) },
      },
    })
    .eq("id", row.id);
}

const FIELD_COLUMNS: CompanyField[] = ["email", "phone", "whatsapp", "address", "linkedin_url", "x_url", "instagram_url", "facebook_url", "description", "country", "city"];

/** Writes the result: company fields (only where empty) + provenance, decision makers, DNC, re-score. */
export async function saveEnrichment(
  db: SupabaseClient,
  row: CompanyRow,
  result: EnrichResult,
  ctx: Pick<PipelineContext, "scoring">,
): Promise<{ leadsUpdated: number; companyId: string }> {
  const at = new Date().toISOString();
  let target: CompanyRow = row;

  // The website belongs to a company we already know (found under another name): merge into it.
  if (result.domain && !row.domain) {
    const other = await db.from("companies").select(COMPANY_SELECT).eq("domain", result.domain).neq("id", row.id).maybeSingle();
    if (other.data) {
      const parsed = companyRowSchema.parse({ ...other.data, leads: [] });
      const moved = await db.from("leads").update({ company_id: parsed.id }).eq("company_id", row.id);
      if (moved.error) throw new Error(`Could not merge companies: ${moved.error.message}`);
      await db.from("contacts").update({ company_id: parsed.id }).eq("company_id", row.id);
      const { _job, ...rest } = row.enrichment;
      void _job;
      await db.from("companies").update({ enriched_at: at, enrichment: { ...rest, status: "merged", merged_into: parsed.id } }).eq("id", row.id);
      target = parsed;
    }
  }

  const { _job, ...previous } = target.enrichment;
  void _job;
  const patch: Record<string, unknown> = { enriched_at: at };
  const provenance: Record<string, unknown> = { ...previous };
  if (result.website && !target.website) {
    patch.website = result.website;
    provenance.website = { source: result.websiteVia === "search" ? "web search" : "company website", url: result.website, at, via: result.websiteVia };
  }
  if (result.domain && !target.domain) patch.domain = result.domain;
  for (const field of FIELD_COLUMNS) {
    const found = result.fields[field];
    if (!found || target[field]) continue;
    patch[field] = found.value;
    provenance[field] = { source: found.source, url: found.url, at };
  }
  patch.enrichment = {
    ...provenance,
    status: result.status,
    website_via: result.websiteVia,
    pages: result.pagesRead,
    notes: result.notes,
    mx: result.mx,
    email_pattern: result.emailPattern,
    people_found: result.people.length,
    ...(result.searches > 0 ? { searched_on: today(), searches: result.searches } : {}),
    enriched_by: "portal bot (public pages only)",
  };

  let saved = await db.from("companies").update(patch).eq("id", target.id);
  if (saved.error?.code === "23505" && patch.domain) {
    // Another run saved this domain on a different company in the meantime: keep ours domain-less.
    delete patch.domain;
    saved = await db.from("companies").update(patch).eq("id", target.id);
  }
  if (saved.error) throw new Error(`Could not save company: ${saved.error.message}`);

  // Decision makers: update a matching contact's empty fields, otherwise add them.
  const existing = await db.from("contacts").select(CONTACT_FIELDS).eq("company_id", target.id).limit(50);
  const contacts = (existing.data ?? []) as {
    id: string;
    full_name: string | null;
    role: string | null;
    email: string | null;
    email_status: string | null;
    linkedin_url: string | null;
    linkedin_confidence: string | null;
    is_decision_maker: boolean;
  }[];
  let bestContactId: string | null = null;
  for (const person of result.people) {
    const match = contacts.find((c) => c.full_name && sameName(c.full_name, person.name));
    if (match) {
      const update: Record<string, unknown> = { is_decision_maker: true };
      if (!match.role && person.role) update.role = person.role;
      const better = person.emailStatus === "public" && match.email_status !== "public";
      if (person.email && (!match.email || better)) {
        update.email = person.email;
        update.email_status = person.emailStatus;
      }
      if (person.linkedinUrl && (!match.linkedin_url || (person.linkedinConfidence === "exact" && match.linkedin_confidence !== "exact"))) {
        update.linkedin_url = person.linkedinUrl;
        update.linkedin_confidence = person.linkedinConfidence;
      }
      await db.from("contacts").update(update).eq("id", match.id);
      bestContactId ??= match.id;
      continue;
    }
    const inserted = await db
      .from("contacts")
      .insert({
        company_id: target.id,
        full_name: person.name,
        role: person.role,
        is_decision_maker: true,
        email: person.email,
        email_status: person.emailStatus ?? "unknown",
        linkedin_url: person.linkedinUrl,
        linkedin_confidence: person.linkedinConfidence,
        data_source: person.dataSource,
        source_url: person.sourceUrl,
      })
      .select("id")
      .single();
    if (inserted.error) throw new Error(`Could not save contact: ${inserted.error.message}`);
    bestContactId ??= inserted.data.id as string;
  }

  // New details may match the Do-Not-Contact list: hide the company's leads if so.
  const dnc = await isDoNotContact(db, {
    domains: [result.domain],
    emails: [result.fields.email?.value, ...result.people.filter((p) => p.emailStatus === "public").map((p) => p.email)],
    phones: [result.fields.phone?.value, result.fields.whatsapp?.value],
  });
  if (dnc) await db.from("leads").update({ is_dnc: true }).eq("company_id", target.id);

  const leadsUpdated = await rescoreCompanyLeads(db, target.id, { scoring: ctx.scoring, bestContactId });
  return { leadsUpdated, companyId: target.id };
}

/** Builds the network, DNS and AI helpers for one run, within the AI budget and daily search cap. */
async function buildDeps(
  db: SupabaseClient,
  ctx: PipelineContext,
  settings: EnrichmentSettings,
  deadline: number,
): Promise<{ deps: EnrichDeps; searchesLeft: { n: number } }> {
  const mode = currentAiMode(ctx);
  const ai = mode.mode === "ai" && ctx.apiKey ? ctx.apiKey : null;
  const remaining = () => ctx.ai.monthly_budget_usd - ctx.monthSpendUsd;

  let searchedToday = 0;
  if (ai && settings.web_search && settings.max_searches_per_day > 0) {
    const counted = await db.from("companies").select("id", { count: "exact", head: true }).eq("enrichment->>searched_on", today());
    searchedToday = counted.count ?? 0;
  }
  const searchesLeft = { n: Math.max(0, settings.max_searches_per_day - searchedToday) };

  const peopleAi = ai && settings.ai_people ? createPeopleAi({ apiKey: ai, model: ctx.ai.classify_model, onUsage: (u) => recordUsage(db, ctx, u) }) : null;
  const companySearch =
    ai && settings.web_search
      ? createCompanySearch(
          createWebSearch({
            apiKey: ai,
            model: ctx.ai.classify_model,
            deadline: deadline - 1_000,
            onUsage: (u) => recordUsage(db, ctx, u),
          }),
        )
      : null;
  const dns = createDnsChecks();

  const deps: EnrichDeps = {
    http: new PoliteHttp({ deadline: deadline - 1_500, timeoutMs: 10_000, retries: 1 }),
    hostResolves: dns.hostResolves,
    mx: dns.mx,
    peopleAi: peopleAi
      ? async (input) => (remaining() > 0.01 ? peopleAi(input) : [])
      : null,
    search: companySearch
      ? async (input) => {
          // Re-checked per company: the cap and the budget can run out mid-run.
          if (searchesLeft.n <= 0 || remaining() < 0.05) return { website: null, people: [], searches: 0 };
          searchesLeft.n--;
          return companySearch(input);
        }
      : null,
    settings,
    timeLeft: () => deadline - Date.now(),
  };
  return { deps, searchesLeft };
}

export async function enrichPending(
  db: SupabaseClient,
  options: { deadline: number; ctx?: PipelineContext; companyId?: string; limit?: number },
): Promise<EnrichmentRunSummary> {
  const summary: EnrichmentRunSummary = { attempted: 0, enriched: 0, noWebsite: 0, failed: 0, leadsUpdated: 0, searches: 0, skipped: null };
  if (options.deadline - Date.now() < MIN_COMPANY_MS) return { ...summary, skipped: "no time left this run" };

  const settings = await loadEnrichmentSettings(db);
  if (!settings.enabled) return { ...summary, skipped: "enrichment is off (Settings)" };

  const queue = await loadQueue(db, options.limit ?? 12, options.companyId);
  if (queue.length === 0) return summary;

  const ctx = options.ctx ?? (await loadPipelineContext(db));
  const { deps } = await buildDeps(db, ctx, settings, options.deadline);

  for (const candidate of queue) {
    if (options.deadline - Date.now() < MIN_COMPANY_MS) break;
    if (jobOf(candidate).attempts >= MAX_ATTEMPTS) {
      await giveUp(db, candidate, jobOf(candidate).last_error ?? "Gave up after repeated time-outs");
      continue;
    }
    const row = await claim(db, candidate);
    if (!row) continue;
    summary.attempted++;
    const started = Date.now();
    try {
      const result = await enrichCompany(
        { id: row.id, name: row.name, domain: row.domain, website: row.website, country: row.country, city: row.city },
        { sourceUrl: row.leads[0]?.source_url ?? null },
        deps,
      );
      summary.searches += result.searches;
      const ranOutOfTime = result.status !== "enriched" && options.deadline - Date.now() < 3_000 && result.searches === 0;
      if (ranOutOfTime) {
        // Nothing learnt because the run ended: try again next tick rather than record "no website".
        await backOff(db, row, "Run ended before the website was checked");
        continue;
      }
      const saved = await saveEnrichment(db, row, result, ctx);
      summary.leadsUpdated += saved.leadsUpdated;
      if (result.status === "enriched") summary.enriched++;
      else summary.noWebsite++;
      log.info("enrich.company", {
        company: row.id,
        status: result.status,
        via: result.websiteVia,
        pages: result.pagesRead.length,
        people: result.people.length,
        fields: Object.keys(result.fields),
        searches: result.searches,
        ms: Date.now() - started,
      });
    } catch (err) {
      summary.failed++;
      const message = err instanceof Error ? err.message : String(err);
      log.warn("enrich.company_failed", { company: row.id, error: message });
      await backOff(db, row, message);
    }
  }
  return summary;
}
