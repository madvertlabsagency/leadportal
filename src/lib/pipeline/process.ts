import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { rescoreCompanyLeads } from "@/lib/enrich/rescore";
import type { ScoringConfig } from "@/lib/leads/scoring";
import { log } from "@/lib/log";
import { pickEvidence, rulesClassification } from "./classify-rules";
import { AiUnavailableError, classifyWithClaude, type AiUsage } from "./classify-ai";
import { decide } from "./decide";
import { isDoNotContact } from "./dnc";
import { prefilter, type PrefilterResult } from "./prefilter";
import { buildAssignmentState, parseAssignmentSettings, pickOwner, type AssignmentState } from "@/lib/outreach/assignment";
import { chooseAiMode, parseAiSettings, parseScoringSettings, type AiMode, type AiSettings } from "./settings";
import type { Classification, IcpRule, SignalRow } from "./types";

/**
 * Turns pending raw signals into leads (or explains why not):
 *   claim → dedupe → keyword prefilter → classify (Claude or rules) → decide → company/contact/lead.
 * Every step writes its result onto the raw signal, so nothing is ever silently dropped.
 */

export type PipelineContext = {
  icps: IcpRule[];
  ai: AiSettings;
  scoring: ScoringConfig;
  monthSpendUsd: number;
  apiKey: string | undefined;
  aiDisabledForRun: boolean;
  /** Round-robin assignment for new leads (null = manual / not loaded). */
  assignment?: AssignmentState | null;
};

export type SignalOutcome = {
  id: string;
  status: "accepted" | "rejected" | "duplicate" | "error";
  reason?: string;
  leadId?: string | null;
  engine?: "ai" | "rules" | "prefilter";
  score?: number;
  tier?: string;
};

const icpRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  geography: z.string(),
  description: z.string().nullable(),
  countries: z.array(z.string()),
  cities: z.array(z.string()),
  industry_keywords: z.array(z.string()),
  intent_keywords: z.array(z.string()),
  negative_keywords: z.array(z.string()),
  is_active: z.boolean(),
});

const signalRowSchema = z.object({
  id: z.string(),
  source_kind: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  body: z.string().nullable(),
  author: z.string().nullable(),
  author_url: z.string().nullable(),
  posted_at: z.string().nullable(),
  attempts: z.number(),
  raw: z.record(z.string(), z.unknown()).catch({}),
  captured_by: z.string().nullable(),
});

export async function loadPipelineContext(db: SupabaseClient): Promise<PipelineContext> {
  const [icps, settings, spend] = await Promise.all([
    db.from("icps").select("id, slug, name, geography, description, countries, cities, industry_keywords, intent_keywords, negative_keywords, is_active").eq("is_active", true).order("sort_order"),
    db.from("settings").select("key, value").in("key", ["ai", "scoring", "assignment"]),
    db.rpc("ai_spend_summary"),
  ]);
  if (icps.error) throw new Error(`Could not load ICPs: ${icps.error.message}`);
  if (settings.error) throw new Error(`Could not load settings: ${settings.error.message}`);
  const byKey = new Map((settings.data ?? []).map((r) => [r.key as string, r.value as unknown]));
  const spendRow = Array.isArray(spend.data) ? spend.data[0] : spend.data;
  return {
    assignment: await loadAssignment(db, byKey.get("assignment")),
    icps: z.array(icpRowSchema).parse(icps.data ?? []),
    ai: parseAiSettings(byKey.get("ai")),
    scoring: parseScoringSettings(byKey.get("scoring")),
    monthSpendUsd: Number(spendRow?.cost_usd ?? 0) || 0,
    apiKey: process.env.ANTHROPIC_API_KEY?.trim() || undefined,
    aiDisabledForRun: false,
  };
}

const OPEN_STATUSES = ["new", "researching", "contacted", "connected", "replied", "meeting_booked", "proposal"];

