/**
 * Message builders for the morning digest and hot-lead alerts, one per channel.
 * Pure functions: everything they show comes in through the arguments.
 */

export type NotifyLead = {
  id: string;
  company: string;
  person: string | null;
  role: string | null;
  score: number;
  tier: "hot" | "warm" | "cold";
  icp: string | null;
  summary: string | null;
  owner: string | null;
  source: string;
};

export type FollowUpItem = { title: string; lead: string; leadId: string | null; overdue: boolean };
export type MemberFollowUps = { memberId: string; name: string; count: number; overdue: number; items: FollowUpItem[] };

export type DigestData = {
  /** "Thursday 10 December" in the team's time zone. */
  dateLabel: string;
  timezone: string;
  appUrl: string;
  stats: { newLeads: number; hotLeads: number; messagesSent: number; replies: number };
  topLeads: NotifyLead[];
  followUps: MemberFollowUps[];
};

export type EmailMessage = { to: string; subject: string; html: string; text: string };

const BRAND = "#0f6bff";
const INK = "#0b1220";
const MUTED = "#5b6578";
const BORDER = "#e3e9f2";
const TIER_STYLE = { hot: ["#fde4e0", "#b42318"], warm: ["#fef0d4", "#92400e"], cold: ["#eef1f5", "#475467"] } as const;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Slack mrkdwn needs only &, < and > escaped. */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function clip(text: string | null | undefined, max: number): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function leadUrl(appUrl: string, id: string): string | null {
  return appUrl ? `${appUrl}/leads/${id}` : null;
}

function personLine(lead: NotifyLead): string {
  return [lead.person, lead.role].filter(Boolean).join(", ");
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- digest: email

export function digestEmail(data: DigestData, recipient: { name: string; email: string; memberId: string }): EmailMessage {
  const mine = data.followUps.find((f) => f.memberId === recipient.memberId);
  const first = recipient.name.split(" ")[0] || "there";
  const subject = `${data.topLeads.length ? `${plural(data.topLeads.length, "hot lead")} to work` : "Your morning digest"}${mine?.count ? ` · ${plural(mine.count, "follow-up")} due` : ""} — ${data.dateLabel}`;

  const stat = (label: string, value: number) =>
    `<td style="padding:10px 12px;border:1px solid ${BORDER};border-radius:10px;background:#f5f8fc;width:25%"><div style="font-size:20px;font-weight:600;color:${INK}">${value}</div><div style="font-size:12px;color:${MUTED}">${escapeHtml(label)}</div></td>`;

  const leadRows = data.topLeads
    .map((lead, i) => {
      const url = leadUrl(data.appUrl, lead.id);
      const [bg, fg] = TIER_STYLE[lead.tier];
      const name = escapeHtml(clip(lead.company, 80));
      const title = url ? `<a href="${escapeHtml(url)}" style="color:${INK};font-weight:600;text-decoration:none">${name}</a>` : `<strong>${name}</strong>`;
      const meta = [personLine(lead), lead.icp, lead.owner ? `Owner: ${lead.owner}` : "Unassigned"].filter(Boolean).map((t) => escapeHtml(clip(t, 60))).join(" · ");
      return `<tr><td style="padding:10px 0;border-bottom:1px solid ${BORDER};vertical-align:top;width:28px;color:${MUTED};font-size:12px">${i + 1}</td><td style="padding:10px 8px 10px 0;border-bottom:1px solid ${BORDER};vertical-align:top">${title}<div style="font-size:12px;color:${MUTED};margin-top:2px">${meta}</div>${lead.summary ? `<div style="font-size:12.5px;color:#1d2433;margin-top:4px">${escapeHtml(clip(lead.summary, 180))}</div>` : ""}</td><td style="padding:10px 0;border-bottom:1px solid ${BORDER};vertical-align:top;text-align:right;white-space:nowrap"><span style="display:inline-block;padding:2px 9px;border-radius:999px;background:${bg};color:${fg};font-weight:600;font-size:12px">${lead.score}</span></td></tr>`;
    })
    .join("");

  const followUps = mine?.items.length
    ? `<h2 style="font-size:15px;margin:28px 0 8px;color:${INK}">Your follow-ups due today${mine.overdue ? ` <span style="color:#b42318;font-weight:500">(${mine.overdue} overdue)</span>` : ""}</h2><ul style="margin:0;padding-left:18px;color:#1d2433;font-size:13px;line-height:1.6">${mine.items
        .map((item) => {
          const url = item.leadId ? leadUrl(data.appUrl, item.leadId) : null;
          const label = `${escapeHtml(clip(item.title, 90))} — ${escapeHtml(clip(item.lead, 60))}`;
          return `<li>${url ? `<a href="${escapeHtml(url)}" style="color:${BRAND}">${label}</a>` : label}${item.overdue ? ' <span style="color:#b42318">overdue</span>' : ""}</li>`;
        })
        .join("")}${mine.count > mine.items.length ? `<li style="color:${MUTED}">…and ${mine.count - mine.items.length} more in Tasks</li>` : ""}</ul>`
    : "";

  const team = data.followUps.filter((f) => f.count > 0 && f.memberId !== recipient.memberId);
  const teamLine = team.length
    ? `<p style="font-size:12.5px;color:${MUTED};margin:16px 0 0">Team follow-ups due: ${team.map((f) => `${escapeHtml(f.name)} ${f.count}`).join(" · ")}</p>`
    : "";

  const cta = data.appUrl
    ? `<p style="margin:28px 0 0"><a href="${escapeHtml(data.appUrl)}/leads?tier=hot&amp;sort=score" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:10px">Open hot leads</a></p>`
    : "";

  const html = `<!doctype html><html><body style="margin:0;background:#f5f8fc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif;color:${INK}"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f8fc;padding:24px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid ${BORDER};border-radius:16px;padding:28px"><tr><td>
<div style="font-size:13px;font-weight:700;letter-spacing:.02em;color:${INK}">MADVERT <span style="color:${BRAND}">LABS</span></div>
<h1 style="font-size:20px;margin:14px 0 4px;color:${INK}">Good morning, ${escapeHtml(first)}</h1>
<p style="margin:0;color:${MUTED};font-size:13px">${escapeHtml(data.dateLabel)} · yesterday in numbers</p>
<table role="presentation" width="100%" cellspacing="6" cellpadding="0" style="margin:14px -6px 0"><tr>${stat("new leads", data.stats.newLeads)}${stat("hot leads", data.stats.hotLeads)}${stat("messages sent", data.stats.messagesSent)}${stat("replies logged", data.stats.replies)}</tr></table>
<h2 style="font-size:15px;margin:26px 0 4px;color:${INK}">Top ${data.topLeads.length} hot leads to work today</h2>
${data.topLeads.length ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${leadRows}</table>` : `<p style="color:${MUTED};font-size:13px">No open hot leads right now. New ones arrive as the sources run.</p>`}
${followUps}${teamLine}${cta}
<p style="margin:28px 0 0;font-size:11.5px;color:${MUTED}">Sent by the Madvert Labs lead portal. Turn this email off under Settings → Notifications. Business contact info only — honour opt-outs.</p>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    `Good morning, ${first} — ${data.dateLabel}`,
    `Yesterday: ${data.stats.newLeads} new leads, ${data.stats.hotLeads} hot, ${data.stats.messagesSent} messages sent, ${data.stats.replies} replies logged.`,
    "",
    `Top ${data.topLeads.length} hot leads:`,
    ...data.topLeads.map((l, i) => `${i + 1}. ${l.company} (${l.score})${personLine(l) ? ` — ${personLine(l)}` : ""}${leadUrl(data.appUrl, l.id) ? ` ${leadUrl(data.appUrl, l.id)}` : ""}`),
    ...(mine?.items.length ? ["", "Your follow-ups due today:", ...mine.items.map((it) => `- ${it.title} — ${it.lead}${it.overdue ? " (overdue)" : ""}`)] : []),
  ].join("\n");

  return { to: recipient.email, subject, html, text };
}

