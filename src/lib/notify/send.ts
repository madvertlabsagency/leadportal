import { fetchWithRetry, type FetchLike } from "@/lib/http/retry";
import type { EmailConfig, SlackConfig, TelegramConfig } from "./config";
import type { EmailMessage } from "./format";

/**
 * Senders for the three channels, each an official API: Resend (email), a Slack incoming
 * webhook, and the Telegram Bot API. They report failures instead of throwing.
 */
export type SendResult = { ok: true; sent: number } | { ok: false; error: string };

async function errorText(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  try {
    const json = JSON.parse(body) as { message?: string; description?: string; error?: string };
    return json.message ?? json.description ?? json.error ?? body.slice(0, 200);
  } catch {
    return body.slice(0, 200);
  }
}

/** Sends up to 100 emails per request with Resend's batch endpoint. */
export async function sendEmails(config: EmailConfig, messages: EmailMessage[], fetchImpl?: FetchLike): Promise<SendResult> {
  if (!messages.length) return { ok: true, sent: 0 };
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100).map((m) => ({ from: config.from, to: [m.to], subject: m.subject, html: m.html, text: m.text }));
    const res = await fetchWithRetry(
      chunk.length === 1 ? "https://api.resend.com/emails" : "https://api.resend.com/emails/batch",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(chunk.length === 1 ? chunk[0] : chunk),
      },
      { fetch: fetchImpl },
    );
    if (!res.ok) {
      const detail = await errorText(res);
      const hint = /domain|verify/i.test(detail) ? " (verify your sending domain in Resend, or send only to your own address with onboarding@resend.dev)" : "";
      return { ok: false, error: `Email failed (${res.status}): ${detail}${hint}` };
    }
    sent += chunk.length;
  }
  return { ok: true, sent };
}

export async function sendSlack(config: SlackConfig, payload: { text: string; blocks?: unknown[] }, fetchImpl?: FetchLike): Promise<SendResult> {
  const res = await fetchWithRetry(config.webhookUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, { fetch: fetchImpl });
  if (!res.ok) return { ok: false, error: `Slack failed (${res.status}): ${await errorText(res)}` };
  return { ok: true, sent: 1 };
}

export async function sendTelegram(config: TelegramConfig, html: string, fetchImpl?: FetchLike): Promise<SendResult> {
  const res = await fetchWithRetry(
    `https://api.telegram.org/bot${config.token}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: config.chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
    },
    { fetch: fetchImpl },
  );
  if (!res.ok) {
    const detail = await errorText(res);
    const hint = res.status === 403 || /chat not found/i.test(detail) ? " (add the bot to the chat and send it a message first)" : "";
    return { ok: false, error: `Telegram failed (${res.status}): ${detail}${hint}` };
  }
  return { ok: true, sent: 1 };
}