/** Round-robin needs the team and who holds how many open leads. Never fails the run. */
async function loadAssignment(db: SupabaseClient, raw: unknown): Promise<AssignmentState | null> {
  const settings = parseAssignmentSettings(raw);
  if (settings.mode !== "round_robin") return null;
  try {
    const [members, open] = await Promise.all([
      db.from("team_members").select("id, role, is_active"),
      db.from("leads").select("owner_id").not("owner_id", "is", null).in("status", OPEN_STATUSES).limit(10000),
    ]);
    if (members.error || open.error) throw new Error(members.error?.message ?? open.error?.message);
    return buildAssignmentState(
      settings,
      (members.data ?? []) as { id: string; role: string; is_active: boolean }[],
      (open.data ?? []).map((r) => r.owner_id as string | null),
    );
  } catch (err) {
    log.warn("pipeline.assignment_load_failed", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

export function currentAiMode(ctx: PipelineContext): AiMode {
  return chooseAiMode({
    hasKey: Boolean(ctx.apiKey),
    settings: ctx.ai,
    monthSpendUsd: ctx.monthSpendUsd,
    disabledForRun: ctx.aiDisabledForRun,
  });
}

async function recordAiUsage(db: SupabaseClient, usage: AiUsage, signalId: string) {
  const { error } = await db.from("ai_usage").insert({
    model: usage.model,
    purpose: "classify",
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    cache_read_tokens: usage.cacheReadTokens,
    cache_write_tokens: usage.cacheWriteTokens,
    cost_usd: Number(usage.costUsd.toFixed(6)),
    raw_signal_id: signalId,
  });
  if (error) log.error("pipeline.ai_usage_insert_failed", { error: error.message });
}

async function finishSignal(db: SupabaseClient, id: string, patch: Record<string, unknown>) {
  const { error } = await db
    .from("raw_signals")
    .update({ ...patch, processed_at: new Date().toISOString(), locked_until: null })
    .eq("id", id);
  if (error) throw new Error(`Could not update signal: ${error.message}`);
}

const normalizedCompanyName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

async function findOrCreateCompany(
  db: SupabaseClient,
  c: Classification,
  domain: string | null,
  icp: IcpRule | null,
  sourceUrl: string,
): Promise<{ id: string; enriched: boolean } | null> {
  if (!domain && !c.companyName) return null;

  const existing = domain
    ? await db.from("companies").select("id, enriched_at").eq("domain", domain).maybeSingle()
    : await db.from("companies").select("id, enriched_at").eq("normalized_name", normalizedCompanyName(c.companyName!)).limit(1).maybeSingle();
  if (existing.data?.id) return { id: existing.data.id as string, enriched: Boolean(existing.data.enriched_at) };

  const provenance = { source: "public post", url: sourceUrl, at: new Date().toISOString() };
  const inserted = await db
    .from("companies")
    .insert({
      name: c.companyName ?? domain!,
      domain,
      website: c.companyWebsite,
      country: c.country,
      city: c.city,
      industry: icp?.name ?? null,
      email: null,
      enrichment: {
        name: provenance,
        ...(c.companyWebsite ? { website: provenance } : {}),
      },
    })
    .select("id")
    .single();
  if (inserted.error) {
    if (inserted.error.code === "23505" && domain) {
      const again = await db.from("companies").select("id, enriched_at").eq("domain", domain).maybeSingle();
      if (again.data?.id) return { id: again.data.id as string, enriched: Boolean(again.data.enriched_at) };
    }
    throw new Error(`Could not save company: ${inserted.error.message}`);
  }
  return { id: inserted.data.id as string, enriched: false };
}

function summarizePrefilter(pre: PrefilterResult) {
  return {
    pass: pre.pass,
    reason: pre.reason,
    icp: pre.best?.icp.slug ?? null,
    industry: pre.best?.industry.slice(0, 5) ?? [],
    intent: [...Object.values(pre.genericIntent).flat(), ...(pre.best?.intent ?? [])].slice(0, 8),
    sellers: pre.sellers.slice(0, 5),
  };
}

export async function processOne(
  db: SupabaseClient,
  ctx: PipelineContext,
  signal: SignalRow,
  options: { force?: boolean } = {},
): Promise<SignalOutcome> {
  const isManual = signal.source_kind === "manual";
  // People's captures and AI web search results were already chosen as likely intent: skip the keyword screen.
  // People and the AI searches already picked these for intent, so the keyword screen would only lose good ones.
  const preScreened = isManual || signal.source_kind === "ai_search" || signal.source_kind === "ai_jobs";

  // 1. Dedupe against earlier signals (same text or near-identical SimHash).
  const similar = await db.rpc("find_similar_signal", { p_signal_id: signal.id });
  if (similar.error) throw new Error(`Dedupe check failed: ${similar.error.message}`);
  if (similar.data) {
    const original = await db.from("leads").select("id").eq("raw_signal_id", similar.data).maybeSingle();
    await finishSignal(db, signal.id, {
      status: "duplicate",
      duplicate_of: similar.data,
      rejection_reason: "Same post as an earlier signal",
    });
    return { id: signal.id, status: "duplicate", reason: "Same post as an earlier signal", leadId: original.data?.id ?? null };
  }

  // 2. Free keyword screen (skipped for people's own captures and forced saves).
  const pre = prefilter({
    title: signal.title,
    body: signal.body,
    icps: ctx.icps,
    icpHint: typeof signal.raw.icp_hint === "string" ? signal.raw.icp_hint : null,
  });
  if (!pre.pass && !preScreened && !options.force) {
    await finishSignal(db, signal.id, {
      status: "rejected",
      rejection_reason: pre.reason,
      classification: { engine: "prefilter", prefilter: summarizePrefilter(pre) },
    });
    return { id: signal.id, status: "rejected", reason: pre.reason ?? "Filtered out", engine: "prefilter" };
  }

  // 3. Classify with Claude, or with the keyword rules when AI is off / over budget / failing.
  let mode = currentAiMode(ctx);
  let classification: Classification | null = null;
  let aiNote: string | null = null;
  if (mode.mode === "ai") {
    try {
      const result = await classifyWithClaude({ signal, icps: ctx.icps, model: ctx.ai.classify_model, apiKey: ctx.apiKey! });
      classification = result.classification;
      ctx.monthSpendUsd += result.usage.costUsd;
      await recordAiUsage(db, result.usage, signal.id);
    } catch (err) {
      const usage = (err as { usage?: AiUsage }).usage;
      if (usage) {
        ctx.monthSpendUsd += usage.costUsd;
        await recordAiUsage(db, usage, signal.id);
      }
      if (!(err instanceof AiUnavailableError)) throw err;
      aiNote = err.message;
      log.warn("pipeline.ai_failed", { signal: signal.id, retryable: err.retryable, error: err.message });
      if (err.retryable && signal.attempts < 4) {
        // Leave it for a later run (back-off grows with each attempt).
        const backoffMinutes = 2 ** signal.attempts * 5;
        await db
          .from("raw_signals")
          .update({ status: "error", rejection_reason: err.message.slice(0, 300), locked_until: new Date(Date.now() + backoffMinutes * 60_000).toISOString() })
          .eq("id", signal.id);
        return { id: signal.id, status: "error", reason: err.message };
      }
      if (/API key/i.test(err.message)) ctx.aiDisabledForRun = true;
      mode = { mode: "rules", reason: "ai_error" };
    }
  }
  if (!classification) classification = rulesClassification(signal, pre);

  // Fill gaps with facts the keyword screen found literally in the text.
  if (!classification.evidenceQuote) {
    classification.evidenceQuote = pickEvidence(signal.title, signal.body, [
      ...Object.values(pre.genericIntent).flat(),
      ...(pre.best?.intent ?? []),
      ...pre.marketing,
    ]);
  }
  if (!classification.country && pre.places[0]) classification.country = pre.places[0].country;

  // 4. Decide.
  const postedAt = signal.posted_at ? new Date(signal.posted_at) : null;
  const decision = decide({
    classification,
    icps: ctx.icps,
    minIntentScore: ctx.ai.min_intent_score,
    scoring: ctx.scoring,
    postedAt,
    sourceUrl: signal.url,
    force: options.force,
  });
  const record = {
    engine: classification.engine,
    model: classification.model,
    ai_mode: mode.reason,
    ai_note: aiNote,
    prefilter: summarizePrefilter(pre),
    result: classification,
    forced: Boolean(options.force),
  };

  if (!decision.accept) {
    await finishSignal(db, signal.id, { status: "rejected", rejection_reason: decision.reason, classification: record });
    return { id: signal.id, status: "rejected", reason: decision.reason, engine: classification.engine };
  }

  // 5. Company → contact → lead.
  const company = await findOrCreateCompany(db, classification, decision.domain, decision.icp, signal.url);
  const companyId = company?.id ?? null;
  let contactId: string | null = null;
  if (classification.personName || classification.email || classification.phone) {
    const contact = await db
      .from("contacts")
      .insert({
        company_id: companyId,
        full_name: classification.personName,
        role: classification.personRole,
        is_decision_maker: classification.posterType === "business_owner",
        email: classification.email,
        email_status: classification.email ? "public" : "unknown",
        phone: classification.phone,
        data_source: `public post (${signal.source_kind})`,
        source_url: signal.url,
      })
      .select("id")
      .single();
    if (contact.error) throw new Error(`Could not save contact: ${contact.error.message}`);
    contactId = contact.data.id as string;
  }

  const isDnc = await isDoNotContact(db, { domains: [decision.domain], emails: [classification.email], phones: [classification.phone] });
  const tags = [classification.engine === "ai" ? "ai" : "rules", isManual ? "captured" : null, options.force ? "forced" : null].filter(
    (t): t is string => t !== null,
  );

  const leadRow = {
    raw_signal_id: signal.id,
    icp_id: decision.icp?.id ?? null,
    company_id: companyId,
    primary_contact_id: contactId,
    company_name: classification.companyName,
    person_name: classification.personName,
    person_role: classification.personRole,
    country: classification.country,
    city: classification.city,
    intent_type: classification.intentType,
    intent_score: classification.intentScore,
    urgency: classification.urgency,
    lead_score: decision.breakdown.score,
    score_tier: decision.breakdown.tier,
    score_breakdown: decision.breakdown,
    summary: classification.summary,
    evidence_quote: classification.evidenceQuote,
    ai_reasoning: classification.reasoning || null,
    source_kind: signal.source_kind,
    source_url: signal.url,
    signal_posted_at: signal.posted_at,
    channels: decision.channels,
    tags,
    is_dnc: isDnc,
    owner_id: isDnc ? null : pickOwner(ctx.assignment ?? null, decision.icp?.id ?? null),
  };
  let leadId: string;
  const lead = await db.from("leads").insert(leadRow).select("id").single();
  if (lead.error) {
    if (lead.error.code !== "23505") throw new Error(`Could not save lead: ${lead.error.message}`);
    const existing = await db.from("leads").select("id").eq("raw_signal_id", signal.id).single();
    if (existing.error) throw new Error(`Could not save lead: ${lead.error.message}`);
    leadId = existing.data.id as string;
  } else {
    leadId = lead.data.id as string;
    // The company was enriched for an earlier lead: give this one its contacts and score now.
    if (company?.enriched) {
      try {
        await rescoreCompanyLeads(db, company.id, { scoring: ctx.scoring, leadIds: [leadId] });
      } catch (err) {
        log.warn("pipeline.rescore_failed", { lead: leadId, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  await finishSignal(db, signal.id, { status: "accepted", rejection_reason: null, classification: record });
  return {
    id: signal.id,
    status: "accepted",
    leadId,
    engine: classification.engine,
    score: decision.breakdown.score,
    tier: decision.breakdown.tier,
  };
}

/**
 * Claims up to `limit` signals and processes them one by one until the deadline.
 * Anything not reached is handed back to the queue untouched.
 */
export async function processSignals(
  db: SupabaseClient,
  options: { limit: number; deadline: number; ids?: string[]; force?: boolean; ctx?: PipelineContext },
): Promise<{ outcomes: SignalOutcome[]; aiMode: AiMode; released: number }> {
  const ctx = options.ctx ?? (await loadPipelineContext(db));
  const claimed = await db.rpc("claim_raw_signals", {
    p_limit: options.limit,
    p_lease_seconds: 180,
    p_ids: options.ids ?? null,
  });
  if (claimed.error) throw new Error(`Could not claim signals: ${claimed.error.message}`);
  const signals = z.array(signalRowSchema).parse(claimed.data ?? []);

  const outcomes: SignalOutcome[] = [];
  let released = 0;
  for (let i = 0; i < signals.length; i++) {
    const signal = signals[i];
    if (Date.now() > options.deadline - 8_000) {
      const rest = signals.slice(i).map((s) => s.id);
      await db.from("raw_signals").update({ status: "pending", locked_until: null }).in("id", rest);
      released = rest.length;
      break;
    }
    try {
      outcomes.push(await processOne(db, ctx, signal, { force: options.force }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error("pipeline.signal_failed", { signal: signal.id, error: message });
      await db
        .from("raw_signals")
        .update({
          status: "error",
          rejection_reason: message.slice(0, 300),
          locked_until: new Date(Date.now() + 2 ** signal.attempts * 5 * 60_000).toISOString(),
        })
        .eq("id", signal.id);
      outcomes.push({ id: signal.id, status: "error", reason: message });
    }
  }
  return { outcomes, aiMode: currentAiMode(ctx), released };
}
