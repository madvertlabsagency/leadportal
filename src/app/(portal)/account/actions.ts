"use server";

import { refresh } from "next/cache";
import { getCurrentMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { log } from "@/lib/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstIssue, updateProfileSchema, type ActionResult } from "@/lib/team/schemas";

export async function updateMyName(input: { fullName: string }): Promise<ActionResult> {
  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (isDemoMode) return { ok: false, error: "Demo mode: connect Supabase to save your profile." };
  const me = await getCurrentMember();
  if (!me) return { ok: false, error: "Please sign in again." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("team_members").update({ full_name: parsed.data.fullName }).eq("id", me.id);
  if (error) {
    log.error("account.name_update_failed", { user: me.id, message: error.message });
    return { ok: false, error: "Couldn't save your name." };
  }
  refresh();
  return { ok: true, message: "Name saved." };
}
