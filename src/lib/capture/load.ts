import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { z } from "zod";
import { requireMember, type CurrentMember } from "@/lib/auth";
import { DEMO_ICP_RULES } from "@/lib/demo/icp-rules";
import { isDemoMode } from "@/lib/env";
import { scoreTierSchema } from "@/lib/leads/types";
import { hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { CaptureData, CaptureOutcome, CapturePrefill, RecentCapture } from "./types";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Values sent by the bookmarklet (?url=&title=&text=). Only http(s) links are accepted. */
export function readPrefill(params: Record<string, string | string[] | undefined>): CapturePrefill {
  const url = first(params.url).trim().slice(0, 2000);
  return {
    url: /^https?:\/\//i.test(url) ? url : "",
    title: first(params.title).trim().slice(0, 300),
    text: first(params.text).trim().slice(0, 6000),
  };
}

const leadSchema = z.object({
  id: z.string(),
  raw_signal_id: z.string().nullable(),
  lead_score: z.number(),
  score_tier: scoreTierSchema,
  company_name: z.string().nullable(),
  summary: z.string().nullable(),
  icp: z.object({ name: z.string() }).nullable().catch(null),
});

const signalSchema = z.object({
  id: z.string(),
  status: z.string(),
  rejection_reason: z.string().nullable(),
  captured_by: z.string().nullable(),
  duplicate_of: z.string().nullable(),
  classification: z
    .object({ engine: z.enum(["ai", "rules"]).optional(), summary: z.string().nullable().optional() })
    .nullable()
    .catch(null),
});

/** Reads back what the pipeline did with one signal (and the lead it made, if any). */
export async function describeSignal(
  db: SupabaseClient,
  signalId: string,
  me: CurrentMember,
  alreadyCaptured = false,
): Promise<CaptureOutcome> {
  const { data } = await db
    .from("raw_signals")
    .select("id, status, rejection_reason, captured_by, duplicate_of, classification")
    .eq("id", signalId)
    .maybeSingle();
  const signal = signalSchema.safeParse(data);
  const base: CaptureOutcome = {
    signalId,
    status: "pending",
    alreadyCaptured,
    reason: null,
    summary: null,
    leadId: null,
    score: null,
    tier: null,
    icpName: null,
    companyName: null,
    engine: null,
    preview: false,
    canForce: false,
  };
  if (!signal.success) return base;
  const s = signal.data;

  // A duplicate points at the earlier copy; show that copy's lead.
  const leadOf = s.status === "duplicate" && s.duplicate_of ? s.duplicate_of : s.id;
  const { data: leadRow } = await db
    .from("leads")
    .select("id, raw_signal_id, lead_score, score_tier, company_name, summary, icp:icps(name)")
    .eq("raw_signal_id", leadOf)
    .maybeSingle();
  const lead = leadSchema.safeParse(leadRow);

  const status: CaptureOutcome["status"] =
    s.status === "accepted" || s.status === "rejected" || s.status === "duplicate" || s.status === "error" ? s.status : "pending";
  return {
    ...base,
    status,
    reason: s.rejection_reason,
    summary: lead.success ? lead.data.summary : (s.classification?.summary ?? null),
    leadId: lead.success ? lead.data.id : null,
    score: lead.success ? lead.data.lead_score : null,
    tier: lead.success ? lead.data.score_tier : null,
    icpName: lead.success ? (lead.data.icp?.name ?? null) : null,
    companyName: lead.success ? lead.data.company_name : null,
    engine: s.classification?.engine ?? null,
    canForce: status === "rejected" && (me.role !== "sdr" || s.captured_by === me.id),
  };
}

const recentRow = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  status: z.string(),
  rejection_reason: z.string().nullable(),
  created_at: z.string(),
  captured_by: z.string().nullable(),
});

export async function loadCapture(params: Record<string, string | string[] | undefined>): Promise<CaptureData> {
  await requireMember();
  await connection();
  const prefill = readPrefill(params);
  const renderedAt = Date.now();

  if (isDemoMode) {
    const ago = (min: number) => new Date(renderedAt - min * 60_000).toISOString();
    return {
      mode: "demo",
      renderedAt,
      canProcess: true,
      prefill,
      icps: DEMO_ICP_RULES.map(({ slug, name }) => ({ slug, name })),
      recent: [
        { id: "d1", url: "https://example.com/forum/solar-leads", title: "Need a Meta ads partner for our solar company in Phoenix", status: "accepted", reason: null, createdAt: ago(42), capturedBy: "Demo Admin", leadId: "demo", score: 82, tier: "warm" },
        { id: "d2", url: "https://example.com/post/freelancer", title: "I run Facebook ads for solar companies, DM me", status: "rejected", reason: "Seller/agency post: offering services, not buying", createdAt: ago(130), capturedBy: "Demo Admin", leadId: null, score: null, tier: null },
      ],
    };
  }

  const supabase = await createSupabaseServerClient();
  const [signalsRes, icpRes] = await Promise.all([
    supabase
      .from("raw_signals")
      .select("id, url, title, status, rejection_reason, created_at, captured_by")
      .eq("source_kind", "manual")
      .order("created_at", { ascending: false })
      .limit(12),
    supabase.from("icps").select("slug, name").eq("is_active", true).order("sort_order"),
  ]);
  const signals = z.array(recentRow).catch([]).parse(signalsRes.data ?? []);
  const ids = signals.map((s) => s.id);
  const people = [...new Set(signals.map((s) => s.captured_by).filter((x): x is string => Boolean(x)))];
  const [leadsRes, peopleRes] = await Promise.all([
    ids.length
      ? supabase.from("leads").select("id, raw_signal_id, lead_score, score_tier").in("raw_signal_id", ids)
      : Promise.resolve({ data: [] }),
    people.length ? supabase.from("team_members").select("id, full_name, email").in("id", people) : Promise.resolve({ data: [] }),
  ]);
  const leads = z
    .array(z.object({ id: z.string(), raw_signal_id: z.string(), lead_score: z.number(), score_tier: scoreTierSchema }))
    .catch([])
    .parse(leadsRes.data ?? []);
  const names = new Map(
    z
      .array(z.object({ id: z.string(), full_name: z.string().nullable(), email: z.string() }))
      .catch([])
      .parse(peopleRes.data ?? [])
      .map((p) => [p.id, p.full_name || p.email.split("@")[0]]),
  );

  const recent: RecentCapture[] = signals.map((s) => {
    const lead = leads.find((l) => l.raw_signal_id === s.id);
    return {
      id: s.id,
      url: s.url,
      title: s.title,
      status: s.status,
      reason: s.rejection_reason,
      createdAt: s.created_at,
      capturedBy: s.captured_by ? (names.get(s.captured_by) ?? null) : null,
      leadId: lead?.id ?? null,
      score: lead?.lead_score ?? null,
      tier: lead?.score_tier ?? null,
    };
  });

  return {
    mode: "live",
    renderedAt,
    canProcess: hasAdminCredentials(),
    prefill,
    recent,
    icps: z.array(z.object({ slug: z.string(), name: z.string() })).catch([]).parse(icpRes.data ?? []),
  };
}
