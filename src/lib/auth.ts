import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { isDemoMode } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type CurrentMember = {
  id: string;
  email: string;
  fullName: string;
  role: "admin" | "manager" | "sdr";
  avatarUrl: string | null;
};

const DEMO_MEMBER: CurrentMember = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "demo@madvertlabs.example",
  fullName: "Demo Admin",
  role: "admin",
  avatarUrl: null,
};

const memberRowSchema = z.object({
  id: z.string(),
  email: z.string(),
  full_name: z.string().nullable(),
  role: z.enum(["admin", "manager", "sdr"]),
  avatar_url: z.string().nullable(),
  is_active: z.boolean(),
});

/**
 * Data Access Layer entry point: the signed-in, active team member, or null.
 * Memoised per request so every component can call it freely.
 */
export const getCurrentMember = cache(async (): Promise<CurrentMember | null> => {
  if (isDemoMode) return DEMO_MEMBER;

  const supabase = await createSupabaseServerClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;

  const { data, error } = await supabase
    .from("team_members")
    .select("id, email, full_name, role, avatar_url, is_active")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    console.error("[auth] failed to load team member", error.message);
    return null;
  }
  const parsed = memberRowSchema.safeParse(data);
  if (!parsed.success || !parsed.data.is_active) return null;

  return {
    id: parsed.data.id,
    email: parsed.data.email,
    fullName: parsed.data.full_name ?? parsed.data.email.split("@")[0],
    role: parsed.data.role,
    avatarUrl: parsed.data.avatar_url,
  };
});

/** Use at the top of every protected data loader. */
export async function requireMember(): Promise<CurrentMember> {
  const member = await getCurrentMember();
  if (!member) redirect("/login?error=no_access");
  return member;
}
