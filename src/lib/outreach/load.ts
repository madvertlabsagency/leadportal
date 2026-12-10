import "server-only";

import { connection } from "next/server";
import { requireMember, type CurrentMember } from "@/lib/auth";
import type { IcpSummary } from "@/lib/leads/types";
import { SHEETS_STATE_KEY, sheetsStatus, type SheetsStatus } from "@/lib/sheets/status";
import type { Platform } from "./constants";
import { outreachAiStatus } from "./ai";
import type { LeadQuery } from "./lead-query";
import type { OutreachLogFilter, PipelineColumn, PipelineFilter, Preferences, TaskFilter } from "./repo";
import { idSchema } from "./schemas";
import { getOutreachRepo } from "./server";
import type {
  DailyUsage,
  LeadDetail,
  LeadListItem,
  MemberOption,
  OutreachLogItem,
  OutreachSettings,
  TaskItem,
  TemplateItem,
} from "./types";

/** What every Phase 4 page needs: who is signed in, the team, ICPs and today's counters. */
export type WorkspaceBase = {
  mode: "live" | "demo";
  me: { id: string; name: string; role: CurrentMember["role"] };
  team: MemberOption[];
  icps: IcpSummary[];
  settings: OutreachSettings;
  usageToday: DailyUsage;
  /** Server time of this render, so relative times match on the server and in the browser. */
  renderedAt: number;
};

async function base(): Promise<{ member: CurrentMember; repo: Awaited<ReturnType<typeof getOutreachRepo>>; data: WorkspaceBase }> {
  await connection();
  const member = await requireMember();
  const repo = await getOutreachRepo();
  const [team, icps, settings] = await Promise.all([repo.team(), repo.icps(), repo.settings()]);
  const usageToday = await repo.usageToday(member.id, settings.timezone);
  return {
    member,
    repo,
    data: {
      mode: repo.mode,
      me: { id: member.id, name: member.fullName || member.email, role: member.role },
      team,
      icps,
      settings,
      usageToday,
      renderedAt: Date.now(),
    },
  };
}

export async function loadLeadDetail(id: string): Promise<{ detail: LeadDetail; renderedAt: number } | null> {
  await connection();
  if (!idSchema.safeParse(id).success) return null;
  const member = await requireMember();
  const repo = await getOutreachRepo();
  const [detail, ai] = await Promise.all([repo.leadDetail(id, member), outreachAiStatus()]);
  if (!detail) return null;
  return { detail: { ...detail, aiAvailable: ai.available, aiNote: ai.available ? null : ai.reason }, renderedAt: Date.now() };
}

export type LeadsTableData = WorkspaceBase & {
  rows: LeadListItem[];
  total: number;
  savedViews: NonNullable<Preferences["savedViews"]>;
  sheets: SheetsStatus;
};

export async function loadLeadsTable(query: LeadQuery): Promise<LeadsTableData> {
  const { member, repo, data } = await base();
  const [{ rows, total }, prefs, sheetsState] = await Promise.all([repo.listLeads(query, member), repo.preferences(member), repo.readSetting(SHEETS_STATE_KEY)]);
  return { ...data, rows, total, savedViews: prefs.savedViews ?? [], sheets: sheetsStatus(sheetsState) };
}

export type PipelineData = WorkspaceBase & { columns: PipelineColumn[] };

export async function loadPipeline(filter: PipelineFilter): Promise<PipelineData> {
  const { member, repo, data } = await base();
  return { ...data, columns: await repo.pipeline(filter, member) };
}

export type TasksData = WorkspaceBase & { tasks: TaskItem[]; templates: TemplateItem[]; aiAvailable: boolean };

export async function loadTasks(filter: TaskFilter): Promise<TasksData> {
  const { member, repo, data } = await base();
  const [tasks, templates] = await Promise.all([repo.tasks(filter, member), repo.templates(member)]);
  return { ...data, tasks, templates, aiAvailable: false };
}

export type OutreachPageData = WorkspaceBase & {
  log: OutreachLogItem[];
  templates: TemplateItem[];
  aiAvailable: boolean;
  aiNote: string | null;
};

export async function loadOutreachPage(filter: OutreachLogFilter): Promise<OutreachPageData> {
  const { member, repo, data } = await base();
  const [log, templates, ai] = await Promise.all([repo.outreachLog(filter, member), repo.templates(member), outreachAiStatus()]);
  return { ...data, log, templates, aiAvailable: ai.available, aiNote: ai.available ? null : ai.reason };
}

export type TemplatesData = WorkspaceBase & { templates: TemplateItem[]; aiAvailable: boolean; aiNote: string | null; brandName: string };

export async function loadTemplates(): Promise<TemplatesData> {
  const { member, repo, data } = await base();
  const [templates, ai] = await Promise.all([repo.templates(member), outreachAiStatus()]);
  return { ...data, templates, aiAvailable: ai.available, aiNote: ai.available ? null : ai.reason, brandName: ai.brandName };
}

export async function loadDueTaskCount(): Promise<number> {
  await connection();
  const member = await requireMember();
  return (await getOutreachRepo()).dueTaskCount(member.id);
}

export function platformFromParam(value: string | undefined): Platform | null {
  const platforms: Platform[] = ["linkedin", "email", "whatsapp", "phone", "instagram", "facebook", "x", "other"];
  return platforms.find((p) => p === value) ?? null;
}
