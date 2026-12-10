import "server-only";

import { connection } from "next/server";
import { requireMember, type CurrentMember } from "@/lib/auth";
import { CHANNEL_LABELS, channelsFromEnv, memberPrefs, NOTIFY_CHANNELS, parseNotificationSettings, type NotificationSettings, type NotifyChannel } from "@/lib/notify/config";
import { NOTIFY_STATE_KEY, notifyStateSchema, type NotifyState } from "@/lib/notify/state";
import { getOutreachRepo } from "@/lib/outreach/server";
import { SHEETS_STATE_KEY, sheetsStatus, type SheetsStatus } from "@/lib/sheets/status";

export type ChannelStatus = {
  channel: NotifyChannel;
  label: string;
  configured: boolean;
  problem: string | null;
  muted: boolean;
  /** What to add in Vercel to turn it on. */
  envVars: string[];
  /** A safe hint about where messages go (never a secret). */
  target: string | null;
};

export type NotificationsPageData = {
  mode: "live" | "demo";
  me: { id: string; name: string; email: string; role: CurrentMember["role"] };
  settings: NotificationSettings;
  channels: ChannelStatus[];
  sheets: SheetsStatus;
  state: NotifyState;
  myPrefs: { digestEmail: boolean; hotAlertEmail: boolean };
  appUrlSet: boolean;
  renderedAt: number;
};

const ENV_VARS: Record<NotifyChannel, string[]> = {
  email: ["RESEND_API_KEY", "NOTIFY_FROM_EMAIL"],
  slack: ["SLACK_WEBHOOK_URL"],
  telegram: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"],
};

export async function loadNotificationsPage(): Promise<NotificationsPageData> {
  await connection();
  const member = await requireMember();
  const repo = await getOutreachRepo();
  const [rawSettings, rawState, rawSheets, prefs] = await Promise.all([
    repo.readSetting("notifications"),
    repo.readSetting(NOTIFY_STATE_KEY),
    repo.readSetting(SHEETS_STATE_KEY),
    repo.preferences(member),
  ]);
  const settings = parseNotificationSettings(rawSettings);
  const configs = channelsFromEnv();
  const channels: ChannelStatus[] = NOTIFY_CHANNELS.map((channel) => {
    const target =
      channel === "email" && configs.email
        ? `From ${configs.email.from}`
        : channel === "slack" && configs.slack
          ? "Your Slack channel's incoming webhook"
          : channel === "telegram" && configs.telegram
            ? `Chat ${configs.telegram.chatId.replace(/^(-?\d{3})\d+(\d{3})$/, "$1…$2")}`
            : null;
    return {
      channel,
      label: CHANNEL_LABELS[channel],
      configured: configs[channel] !== null,
      problem: configs.problems[channel] ?? null,
      muted: Boolean(settings.muted[channel]),
      envVars: ENV_VARS[channel],
      target,
    };
  });
  return {
    mode: repo.mode,
    me: { id: member.id, name: member.fullName || member.email, email: member.email, role: member.role },
    settings,
    channels,
    sheets: sheetsStatus(rawSheets),
    state: notifyStateSchema.safeParse(rawState ?? {}).data ?? {},
    myPrefs: memberPrefs(prefs),
    appUrlSet: Boolean(process.env.APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL),
    renderedAt: Date.now(),
  };
}
