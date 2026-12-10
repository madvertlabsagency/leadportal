import { channelsFromEnv } from "@/lib/notify/config";
import { sheetsConfigFromEnv } from "@/lib/sheets/config";

/**
 * Which integrations are configured, read from environment variables. Only states and hints
 * leave this module: never a value, not even part of one.
 */

export type KeyState = "set" | "missing" | "problem";
export type KeyStatus = {
  key: string;
  label: string;
  /** What it unlocks, in plain words. */
  purpose: string;
  envVars: string[];
  state: KeyState;
  required: boolean;
  problem: string | null;
  /** README section number with the setup steps, e.g. "11.4". */
  docs: string;
  /** Free, or what it costs. */
  cost: string;
};

type Env = Record<string, string | undefined>;
const has = (env: Env, name: string) => Boolean(env[name]?.trim());

export function keyStatuses(env: Env = process.env): KeyStatus[] {
  const out: KeyStatus[] = [];
  const add = (s: Omit<KeyStatus, "state" | "problem"> & { set: boolean; problem?: string | null }) => {
    const { set, problem = null, ...rest } = s;
    out.push({ ...rest, problem, state: problem ? "problem" : set ? "set" : "missing" });
  };

  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishable = (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  add({
    key: "supabase",
    label: "Supabase database",
    purpose: "Stores leads, the team and settings; sign-in and realtime.",
    envVars: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
    set: Boolean(url && publishable),
    problem: url && !/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url) ? "NEXT_PUBLIC_SUPABASE_URL should look like https://xxxx.supabase.co" : null,
    required: true,
    docs: "2.6",
    cost: "Free plan",
  });

  const secret = (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  add({
    key: "supabase_secret",
    label: "Supabase secret key",
    purpose: "Automatic collection, adding teammates, Sheets sync and notifications.",
    envVars: ["SUPABASE_SECRET_KEY"],
    set: Boolean(secret),
    problem: secret && /^sb_publishable_/.test(secret) ? "This is the publishable key. Use the sb_secret_… key." : null,
    required: true,
    docs: "2.6",
    cost: "Free",
  });

  const anthropic = env.ANTHROPIC_API_KEY?.trim();
  add({
    key: "anthropic",
    label: "Anthropic (Claude)",
    purpose: "AI checks of posts, contact research, outreach drafts and message scores. Without it the portal uses keyword rules.",
    envVars: ["ANTHROPIC_API_KEY"],
    set: Boolean(anthropic),
    problem: anthropic && !anthropic.startsWith("sk-ant-") ? "ANTHROPIC_API_KEY should start with sk-ant-" : null,
    required: false,
    docs: "6.2",
    cost: "Pay per use, capped by your monthly budget",
  });

  const cron = env.CRON_SECRET?.trim();
  add({
    key: "cron",
    label: "Cron secret",
    purpose: "Lets the GitHub “Run collectors now” workflow (or another scheduler) start a run.",
    envVars: ["CRON_SECRET"],
    set: Boolean(cron),
    problem: cron && cron.length < 32 ? "Use at least 32 random characters, or runs are refused" : null,
    required: false,
    docs: "10",
    cost: "Free",
  });

  const channels = channelsFromEnv(env);
  add({
    key: "email",
    label: "Email (Resend)",
    purpose: "Morning digest and hot-lead alert emails.",
    envVars: ["RESEND_API_KEY", "NOTIFY_FROM_EMAIL"],
    set: Boolean(channels.email),
    problem: channels.problems.email ?? null,
    required: false,
    docs: "11.4",
    cost: "Free up to 3,000 emails a month",
  });
  add({
    key: "slack",
    label: "Slack",
    purpose: "Digest and alerts in a Slack channel.",
    envVars: ["SLACK_WEBHOOK_URL"],
    set: Boolean(channels.slack),
    problem: channels.problems.slack ?? null,
    required: false,
    docs: "11.4",
    cost: "Free",
  });
  add({
    key: "telegram",
    label: "Telegram",
    purpose: "Digest and alerts in a Telegram group.",
    envVars: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"],
    set: Boolean(channels.telegram),
    problem: channels.problems.telegram ?? null,
    required: false,
    docs: "11.4",
    cost: "Free",
  });

  const sheets = sheetsConfigFromEnv(env);
  add({
    key: "sheets",
    label: "Google Sheets mirror",
    purpose: "Keeps a Google Sheet up to date with every lead.",
    envVars: ["GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SHEET_ID"],
    set: Boolean(sheets.config),
    problem: sheets.problem,
    required: false,
    docs: "11.3",
    cost: "Free",
  });

  const redditId = has(env, "REDDIT_CLIENT_ID");
  const redditSecret = has(env, "REDDIT_CLIENT_SECRET");
  add({
    key: "reddit",
    label: "Reddit",
    purpose: "Reads posts in the subreddits you choose (needs Reddit's approval).",
    envVars: ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"],
    set: redditId && redditSecret,
    problem: redditId !== redditSecret ? "Add both REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET" : null,
    required: false,
    docs: "6.6",
    cost: "Free",
  });

  const appUrl = env.APP_URL?.trim();
  add({
    key: "app_url",
    label: "Portal address",
    purpose: "Links in emails, Slack and Telegram messages, and opt-out links.",
    envVars: ["APP_URL"],
    set: Boolean(appUrl || env.VERCEL_PROJECT_PRODUCTION_URL),
    problem: appUrl && !/^https?:\/\/[^\s/]+/i.test(appUrl) ? "APP_URL should start with https://" : null,
    required: false,
    docs: "11.4",
    cost: "Free",
  });

  const contact = env.BOT_CONTACT_EMAIL?.trim();
  add({
    key: "bot_contact",
    label: "Bot contact email",
    purpose: "Shown on the public /bot page, so site owners can reach you about the crawler.",
    envVars: ["BOT_CONTACT_EMAIL"],
    set: Boolean(contact),
    problem: contact && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? "BOT_CONTACT_EMAIL should be an email address" : null,
    required: false,
    docs: "9",
    cost: "Free",
  });

  return out;
}
