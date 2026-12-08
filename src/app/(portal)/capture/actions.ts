"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { cleanBody, cleanTitle } from "@/connectors/text";
import { getCurrentMember } from "@/lib/auth";
import { describeSignal } from "@/lib/capture/load";
import type { CaptureOutcome, CaptureResult } from "@/lib/capture/types";
import { DEMO_ICP_RULES } from "@/lib/demo/icp-rules";
import { isDemoMode } from "@/lib/env";
import { DEFAULT_SCORING } from "@/lib/leads/scoring";
import { log } from "@/lib/log";
import { rulesClassification } from "@/lib/pipeline/classify-rules";
import { toSignalRow } from "@/lib/pipeline/collect";
import { decide } from "@/lib/pipeline/decide";
import { prefilter } from "@/lib/pipeline/prefilter";
import { processSignals } from "@/lib/pipeline/process";
import { DEFAULT_AI_SETTINGS } from "@/lib/pipeline/settings";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstIssue } from "@/lib/team/schemas";

const captureSchema = z
  .object({
    url: z
      .string()
      .trim()
      .min(1, "Paste the link to the post")
      .max(2000, "That link is too long")
      .pipe(z.url({ protocol: /^https?$/, error: "Paste the full link, starting with https://" })),
    title: z.string().trim().max(300, "Keep the title under 300 characters").default(""),
    text: z.string().trim().max(8000, "That's a lot of text: paste just the post (under 8,000 characters)").default(""),
    author: z.string().trim().max(120, "Keep the name under 120 characters").default(""),
    icpSlug: z
      .string()
      .regex(/^[a-z0-9-]{0,60}$/, "Unknown ICP")
      .default(""),
    note: z.string().trim().max(500, "Keep the note under 500 characters").default(""),
  })
  .refine((v) => `${v.title} ${v.text}`.trim().length >= 30, {
    message: "Paste the post text (a sentence or two at least) so it can be checked.",
    path: ["text"],
  });

export type CaptureInput = z.input<typeof captureSchema>;

/** Demo mode: run the same keyword rules the live pipeline falls back to, without saving anything. */
function demoPreview(v: z.output<typeof captureSchema>): CaptureOutcome {
  const title = cleanTitle(v.title);
  const body = cleanBody(v.text);
  const pre = prefilter({ title, body, icps: DEMO_ICP_RULES, icpHint: v.icpSlug || null });
  const classification = rulesClassification({ title, body }, pre);
  const decision = decide({
    classification,
    icps: DEMO_ICP_RULES,
    minIntentScore: DEFAULT_AI_SETTINGS.min_intent_score,
    scoring: DEFAULT_SCORING,
    postedAt: null,
    sourceUrl: v.url,
  });
  return {
    signalId: null,
    status: decision.accept ? "accepted" : "rejected",
    alreadyCaptured: false,
    reason: decision.accept ? null : decision.reason,
    summary: classification.summary,
    leadId: null,
    score: decision.accept ? decision.breakdown.score : null,
    tier: decision.accept ? decision.breakdown.tier : null,
    icpName: decision.accept ? (decision.icp?.name ?? null) : null,
    companyName: classification.companyName,
    engine: "rules",
    preview: true,
    canForce: false,
  };
}

/** Runs the pipeline on these signals now (service role), instead of waiting for the next scheduled run. */
async function processNow(ids: string[], force: boolean): Promise<boolean> {
  if (!hasAdminCredentials()) return false;
  try {
    await processSignals(createSupabaseAdminClient(), { limit: ids.length, ids, force, deadline: Date.now() + 40_000 });
    return true;
  } catch (err) {
    log.error("capture.process_failed", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

export async function captureSignal(input: CaptureInput): Promise<CaptureResult> {
  const parsed = captureSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;
  if (isDemoMode) return { ok: true, outcome: demoPreview(v) };

  const me = await getCurrentMember();
  if (!me) return { ok: false, error: "Your session ended. Please sign in again." };

  const supabase = await createSupabaseServerClient();
  const { data: source } = await supabase.from("sources").select("id").eq("kind", "manual").maybeSingle();
  const row = {
    ...toSignalRow(
      {
        sourceKind: "manual",
        externalId: null,
        url: v.url,
        title: cleanTitle(v.title),
        body: cleanBody(v.text),
        author: v.author || null,
        authorUrl: null,
        postedAt: null,
        extra: { icp_hint: v.icpSlug || null, note: v.note || null },
      },
      (source?.id as string | undefined) ?? null,
    ),
    captured_by: me.id,
  };

  const inserted = await supabase.from("raw_signals").insert(row).select("id").single();
  if (inserted.error) {
    if (inserted.error.code !== "23505") {
      log.error("capture.insert_failed", { by: me.id, code: inserted.error.code, error: inserted.error.message });
      return { ok: false, error: "Couldn't save the capture. Please try again." };
    }
    // Same link captured (or collected) before: show what happened to it.
    const { data: existing } = await supabase.from("raw_signals").select("id, status").eq("url_hash", row.url_hash).maybeSingle();
    if (!existing) return { ok: false, error: "This link is already in the portal." };
    if (existing.status === "pending" || existing.status === "error") await processNow([existing.id as string], false);
    return { ok: true, outcome: await describeSignal(supabase, existing.id as string, me, true) };
  }

  const id = inserted.data.id as string;
  log.info("capture.saved", { by: me.id, signal: id });
  await processNow([id], false);
  refresh();
  return { ok: true, outcome: await describeSignal(supabase, id, me) };
}

/** "Save as lead anyway": a person overrides the filter for a post the pipeline rejected. */
export async function forceCapture(input: { signalId: string }): Promise<CaptureResult> {
  const parsed = z.object({ signalId: z.uuid("Unknown capture") }).safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (isDemoMode) return { ok: false, error: "Demo mode: connect Supabase to save real leads." };

  const me = await getCurrentMember();
  if (!me) return { ok: false, error: "Your session ended. Please sign in again." };
  if (!hasAdminCredentials()) return { ok: false, error: "The server needs SUPABASE_SECRET_KEY to do this (README → step 2.6)." };

  const supabase = await createSupabaseServerClient();
  const { data: signal } = await supabase
    .from("raw_signals")
    .select("id, status, captured_by")
    .eq("id", parsed.data.signalId)
    .maybeSingle();
  if (!signal) return { ok: false, error: "Capture not found." };
  if (signal.status !== "rejected") return { ok: false, error: "Only filtered-out posts can be saved anyway." };
  if (me.role === "sdr" && signal.captured_by !== me.id) {
    return { ok: false, error: "You can only do this for posts you captured. Ask a manager." };
  }

  const admin = createSupabaseAdminClient();
  const reset = await admin
    .from("raw_signals")
    .update({ status: "pending", attempts: 0, locked_until: null, rejection_reason: null })
    .eq("id", signal.id)
    .eq("status", "rejected");
  if (reset.error) return { ok: false, error: "Couldn't update the capture. Please try again." };

  log.info("capture.forced", { by: me.id, signal: signal.id });
  const processed = await processNow([signal.id as string], true);
  refresh();
  if (!processed) return { ok: false, error: "Saved, but checking it failed. It will be retried on the next run." };
  return { ok: true, outcome: await describeSignal(supabase, signal.id as string, me) };
}
