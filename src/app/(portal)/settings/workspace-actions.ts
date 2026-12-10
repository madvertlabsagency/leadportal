"use server";

import { refresh } from "next/cache";
import { getCurrentMember, type CurrentMember } from "@/lib/auth";
import { log } from "@/lib/log";
import { RepoError } from "@/lib/outreach/repo";
import { firstIssue, type ActionResult } from "@/lib/outreach/schemas";
import { getOutreachRepo } from "@/lib/outreach/server";
import { icpInputSchema, type IcpInput } from "@/lib/workspace/icps";
import { aiSettingsInputSchema, outreachRulesSchema, scoringInputSchema, type AiSettingsInput, type OutreachRulesInput, type ScoringInput } from "@/lib/workspace/rules";
import { getWorkspaceRepo } from "@/lib/workspace/server";

const NOT_SIGNED_IN: ActionResult<never> = { ok: false, error: "Your session ended. Sign in again." };

async function guarded<T>(label: string, member: CurrentMember, run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    const result = await run();
    if (result.ok) refresh();
    return result;
  } catch (error) {
    if (error instanceof RepoError) return { ok: false, error: error.message };
    log.error(`settings.${label}_failed`, { by: member.id, error: (error as Error).message });
    return { ok: false, error: "Couldn't save. Please try again." };
  }
}

/** Merges into the stored JSON so keys other parts of the portal use are kept. */
async function mergeSetting(key: string, patch: Record<string, unknown>, member: CurrentMember) {
  const repo = await getOutreachRepo();
  const current = (await repo.readSetting(key)) as Record<string, unknown> | null;
  await repo.writeSetting(key, { ...(current && typeof current === "object" ? current : {}), ...patch }, member);
}

export async function saveIcp(input: IcpInput): Promise<ActionResult<{ id: string }>> {
  const parsed = icpInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Only managers and admins can edit ICPs." };
  return guarded("icp_save", member, async () => {
    const repo = await getWorkspaceRepo();
    const saved = await repo.saveIcp(parsed.data, member);
    log.info("settings.icp_saved", { by: member.id, icp: saved.id, created: !parsed.data.id });
    return { ok: true, message: parsed.data.id ? `${saved.name} saved.` : `${saved.name} added. New posts are checked against it from the next run.`, data: { id: saved.id } };
  });
}

export async function setIcpActive(id: string, active: boolean): Promise<ActionResult> {
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Only managers and admins can edit ICPs." };
  return guarded("icp_toggle", member, async () => {
    const repo = await getWorkspaceRepo();
    const icp = (await repo.listIcps()).find((i) => i.id === id);
    if (!icp) return { ok: false, error: "That ICP no longer exists. Refresh the page." };
    const data = icpInputSchema.parse({ ...icp, id: icp.id, isActive: active });
    await repo.saveIcp(data, member);
    return { ok: true, message: active ? `${icp.name} is on.` : `${icp.name} is paused. Its existing leads stay.` };
  });
}

export async function saveScoring(input: ScoringInput): Promise<ActionResult> {
  const parsed = scoringInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role !== "admin") return { ok: false, error: "Only admins can change scoring." };
  return guarded("scoring_save", member, async () => {
    const { min_intent_score, ...scoring } = parsed.data;
    await mergeSetting("scoring", scoring, member);
    await mergeSetting("ai", { min_intent_score }, member);
    log.info("settings.scoring_saved", { by: member.id });
    return { ok: true, message: "Scoring saved. New leads and re-scored leads use it." };
  });
}

export async function saveOutreachRules(input: OutreachRulesInput): Promise<ActionResult> {
  const parsed = outreachRulesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role !== "admin") return { ok: false, error: "Only admins can change outreach rules." };
  return guarded("outreach_rules_save", member, async () => {
    const d = parsed.data;
    await mergeSetting("follow_up", { days_after_first_touch: d.followUpDays }, member);
    await mergeSetting("daily_limits", d.dailyLimits, member);
    await mergeSetting("assignment", d.assignment, member);
    await mergeSetting("brand", d.brand, member);
    log.info("settings.outreach_rules_saved", { by: member.id });
    return { ok: true, message: "Outreach rules saved." };
  });
}

export async function saveAiSettings(input: AiSettingsInput): Promise<ActionResult> {
  const parsed = aiSettingsInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role !== "admin") return { ok: false, error: "Only admins can change AI settings." };
  return guarded("ai_save", member, async () => {
    await mergeSetting("ai", parsed.data, member);
    log.info("settings.ai_saved", { by: member.id, rulesOnly: parsed.data.rules_only_mode, budget: parsed.data.monthly_budget_usd });
    return { ok: true, message: parsed.data.rules_only_mode ? "Saved. Rules-only mode is on: no AI costs." : "AI settings saved." };
  });
}