// ---------------------------------------------------------------- digest: Slack and Telegram

export function digestSlack(data: DigestData): { text: string; blocks: unknown[] } {
  const header = `Morning digest · ${data.dateLabel}`;
  const stats = `Yesterday: *${data.stats.newLeads}* new leads · *${data.stats.hotLeads}* hot · *${data.stats.messagesSent}* messages sent · *${data.stats.replies}* replies`;
  const lines = data.topLeads.slice(0, 20).map((l, i) => {
    const url = leadUrl(data.appUrl, l.id);
    const name = escapeSlack(clip(l.company, 60));
    const who = personLine(l) ? ` — ${escapeSlack(clip(personLine(l), 50))}` : "";
    return `${i + 1}. ${url ? `<${url}|${name}>` : `*${name}*`} \`${l.score}\`${who}${l.owner ? ` · ${escapeSlack(l.owner)}` : ""}`;
  });
  const follow = data.followUps.filter((f) => f.count > 0).map((f) => `${escapeSlack(f.name)}: ${f.count}${f.overdue ? ` (${f.overdue} overdue)` : ""}`);
  const blocks: unknown[] = [
    { type: "header", text: { type: "plain_text", text: header } },
    { type: "section", text: { type: "mrkdwn", text: stats } },
    { type: "section", text: { type: "mrkdwn", text: lines.length ? `*Top ${lines.length} hot leads to work today*\n${lines.join("\n")}`.slice(0, 2900) : "_No open hot leads right now._" } },
  ];
  if (follow.length) blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: `Follow-ups due today — ${follow.join(" · ")}` }] });
  return { text: `${header}: ${data.topLeads.length} hot leads to work`, blocks };
}

