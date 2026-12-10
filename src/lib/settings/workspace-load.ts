import "server-only";

import { connection } from "next/server";
import { requireMember, type CurrentMember } from "@/lib/auth";
import { DEFAULT_SCORING, type ScoringConfig } from "@/lib/leads/scoring";
import { parseAssignmentSettings } from "@/lib/outreach/assignment";
import { parseDailyLimits, parseFollowUpDays, type DailyLimits } from "@/lib/outreach/constants";
import { getOutreachRepo } from "@/lib/outreach/server";
import { AI_MODE_LABEL, chooseAiMode, parseAiSettings, parseScoringSettings, type AiSettings } from "@/lib/pipeline/settings";
import type { IcpRecord } from "@/lib/workspace/icps";
import { keyStatuses, type KeyStatus } from "@/lib/workspace/keys";
import { MODEL_CHOICES, summariseSpend, type AiSpendSummary } from "@/lib/workspace/rules";
import { getWorkspaceRepo } from "@/lib/workspace/server";

type Base = { mode: "live" | "demo"; role: CurrentMember["role"] };

export type IcpsTabData = Base & { canEdit: boolean; icps: IcpRecord[] };
export type ScoringTabData = Base & { canEdit: boolean; scoring: ScoringConfig; minIntentScore: number };
export type OutreachTabData = Base & {
  canEdit: boolean;
  followUpDays: number[];
  dailyLimits: DailyLimits;
  assignment: { mode: "manual" | "round_robin"; lock_minutes: number };
  brand: { name: string; tagline: string; voice: string };
};
export type AiTabData = Base & {
  canEdit: boolean;
  ai: AiSettings;
  modelChoices: string[];
  status: { mode: "ai" | "rules"; label: string };
  spend: AiSpendSummary | null;
  keys: KeyStatus[] | null;
};

const DEFAULT_VOICE = "Friendly, direct and specific. Reference their exact post naturally, offer one concrete idea, no hype.";

export async function loadIcpsTab(): Promise<IcpsTabData> {
  await connection();
  const me = await requireMember();
  const repo = await getWorkspaceRepo();
  return { mode: repo.mode, role: me.role, canEdit: me.role !== "sdr", icps: await repo.listIcps() };
}

export async function loadScoringTab(): Promise<ScoringTabData> {
  await connection();
  const me = await requireMember();
  const repo = await getOutreachRepo();
  const [scoring, ai] = await Promise.all([repo.readSetting("scoring"), repo.readSetting("ai")]);
  return {
    mode: repo.mode,
    role: me.role,
    canEdit: me.role === "admin",
    scoring: scoring ? parseScoringSettings(scoring) : DEFAULT_SCORING,
    minIntentScore: parseAiSettings(ai).min_intent_score,
  };
}

export async function loadOutreachTab(): Promise<OutreachTabData> {
  await connection();
  const me = await requireMember();
  const repo = await getOutreachRepo();
  const [followUp, limits, assignment, brand] = await Promise.all([
    repo.readSetting("follow_up"),
    repo.readSetting("daily_limits"),
    repo.readSetting("assignment"),
    repo.readSetting("brand"),
  ]);
  const b = (brand ?? {}) as Record<string, unknown>;
  const a = parseAssignmentSettings(assignment);
  const days = parseFollowUpDays(followUp);
  return {
    mode: repo.mode,
    role: me.role,
    canEdit: me.role === "admin",
    followUpDays: days.length ? days : [3, 7],
    dailyLimits: parseDailyLimits(limits),
    assignment: { mode: a.mode, lock_minutes: a.lock_minutes },
    brand: {
      name: typeof b.name === "string" && b.name ? b.name : "Madvert Labs",
      tagline: typeof b.tagline === "string" ? b.tagline : "Digital Marketing & Growth Systems",
      voice: typeof b.voice === "string" && b.voice.trim() ? b.voice : DEFAULT_VOICE,
    },
  };
}

export async function loadAiTab(): Promise<AiTabData> {
  await connection();
  const me = await requireMember();
  const [repo, workspace] = await Promise.all([getOutreachRepo(), getWorkspaceRepo()]);
  const ai = parseAiSettings(await repo.readSetting("ai"));
  const canSee = me.role !== "sdr";
  const rows = canSee ? await workspace.aiSpendRows() : [];
  const spend = canSee ? summariseSpend(rows, ai.monthly_budget_usd) : null;
  const hasKey = repo.mode === "demo" || Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const mode = chooseAiMode({ hasKey, settings: ai, monthSpendUsd: spend?.spentUsd ?? 0 });
  return {
    mode: repo.mode,
    role: me.role,
    canEdit: me.role === "admin",
    ai,
    modelChoices: [...new Set([...MODEL_CHOICES, ai.classify_model, ai.draft_model])],
    status: { mode: mode.mode, label: mode.mode === "ai" ? "AI is on" : AI_MODE_LABEL[mode.reason] },
    spend,
    keys: canSee ? keyStatuses() : null,
  };
}
