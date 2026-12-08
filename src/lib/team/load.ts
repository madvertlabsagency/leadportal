import "server-only";

import { connection } from "next/server";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { roleSchema } from "./schemas";
import type { TeamData, TeamInvite, TeamMember } from "./types";

const memberRow = z.object({
  id: z.string(),
  email: z.string(),
  full_name: z.string().nullable(),
  role: roleSchema,
  is_active: z.boolean(),
  created_at: z.string(),
});
const inviteRow = z.object({ email: z.string(), full_name: z.string().nullable(), role: roleSchema, created_at: z.string() });

const DAY = 86_400_000;

function demoTeam(meId: string, now: number): TeamData {
  const at = (days: number) => new Date(now - days * DAY).toISOString();
  return {
    mode: "demo",
    meId,
    canManage: true,
    canSetPasswords: true,
    members: [
      { id: meId, email: "demo@madvertlabs.example", fullName: "Demo Admin", role: "admin", isActive: true, createdAt: at(30) },
      { id: "00000000-0000-4000-8000-00000000000a", email: "omar@madvertlabs.example", fullName: "Omar Haddad", role: "manager", isActive: true, createdAt: at(21) },
      { id: "00000000-0000-4000-8000-00000000000b", email: "sara@madvertlabs.example", fullName: "Sara Khan", role: "sdr", isActive: true, createdAt: at(12) },
      { id: "00000000-0000-4000-8000-00000000000c", email: "jason@madvertlabs.example", fullName: "Jason Miller", role: "sdr", isActive: false, createdAt: at(40) },
    ],
    invites: [{ email: "priya@madvertlabs.example", fullName: "Priya Nair", role: "sdr", createdAt: at(1) }],
  };
}

export async function loadTeam(): Promise<TeamData> {
  const me = await requireMember();
  if (isDemoMode) {
    await connection();
    return demoTeam(me.id, Date.now());
  }

  const supabase = await createSupabaseServerClient();
  const canManage = me.role === "admin";
  const [membersRes, invitesRes] = await Promise.all([
    supabase.from("team_members").select("id, email, full_name, role, is_active, created_at").order("created_at"),
    canManage
      ? supabase.from("team_invites").select("email, full_name, role, created_at").is("accepted_at", null).order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (membersRes.error) throw new Error(`Couldn't load the team: ${membersRes.error.message}`);
  if (invitesRes.error) throw new Error(`Couldn't load invites: ${invitesRes.error.message}`);

  const members: TeamMember[] = z
    .array(memberRow)
    .parse(membersRes.data)
    .map((r) => ({
      id: r.id,
      email: r.email,
      fullName: r.full_name ?? r.email.split("@")[0],
      role: r.role,
      isActive: r.is_active,
      createdAt: r.created_at,
    }));
  const invites: TeamInvite[] = z
    .array(inviteRow)
    .parse(invitesRes.data)
    .map((r) => ({ email: r.email, fullName: r.full_name, role: r.role, createdAt: r.created_at }));

  return { mode: "live", meId: me.id, canManage, canSetPasswords: canManage && hasAdminCredentials(), members, invites };
}
