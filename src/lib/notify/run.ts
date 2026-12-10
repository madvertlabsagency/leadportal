import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { FetchLike } from "@/lib/http/retry";
import { sourceLabel } from "@/lib/leads/format";
import { log } from "@/lib/log";
import { startOfDayIn } from "@/lib/outreach/repo";
import {
  activeChannels,
  appUrl,
  channelsFromEnv,
  memberPrefs,
  parseNotificationSettings,
  type ChannelConfigs,
  type NotificationSettings,
  type NotifyChannel,
} from "./config";
import { alertEmail, alertSlack, alertTelegram, digestEmail, digestSlack, digestTelegram, type DigestData, type MemberFollowUps, type NotifyLead } from "./format";
import { sendEmails, sendSlack, sendTelegram, type SendResult } from "./send";
import { NOTIFY_STATE_KEY, notifyStateSchema, type NotifyState } from "./state";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Leads found more than this long ago never trigger an instant alert. */
const ALERT_WINDOW_MS = 48 * HOUR;
/** Most leads in one alert run; the rest go out on the next run. */
const ALERTS_PER_RUN = 5;
/** A missed morning digest is still sent up to this many hours after the set hour. */
const DIGEST_GRACE_HOURS = 6;

type Member = { id: string; name: string; email: string; role: string; prefs: ReturnType<typeof memberPrefs> };

export type NotifyContext = {
  db: SupabaseClient;
  configs: ChannelConfigs;
  settings: NotificationSettings;
  channels: NotifyChannel[];
  members: Member[];
  icpNames: Map<string, string>;
  appUrl: string;
  now: number;
  fetch?: FetchLike;
};

export type ChannelOutcome = Partial<Record<NotifyChannel, string>>;

export async function loadNotifyContext(db: SupabaseClient, opts: { now?: number; fetch?: FetchLike } = {}): Promise<NotifyContext> {
  const [settingsRes, teamRes, icpRes] = await Promise.all([
    db.from("settings").select("value").eq("key", "notifications").maybeSingle(),
    db.from("team_members").select("id, full_name, email, role, is_active, preferences"),
    db.from("icps").select("id, name"),
  ]);
  const settings = parseNotificationSettings(settingsRes.data?.value);
  const configs = channelsFromEnv();
  const members: Member[] = (teamRes.data ?? [])
    .filter((m) => m.is_active && typeof m.email === "string" && m.email.includes("@"))
    .map((m) => ({ id: m.id as string, name: (m.full_name as string | null) || (m.email as string).split("@")[0], email: m.email as string, role: m.role as string, prefs: memberPrefs(m.preferences) }));
  return {
    db,
    configs,
    settings,
    channels: activeChannels(configs, settings),
    members,
    icpNames: new Map((icpRes.data ?? []).map((i) => [i.id as string, i.name as string])),
    appUrl: appUrl(),
    now: opts.now ?? Date.now(),
    fetch: opts.fetch,
  };
}

type LeadRow = {
  id: string;
  company_name: string | null;
  person_name: string | null;
  person_role: string | null;
  lead_score: number;
  score_tier: "hot" | "warm" | "cold";
  summary: string | null;
  source_kind: string;
  owner_id: string | null;
  icp_id: string | null;
};
const LEAD_COLUMNS = "id, company_name, person_name, person_role, lead_score, score_tier, summary, source_kind, owner_id, icp_id";

function toNotifyLead(row: LeadRow, ctx: NotifyContext): NotifyLead {
  return {
    id: row.id,
    company: row.company_name || row.person_name || "Unnamed lead",
    person: row.company_name ? row.person_name : null,
    role: row.person_role,
    score: row.lead_score,
    tier: row.score_tier,
    icp: row.icp_id ? (ctx.icpNames.get(row.icp_id) ?? null) : null,
    summary: row.summary,
    owner: row.owner_id ? (ctx.members.find((m) => m.id === row.owner_id)?.name ?? null) : null,
    source: sourceLabel(row.source_kind),
  };
}

