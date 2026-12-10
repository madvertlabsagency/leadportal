import "server-only";

import { connection } from "next/server";
import { requireMember, type CurrentMember } from "@/lib/auth";
import { appUrl } from "@/lib/notify/config";
import type { DncEntry } from "@/lib/workspace/dnc";
import type { HiddenLead } from "@/lib/workspace/repo";
import { getWorkspaceRepo } from "@/lib/workspace/server";
import { optOutKeyFor } from "./keys";

export type CompliancePageData = {
  mode: "live" | "demo";
  role: CurrentMember["role"];
  canManage: boolean;
  entries: DncEntry[];
  hidden: HiddenLead[];
  /** Opt-out links can be made (a signing key and the portal address are known). */
  optOutReady: boolean;
  optOutProblem: string | null;
  renderedAt: number;
};

export async function loadCompliancePage(): Promise<CompliancePageData> {
  await connection();
  const me = await requireMember();
  const repo = await getWorkspaceRepo();
  const [entries, hidden] = await Promise.all([repo.listDnc(), repo.hiddenLeads(me)]);
  const key = optOutKeyFor(repo.mode);
  const url = repo.mode === "demo" ? "demo" : appUrl();
  return {
    mode: repo.mode,
    role: me.role,
    canManage: me.role !== "sdr",
    entries,
    hidden,
    optOutReady: Boolean(key && url),
    optOutProblem: !key ? "Add SUPABASE_SECRET_KEY (or OPT_OUT_SECRET) in Vercel to make opt-out links." : !url ? "Add APP_URL in Vercel so opt-out links point to your portal." : null,
    renderedAt: Date.now(),
  };
}