export function digestTelegram(data: DigestData): string {
  const lines = data.topLeads.slice(0, 20).map((l, i) => {
    const url = leadUrl(data.appUrl, l.id);
    const name = escapeHtml(clip(l.company, 50));
    return `${i + 1}. ${url ? `<a href="${escapeHtml(url)}">${name}</a>` : `<b>${name}</b>`} <code>${l.score}</code>${l.owner ? ` · ${escapeHtml(l.owner)}` : ""}`;
  });
  const follow = data.followUps.filter((f) => f.count > 0).map((f) => `${escapeHtml(f.name)} ${f.count}${f.overdue ? ` (${f.overdue} overdue)` : ""}`);
  const text = [
    `<b>Morning digest · ${escapeHtml(data.dateLabel)}</b>`,
    `Yesterday: ${data.stats.newLeads} new leads · ${data.stats.hotLeads} hot · ${data.stats.messagesSent} messages · ${data.stats.replies} replies`,
    "",
    lines.length ? `<b>Top ${lines.length} hot leads</b>` : "<i>No open hot leads right now.</i>",
    ...lines,
    ...(follow.length ? ["", `Follow-ups due today: ${follow.join(" · ")}`] : []),
  ].join("\n");
  return text.length > 4000 ? `${text.slice(0, 3990)}…` : text;
}

// ---------------------------------------------------------------- hot-lead alerts

export function alertTitle(leads: NotifyLead[]): string {
  return leads.length === 1 ? `🔥 Hot lead (${leads[0].score}): ${clip(leads[0].company, 60)}` : `🔥 ${leads.length} new hot leads`;
}

export function alertSlack(leads: NotifyLead[], appUrl: string): { text: string; blocks: unknown[] } {
  const blocks = leads.slice(0, 10).map((l) => {
    const url = leadUrl(appUrl, l.id);
    const name = escapeSlack(clip(l.company, 80));
    const meta = [personLine(l), l.icp, l.source].filter(Boolean).map((t) => escapeSlack(clip(t, 60))).join(" · ");
    return {
      type: "section",
      text: { type: "mrkdwn", text: `*${url ? `<${url}|${name}>` : name}* · score *${l.score}*\n${meta}${l.summary ? `\n>${escapeSlack(clip(l.summary, 240))}` : ""}` },
    };
  });
  return { text: alertTitle(leads), blocks: [{ type: "section", text: { type: "mrkdwn", text: `*${escapeSlack(alertTitle(leads))}*` } }, ...blocks] };
}

export function alertTelegram(leads: NotifyLead[], appUrl: string): string {
  const parts = leads.slice(0, 10).map((l) => {
    const url = leadUrl(appUrl, l.id);
    const name = escapeHtml(clip(l.company, 60));
    const meta = [personLine(l), l.icp].filter(Boolean).map((t) => escapeHtml(clip(t, 60))).join(" · ");
    return `${url ? `<a href="${escapeHtml(url)}">${name}</a>` : `<b>${name}</b>`} — score <b>${l.score}</b>${meta ? `\n${meta}` : ""}${l.summary ? `\n<i>${escapeHtml(clip(l.summary, 200))}</i>` : ""}`;
  });
  return [`<b>${escapeHtml(alertTitle(leads))}</b>`, ...parts].join("\n\n").slice(0, 4000);
}

export function alertEmail(leads: NotifyLead[], appUrl: string, to: string): EmailMessage {
  const items = leads
    .slice(0, 10)
    .map((l) => {
      const url = leadUrl(appUrl, l.id);
      const name = escapeHtml(clip(l.company, 80));
      const meta = [personLine(l), l.icp, l.owner ? `Owner: ${l.owner}` : "Unassigned"].filter(Boolean).map((t) => escapeHtml(clip(t, 60))).join(" · ");
      return `<div style="padding:12px 0;border-bottom:1px solid ${BORDER}">${url ? `<a href="${escapeHtml(url)}" style="color:${INK};font-weight:600;text-decoration:none">${name}</a>` : `<strong>${name}</strong>`} <span style="display:inline-block;padding:1px 8px;border-radius:999px;background:#fde4e0;color:#b42318;font-weight:600;font-size:12px">${l.score}</span><div style="font-size:12px;color:${MUTED};margin-top:2px">${meta}</div>${l.summary ? `<div style="font-size:13px;margin-top:4px">${escapeHtml(clip(l.summary, 220))}</div>` : ""}</div>`;
    })
    .join("");
  const html = `<!doctype html><html><body style="margin:0;background:#f5f8fc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif;color:${INK}"><div style="max-width:600px;margin:0 auto;padding:24px 12px"><div style="background:#fff;border:1px solid ${BORDER};border-radius:16px;padding:24px"><div style="font-size:13px;font-weight:700;color:${INK}">MADVERT <span style="color:${BRAND}">LABS</span></div><h1 style="font-size:18px;margin:12px 0 4px">${escapeHtml(alertTitle(leads))}</h1><p style="margin:0;color:${MUTED};font-size:13px">Intent is freshest right now — reach out soon.</p>${items}<p style="margin:20px 0 0;font-size:11.5px;color:${MUTED}">Turn these alerts off under Settings → Notifications.</p></div></div></body></html>`;
  const text = [alertTitle(leads), ...leads.slice(0, 10).map((l) => `- ${l.company} (${l.score})${leadUrl(appUrl, l.id) ? ` ${leadUrl(appUrl, l.id)}` : ""}`)].join("\n");
  return { to, subject: alertTitle(leads), html, text };
}
