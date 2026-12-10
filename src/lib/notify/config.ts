import { z } from "zod";

/**
 * Notification channels come from environment variables (secrets never live in the database);
 * the rules (digest hour, alert score, muted channels) live in the "notifications" setting.
 */
export const NOTIFY_CHANNELS = ["email", "slack", "telegram"] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];
export const CHANNEL_LABELS: Record<NotifyChannel, string> = { email: "Email", slack: "Slack", telegram: "Telegram" };

export type EmailConfig = { apiKey: string; from: string };
export type SlackConfig = { webhookUrl: string };
export type TelegramConfig = { token: string; chatId: string };
export type ChannelConfigs = {
  email: EmailConfig | null;
  slack: SlackConfig | null;
  telegram: TelegramConfig | null;
  /** Settings that are present but wrong, in plain words. */
  problems: Partial<Record<NotifyChannel, string>>;
};

export const DEFAULT_FROM = "Madvert Leads <onboarding@resend.dev>";
const FROM = /^(?:[^<>@\r\n]{1,80} <)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/;

export function channelsFromEnv(env: Record<string, string | undefined> = process.env): ChannelConfigs {
  const problems: ChannelConfigs["problems"] = {};
  let email: EmailConfig | null = null;
  const apiKey = env.RESEND_API_KEY?.trim();
  if (apiKey) {
    const from = env.NOTIFY_FROM_EMAIL?.trim() || DEFAULT_FROM;
    if (!/^re_[A-Za-z0-9_]{8,}$/.test(apiKey)) problems.email = "RESEND_API_KEY should start with re_.";
    else if (!FROM.test(from)) problems.email = "NOTIFY_FROM_EMAIL should look like: Madvert Leads <alerts@yourdomain.com>";
    else email = { apiKey, from };
  }

  let slack: SlackConfig | null = null;
  const webhook = env.SLACK_WEBHOOK_URL?.trim();
  if (webhook) {
    if (/^https:\/\/hooks\.slack\.com\/(services|triggers)\/[A-Za-z0-9/_-]+$/.test(webhook)) slack = { webhookUrl: webhook };
    else problems.slack = "SLACK_WEBHOOK_URL should be a Slack incoming webhook (https://hooks.slack.com/services/…).";
  }

  let telegram: TelegramConfig | null = null;
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (token || chatId) {
    if (!token || !/^\d{5,15}:[A-Za-z0-9_-]{30,}$/.test(token)) problems.telegram = "TELEGRAM_BOT_TOKEN should be the token BotFather gave you (123456:ABC…).";
    else if (!chatId || !/^(-?\d{3,20}|@[A-Za-z0-9_]{5,32})$/.test(chatId)) problems.telegram = "TELEGRAM_CHAT_ID should be a chat id like -1001234567890 (or @channelname).";
    else telegram = { token, chatId };
  }
  return { email, slack, telegram, problems };
}

export const notificationSettingsSchema = z.object({
  digest_enabled: z.boolean().catch(true).default(true),
  digest_hour_local: z.number().int().min(0).max(23).catch(8).default(8),
  digest_timezone: z.string().min(1).catch("Asia/Dubai").default("Asia/Dubai"),
  digest_top_n: z.number().int().min(1).max(50).catch(20).default(20),
  instant_alert_min_score: z.number().int().min(50).max(100).catch(85).default(85),
  alerts_enabled: z.boolean().catch(true).default(true),
  /** A channel that is set up can still be switched off here. */
  muted: z
    .object({ email: z.boolean().optional(), slack: z.boolean().optional(), telegram: z.boolean().optional() })
    .catch({})
    .default({}),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export function parseNotificationSettings(value: unknown): NotificationSettings {
  const parsed = notificationSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : notificationSettingsSchema.parse({});
}

/** Per-person choices, kept in team_members.preferences.notifications. */
export const memberNotifyPrefsSchema = z.object({ digestEmail: z.boolean().optional(), hotAlertEmail: z.boolean().optional() });
export type MemberNotifyPrefs = z.infer<typeof memberNotifyPrefsSchema>;

export function memberPrefs(preferences: unknown): Required<MemberNotifyPrefs> {
  const raw = (preferences as { notifications?: unknown } | null)?.notifications;
  const parsed = memberNotifyPrefsSchema.safeParse(raw ?? {});
  const p = parsed.success ? parsed.data : {};
  return { digestEmail: p.digestEmail ?? true, hotAlertEmail: p.hotAlertEmail ?? true };
}

/** Channels that are set up and not muted. */
export function activeChannels(configs: ChannelConfigs, settings: NotificationSettings): NotifyChannel[] {
  return NOTIFY_CHANNELS.filter((c) => configs[c] !== null && !settings.muted[c]);
}

/** The portal's public address for links in messages, or "" when unknown. */
export function appUrl(env: Record<string, string | undefined> = process.env): string {
  const configured = env.APP_URL?.trim().replace(/\/$/, "");
  if (configured && /^https?:\/\/[^\s/]+$/.test(configured)) return configured;
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/$/, "")}`;
  return "";
}
