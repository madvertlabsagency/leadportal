"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { log } from "@/lib/log";
import { NOTIFY_CHANNELS, parseNotificationSettings } from "@/lib/notify/config";
import { loadNotifyContext, sendDigest, sendTestMessage } from "@/lib/notify/run";
import { RepoError } from "@/lib/outreach/repo";
import { firstIssue, type ActionResult } from "@/lib/outreach/schemas";
import { getOutreachRepo } from "@/lib/outreach/server";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const NOT_SIGNED_IN: ActionResult<never> = { ok: false, error: "Your session ended. Sign in again." };

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const rulesSchema = z.object({
  digest_enabled: z.boolean(),
  digest_hour_local: z.number().int().min(0, "Pick an hour").max(23, "Pick an hour"),
  digest_timezone: z.string().trim().min(1).max(64).refine(validTimeZone, "Unknown time zone"),
  digest_top_n: z.number().int().min(1, "Between 1 and 50 leads").max(50, "Between 1 and 50 leads"),
  alerts_enabled: z.boolean(),
  instant_alert_min_score: z.number().int().min(50, "Use a score between 50 and 100").max(100, "Use a score between 50 and 100"),
  muted: z.object({ email: z.boolean(), slack: z.boolean(), telegram: z.boolean() }),
});
export type NotificationRulesInput = z.infer<typeof rulesSchema>;

export async function saveNotificationRules(input: NotificationRulesInput): Promise<ActionResult> {
  const parsed = rulesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role !== "admin") return { ok: false, error: "Only admins can change notification rules." };
  try {
    const repo = await getOutreachRepo();
    const current = (await repo.readSetting("notifications")) as Record<string, unknown> | null;
    // Keep keys other parts of the portal use (e.g. the old channel flags) and replace the rest.
    await repo.writeSetting("notifications", { ...(current ?? {}), ...parsed.data }, member);
    log.info("settings.notifications_saved", { by: member.id });
    refresh();
    return { ok: true, message: "Notification rules saved." };
  } catch (error) {
    if (error instanceof RepoError) return { ok: false, error: error.message };
    log.error("settings.notifications_save_failed", { error: (error as Error).message });
    return { ok: false, error: "Couldn't save. Please try again." };
  }
}

const prefsSchema = z.object({ digestEmail: z.boolean(), hotAlertEmail: z.boolean() });

export async function saveMyNotificationPrefs(input: z.infer<typeof prefsSchema>): Promise<ActionResult> {
  const parsed = prefsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  try {
    const repo = await getOutreachRepo();
    await repo.savePreferences({ notifications: parsed.data }, member);
    refresh();
    return { ok: true, message: "Saved." };
  } catch (error) {
    if (error instanceof RepoError) return { ok: false, error: error.message };
    log.error("settings.prefs_save_failed", { error: (error as Error).message });
    return { ok: false, error: "Couldn't save. Please try again." };
  }
}

const channelSchema = z.enum(NOTIFY_CHANNELS);

export async function sendTestNotification(channel: string): Promise<ActionResult> {
  const parsed = channelSchema.safeParse(channel);
  if (!parsed.success) return { ok: false, error: "Unknown channel." };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Ask an admin or manager to send a test." };
  if (isDemoMode) return { ok: false, error: "Demo mode never sends messages. Add the channel's keys in Vercel to test it for real." };
  try {
    const ctx = await loadNotifyContext(await createSupabaseServerClient());
    const result = await sendTestMessage(ctx, parsed.data, { name: member.fullName || member.email, email: member.email });
    log.info("settings.notify_test", { channel: parsed.data, ok: result.ok, by: member.id });
    return result.ok ? { ok: true, message: parsed.data === "email" ? `Test email sent to ${member.email}.` : "Test message sent." } : { ok: false, error: result.error };
  } catch (error) {
    log.error("settings.notify_test_failed", { error: (error as Error).message });
    return { ok: false, error: "The test couldn't be sent. Please try again." };
  }
}

export async function sendDigestNow(): Promise<ActionResult> {
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role !== "admin") return { ok: false, error: "Only admins can send the digest by hand." };
  if (isDemoMode) return { ok: false, error: "Demo mode never sends messages." };
  try {
    const db = hasAdminCredentials() ? createSupabaseAdminClient() : await createSupabaseServerClient();
    const ctx = await loadNotifyContext(db);
    if (!ctx.channels.length) return { ok: false, error: "Set up at least one channel (email, Slack or Telegram) first." };
    const settings = parseNotificationSettings(ctx.settings);
    const result = await sendDigest({ ...ctx, settings }, { force: true });
    log.info("settings.digest_now", { by: member.id, result });
    refresh();
    return result.startsWith("sent") ? { ok: true, message: "Digest sent." } : { ok: false, error: result };
  } catch (error) {
    log.error("settings.digest_now_failed", { error: (error as Error).message });
    return { ok: false, error: "The digest couldn't be sent. Please try again." };
  }
}
