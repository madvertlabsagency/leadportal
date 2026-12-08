"use server";

import { refresh } from "next/cache";
import { getCurrentMember, type CurrentMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { log } from "@/lib/log";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  addMemberSchema,
  firstIssue,
  resetPasswordSchema,
  revokeInviteSchema,
  ROLE_INFO,
  updateMemberSchema,
  type ActionResult,
  type AddMemberInput,
} from "@/lib/team/schemas";

const DEMO: ActionResult = { ok: false, error: "Demo mode: connect Supabase to manage your real team." };
const NO_SECRET: ActionResult = {
  ok: false,
  error: "Setting passwords needs SUPABASE_SECRET_KEY on the server (see README). Use “Email link” for now.",
};
/** Long enough to be permanent; "none" lifts it. */
const DEACTIVATED_BAN = "876000h";

type Guard = { ok: true; me: CurrentMember } | { ok: false; result: ActionResult };

/** Every action re-checks the caller on the server: the UI hiding a button is not security. */
async function guardAdmin(): Promise<Guard> {
  if (isDemoMode) return { ok: false, result: DEMO };
  const me = await getCurrentMember();
  if (!me || me.role !== "admin") return { ok: false, result: { ok: false, error: "Only admins can manage the team." } };
  return { ok: true, me };
}

export async function addMember(input: AddMemberInput): Promise<ActionResult> {
  const parsed = addMemberSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const guard = await guardAdmin();
  if (!guard.ok) return guard.result;
  const { fullName, email, role, method, password } = parsed.data;
  if (method === "password" && !hasAdminCredentials()) return NO_SECRET;

  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase.from("team_members").select("id").eq("email", email).maybeSingle();
  if (existing) return { ok: false, error: `${email} is already on the team.` };

  // RLS: only admins may write invites.
  const { error: inviteError } = await supabase
    .from("team_invites")
    .upsert({ email, role, full_name: fullName, invited_by: guard.me.id, accepted_at: null }, { onConflict: "email" });
  if (inviteError) {
    log.error("team.invite_failed", { by: guard.me.id, code: inviteError.code, message: inviteError.message });
    return { ok: false, error: "Couldn't save the invite. Please try again." };
  }

  if (method === "password") {
    // The on_auth_user_created trigger turns the invite into a team member.
    const { error } = await createSupabaseAdminClient().auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error) {
      log.error("team.create_user_failed", { by: guard.me.id, code: error.code, message: error.message });
      const exists = error.code === "email_exists" || /already (been )?registered|already exists/i.test(error.message);
      return {
        ok: false,
        error: exists
          ? "An account with this email already exists. Ask them to sign in, or reset their password from the list."
          : "The invite was saved, but the account couldn't be created. Please try again.",
      };
    }
    log.info("team.member_added", { by: guard.me.id, role, method });
    refresh();
    return { ok: true, message: `${fullName} can sign in now as ${ROLE_INFO[role].label}.` };
  }

  log.info("team.invite_added", { by: guard.me.id, role, method });
  refresh();
  return { ok: true, message: `Invite saved. ${fullName} can now sign in with an email link.` };
}

export async function updateMember(input: { id: string; role?: string; isActive?: boolean }): Promise<ActionResult> {
  const parsed = updateMemberSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const guard = await guardAdmin();
  if (!guard.ok) return guard.result;
  const { id, role, isActive } = parsed.data;
  if (id === guard.me.id) return { ok: false, error: "You can't change your own role or deactivate yourself." };

  const supabase = await createSupabaseServerClient();
  const patch: { role?: string; is_active?: boolean } = {};
  if (role !== undefined) patch.role = role;
  if (isActive !== undefined) patch.is_active = isActive;
  const { data, error } = await supabase.from("team_members").update(patch).eq("id", id).select("full_name").maybeSingle();
  if (error || !data) {
    log.error("team.update_failed", { by: guard.me.id, target: id, message: error?.message ?? "not found" });
    return { ok: false, error: "Couldn't update this team member." };
  }

  // Also block (or unblock) sign-in itself, not just data access.
  if (isActive !== undefined && hasAdminCredentials()) {
    const { error: banError } = await createSupabaseAdminClient().auth.admin.updateUserById(id, {
      ban_duration: isActive ? "none" : DEACTIVATED_BAN,
    });
    if (banError) log.warn("team.ban_update_failed", { target: id, message: banError.message });
  }

  log.info("team.member_updated", { by: guard.me.id, target: id, ...patch });
  refresh();
  const name = data.full_name ?? "Team member";
  if (isActive === false) return { ok: true, message: `${name} was deactivated and can no longer sign in.` };
  if (isActive === true) return { ok: true, message: `${name} is active again.` };
  return { ok: true, message: `${name} is now ${ROLE_INFO[role!].label}.` };
}

export async function resetMemberPassword(input: { id: string; password: string }): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const guard = await guardAdmin();
  if (!guard.ok) return guard.result;
  if (!hasAdminCredentials()) return NO_SECRET;

  const { error } = await createSupabaseAdminClient().auth.admin.updateUserById(parsed.data.id, {
    password: parsed.data.password,
  });
  if (error) {
    log.error("team.password_reset_failed", { by: guard.me.id, target: parsed.data.id, message: error.message });
    return { ok: false, error: "Couldn't set the new password. Please try again." };
  }
  log.info("team.password_reset", { by: guard.me.id, target: parsed.data.id });
  return { ok: true, message: "New password set. Share it privately and ask them to change it." };
}

export async function revokeInvite(input: { email: string }): Promise<ActionResult> {
  const parsed = revokeInviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const guard = await guardAdmin();
  if (!guard.ok) return guard.result;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("team_invites").delete().eq("email", parsed.data.email).is("accepted_at", null);
  if (error) {
    log.error("team.revoke_failed", { by: guard.me.id, message: error.message });
    return { ok: false, error: "Couldn't revoke the invite." };
  }
  log.info("team.invite_revoked", { by: guard.me.id });
  refresh();
  return { ok: true, message: "Invite revoked." };
}