/** Sends one payload per active channel; emails go to whoever `emailTo` picks. */
async function deliver(
  ctx: NotifyContext,
  build: { slack: () => { text: string; blocks?: unknown[] }; telegram: () => string; emails: () => Parameters<typeof sendEmails>[1] },
): Promise<ChannelOutcome> {
  const outcome: ChannelOutcome = {};
  const tasks = ctx.channels.map(async (channel) => {
    let result: SendResult;
    if (channel === "slack" && ctx.configs.slack) result = await sendSlack(ctx.configs.slack, build.slack(), ctx.fetch);
    else if (channel === "telegram" && ctx.configs.telegram) result = await sendTelegram(ctx.configs.telegram, build.telegram(), ctx.fetch);
    else if (channel === "email" && ctx.configs.email) {
      const emails = build.emails();
      result = emails.length ? await sendEmails(ctx.configs.email, emails, ctx.fetch) : { ok: true, sent: 0 };
    } else return;
    outcome[channel] = result.ok ? `sent ${result.sent}` : result.error;
  });
  await Promise.all(tasks.map((t) => t.catch((error: unknown) => log.error("notify.channel_failed", { error: error instanceof Error ? error.message : String(error) }))));
  return outcome;
}

const failedEverywhere = (outcome: ChannelOutcome) => Object.values(outcome).length > 0 && Object.values(outcome).every((v) => !v?.startsWith("sent"));
const errorsOf = (outcome: ChannelOutcome) =>
  Object.entries(outcome)
    .filter(([, v]) => v && !v.startsWith("sent"))
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ") || null;

async function readState(db: SupabaseClient): Promise<NotifyState> {
  const { data } = await db.from("settings").select("value").eq("key", NOTIFY_STATE_KEY).maybeSingle();
  return notifyStateSchema.safeParse(data?.value ?? {}).data ?? {};
}

async function saveState(db: SupabaseClient, patch: NotifyState) {
  const current = await readState(db);
  const { error } = await db
    .from("settings")
    .upsert({ key: NOTIFY_STATE_KEY, value: { ...current, ...patch }, description: "Notification status (written by the portal)." }, { onConflict: "key" });
  if (error) log.warn("notify.state_save_failed", { error: error.message });
}

// ---------------------------------------------------------------- instant hot-lead alerts

/** Alerts once per lead when a fresh lead scores at or above the setting (85 by default). */
export async function sendHotAlerts(ctx: NotifyContext): Promise<string> {
  if (!ctx.settings.alerts_enabled) return "off";
  if (!ctx.channels.length) return "no channels";
  const { data: candidates, error } = await ctx.db
    .from("leads")
    .select(LEAD_COLUMNS)
    .eq("is_dnc", false)
    .eq("is_sample", false)
    .gte("lead_score", ctx.settings.instant_alert_min_score)
    .gte("created_at", new Date(ctx.now - ALERT_WINDOW_MS).toISOString())
    .order("lead_score", { ascending: false })
    .limit(30);
  if (error) throw new Error(`Couldn't read hot leads: ${error.message}`);
  if (!candidates?.length) return "none";

  const ids = candidates.map((c) => c.id as string);
  const { data: done } = await ctx.db.from("lead_events").select("lead_id").eq("type", "alert_sent").in("lead_id", ids);
  const alerted = new Set((done ?? []).map((d) => d.lead_id as string));
  const fresh = (candidates as LeadRow[]).filter((c) => !alerted.has(c.id)).slice(0, ALERTS_PER_RUN);
  if (!fresh.length) return "none";

  // Claim them first so a parallel run doesn't alert twice; released below if nothing went out.
  const { data: claims, error: claimError } = await ctx.db
    .from("lead_events")
    .insert(fresh.map((l) => ({ lead_id: l.id, actor_id: null, type: "alert_sent", to_value: String(l.lead_score), payload: { channels: ctx.channels, min_score: ctx.settings.instant_alert_min_score } })))
    .select("id");
  if (claimError) throw new Error(`Couldn't record alerts: ${claimError.message}`);

  const leads = fresh.map((l) => toNotifyLead(l, ctx));
  const outcome = await deliver(ctx, {
    slack: () => alertSlack(leads, ctx.appUrl),
    telegram: () => alertTelegram(leads, ctx.appUrl),
    emails: () => ctx.members.filter((m) => m.prefs.hotAlertEmail).map((m) => alertEmail(leads, ctx.appUrl, m.email)),
  });
  if (failedEverywhere(outcome) && claims?.length) {
    await ctx.db.from("lead_events").delete().in("id", claims.map((c) => c.id));
  }
  await saveState(ctx.db, { last_alert_at: new Date(ctx.now).toISOString(), last_alert_count: leads.length, last_alert_result: outcome, last_error: errorsOf(outcome) });
  log.info("notify.alerts", { leads: leads.length, outcome });
  return `${leads.length} alerted (${Object.entries(outcome).map(([k, v]) => `${k}: ${v}`).join(", ")})`;
}

// ---------------------------------------------------------------- morning digest

function localParts(now: number, timeZone: string): { date: string; hour: number; label: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value]),
  );
  const label = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(new Date(now));
  return { date: `${parts.year}${parts.month}${parts.day}`, hour: Number(parts.hour), label };
}

export function digestDue(settings: NotificationSettings, now: number): { due: boolean; date: string; reason: string } {
  const { date, hour } = localParts(now, settings.digest_timezone);
  if (!settings.digest_enabled) return { due: false, date, reason: "off" };
  if (hour < settings.digest_hour_local) return { due: false, date, reason: "not yet" };
  if (hour >= settings.digest_hour_local + DIGEST_GRACE_HOURS) return { due: false, date, reason: "missed today's window" };
  return { due: true, date, reason: "due" };
}

export async function buildDigest(ctx: NotifyContext): Promise<DigestData> {
  const tz = ctx.settings.digest_timezone;
  const todayStart = startOfDayIn(tz, new Date(ctx.now)).getTime();
  const yesterdayStart = startOfDayIn(tz, new Date(todayStart - 12 * HOUR)).getTime();
  const tomorrowStart = startOfDayIn(tz, new Date(todayStart + 36 * HOUR)).getTime();
  const [y0, y1] = [new Date(yesterdayStart).toISOString(), new Date(todayStart).toISOString()];
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;

  const [newLeads, hotLeads, messagesSent, replies, topRes, taskRes] = await Promise.all([
    count(ctx.db.from("leads").select("id", { count: "exact", head: true }).eq("is_sample", false).gte("created_at", y0).lt("created_at", y1)),
    count(ctx.db.from("leads").select("id", { count: "exact", head: true }).eq("is_sample", false).eq("score_tier", "hot").gte("created_at", y0).lt("created_at", y1)),
    count(ctx.db.from("outreach_messages").select("id", { count: "exact", head: true }).gte("sent_at", y0).lt("sent_at", y1)),
    count(ctx.db.from("lead_events").select("id", { count: "exact", head: true }).eq("type", "response_logged").gte("created_at", y0).lt("created_at", y1)),
    ctx.db
      .from("leads")
      .select(LEAD_COLUMNS)
      .eq("is_dnc", false)
      .eq("is_sample", false)
      .eq("score_tier", "hot")
      .in("status", ["new", "researching"])
      .gte("created_at", new Date(ctx.now - 14 * DAY).toISOString())
      .order("lead_score", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(ctx.settings.digest_top_n),
    ctx.db
      .from("tasks")
      .select("id, title, due_at, assignee_id, lead_id, lead:leads(company_name, person_name)")
      .eq("status", "open")
      .lt("due_at", new Date(tomorrowStart).toISOString())
      .order("due_at", { ascending: true })
      .limit(500),
  ]);
  if (topRes.error) throw new Error(`Couldn't read hot leads: ${topRes.error.message}`);

  const followUps = new Map<string, MemberFollowUps>();
  for (const task of (taskRes.data ?? []) as unknown as { title: string; due_at: string; assignee_id: string | null; lead_id: string | null; lead: { company_name: string | null; person_name: string | null } | null }[]) {
    const member = ctx.members.find((m) => m.id === task.assignee_id);
    if (!member) continue;
    const entry = followUps.get(member.id) ?? { memberId: member.id, name: member.name, count: 0, overdue: 0, items: [] };
    const overdue = Date.parse(task.due_at) < todayStart;
    entry.count++;
    if (overdue) entry.overdue++;
    if (entry.items.length < 10) entry.items.push({ title: task.title, lead: task.lead?.company_name || task.lead?.person_name || "Lead", leadId: task.lead_id, overdue });
    followUps.set(member.id, entry);
  }

  return {
    dateLabel: localParts(ctx.now, tz).label,
    timezone: tz,
    appUrl: ctx.appUrl,
    stats: { newLeads, hotLeads, messagesSent, replies },
    topLeads: ((topRes.data ?? []) as LeadRow[]).map((l) => toNotifyLead(l, ctx)),
    followUps: [...followUps.values()].sort((a, b) => b.count - a.count),
  };
}

/** The morning digest: once a day at the set hour (or now, when forced from Settings). */
export async function sendDigest(ctx: NotifyContext, opts: { force?: boolean } = {}): Promise<string> {
  if (!ctx.channels.length) return "no channels";
  const due = digestDue(ctx.settings, ctx.now);
  if (!opts.force) {
    if (!due.due) return due.reason;
    // One row per day: inserting it is the claim, so two runs can never both send.
    const claim = await ctx.db.from("settings").insert({ key: `digest_sent.${due.date}`, value: { claimed_at: new Date(ctx.now).toISOString() }, description: "Morning digest sent (written by the portal)." });
    if (claim.error) return claim.error.code === "23505" ? "already sent" : `claim failed: ${claim.error.message}`;
    // Tidy up claims older than two weeks.
    await ctx.db.from("settings").delete().like("key", "digest_sent.%").lt("updated_at", new Date(ctx.now - 14 * DAY).toISOString());
  }
  const data = await buildDigest(ctx);
  const outcome = await deliver(ctx, {
    slack: () => digestSlack(data),
    telegram: () => digestTelegram(data),
    emails: () => ctx.members.filter((m) => m.prefs.digestEmail).map((m) => digestEmail(data, { name: m.name, email: m.email, memberId: m.id })),
  });
  if (failedEverywhere(outcome) && !opts.force) await ctx.db.from("settings").delete().eq("key", `digest_sent.${due.date}`);
  await saveState(ctx.db, { last_digest_at: new Date(ctx.now).toISOString(), last_digest_leads: data.topLeads.length, last_digest_result: outcome, last_error: errorsOf(outcome) });
  log.info("notify.digest", { leads: data.topLeads.length, outcome, forced: Boolean(opts.force) });
  return `sent (${Object.entries(outcome).map(([k, v]) => `${k}: ${v}`).join(", ")})`;
}

/** Called by every scheduler tick: instant alerts, then the digest when it's due. */
export async function runNotifications(db: SupabaseClient, opts: { now?: number; fetch?: FetchLike } = {}): Promise<{ alerts: string; digest: string }> {
  const ctx = await loadNotifyContext(db, opts);
  if (!ctx.channels.length) return { alerts: "no channels", digest: "no channels" };
  let alerts = "error";
  let digest = "error";
  try {
    alerts = await sendHotAlerts(ctx);
  } catch (error) {
    log.error("notify.alerts_failed", { error: error instanceof Error ? error.message : String(error) });
  }
  try {
    digest = await sendDigest(ctx);
  } catch (error) {
    log.error("notify.digest_failed", { error: error instanceof Error ? error.message : String(error) });
  }
  return { alerts, digest };
}

/** A short test message on one channel, from Settings. */
export async function sendTestMessage(ctx: NotifyContext, channel: NotifyChannel, to: { name: string; email: string }): Promise<SendResult> {
  const sample: NotifyLead = {
    id: "test",
    company: "Test message from your lead portal",
    person: to.name,
    role: null,
    score: Math.max(ctx.settings.instant_alert_min_score, 90),
    tier: "hot",
    icp: null,
    summary: "If you can read this, notifications on this channel work.",
    owner: null,
    source: "Test",
  };
  const appUrl = "";
  if (channel === "slack") return ctx.configs.slack ? sendSlack(ctx.configs.slack, alertSlack([sample], appUrl), ctx.fetch) : { ok: false, error: "Slack isn't set up." };
  if (channel === "telegram") return ctx.configs.telegram ? sendTelegram(ctx.configs.telegram, alertTelegram([sample], appUrl), ctx.fetch) : { ok: false, error: "Telegram isn't set up." };
  return ctx.configs.email ? sendEmails(ctx.configs.email, [{ ...alertEmail([sample], appUrl, to.email), subject: "Test: lead portal notifications work" }], ctx.fetch) : { ok: false, error: "Email isn't set up." };
}
