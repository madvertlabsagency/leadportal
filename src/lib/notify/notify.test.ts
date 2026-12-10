import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeChannels, channelsFromEnv, memberPrefs, parseNotificationSettings } from "./config";
import { alertSlack, alertTelegram, digestEmail, digestSlack, digestTelegram, escapeHtml, type DigestData, type NotifyLead } from "./format";
import { sendEmails, sendSlack, sendTelegram } from "./send";

vi.mock("server-only", () => ({}));

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
const mockFetch = (fn: FetchFn) => vi.fn<FetchFn>(fn);

const SLACK = "https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXXXXXX";
const TG_TOKEN = "123456789:AAH-abcdefghijklmnopqrstuvwxyz0123456";

const lead = (patch: Partial<NotifyLead> = {}): NotifyLead => ({
  id: "lead-1",
  company: "Al Noor <Realty> & Co",
  person: "Layla Saeed",
  role: "Founder",
  score: 91,
  tier: "hot",
  icp: "Real Estate — UAE",
  summary: "Needs a Meta ads agency for an off-plan launch.",
  owner: "Sara Khan",
  source: "Reddit",
  ...patch,
});

const digest = (patch: Partial<DigestData> = {}): DigestData => ({
  dateLabel: "Thursday 10 December",
  timezone: "Asia/Dubai",
  appUrl: "https://portal.example",
  stats: { newLeads: 12, hotLeads: 3, messagesSent: 40, replies: 5 },
  topLeads: [lead(), lead({ id: "lead-2", company: "Skyward", score: 88 })],
  followUps: [
    { memberId: "u1", name: "Sara Khan", count: 2, overdue: 1, items: [{ title: "Follow-up 1 on WhatsApp", lead: "Skyward", leadId: "lead-2", overdue: true }, { title: "Call back", lead: "Azure", leadId: null, overdue: false }] },
    { memberId: "u2", name: "Omar", count: 1, overdue: 0, items: [{ title: "Follow-up 2", lead: "Linea", leadId: "lead-3", overdue: false }] },
  ],
  ...patch,
});

describe("channel config", () => {
  it("turns channels on only with valid keys", () => {
    expect(channelsFromEnv({})).toEqual({ email: null, slack: null, telegram: null, problems: {} });
    const all = channelsFromEnv({ RESEND_API_KEY: "re_123456789abc", SLACK_WEBHOOK_URL: SLACK, TELEGRAM_BOT_TOKEN: TG_TOKEN, TELEGRAM_CHAT_ID: "-1001234567890" });
    expect(all.email).toEqual({ apiKey: "re_123456789abc", from: "Madvert Leads <onboarding@resend.dev>" });
    expect(all.slack?.webhookUrl).toBe(SLACK);
    expect(all.telegram?.chatId).toBe("-1001234567890");
  });

  it("explains wrong values", () => {
    const bad = channelsFromEnv({ RESEND_API_KEY: "sk-nope", SLACK_WEBHOOK_URL: "https://evil.example/hook", TELEGRAM_BOT_TOKEN: TG_TOKEN });
    expect(bad.email).toBeNull();
    expect(bad.problems.email).toMatch(/re_/);
    expect(bad.problems.slack).toMatch(/hooks\.slack\.com/);
    expect(bad.problems.telegram).toMatch(/TELEGRAM_CHAT_ID/);
    expect(channelsFromEnv({ RESEND_API_KEY: "re_123456789abc", NOTIFY_FROM_EMAIL: "not an address" }).problems.email).toMatch(/NOTIFY_FROM_EMAIL/);
  });

  it("parses rules with safe defaults and honours mutes", () => {
    const s = parseNotificationSettings({ digest_hour_local: 99, instant_alert_min_score: 90, muted: { slack: true } });
    expect(s.digest_hour_local).toBe(8);
    expect(s.instant_alert_min_score).toBe(90);
    expect(s.digest_top_n).toBe(20);
    const configs = channelsFromEnv({ SLACK_WEBHOOK_URL: SLACK, RESEND_API_KEY: "re_123456789abc" });
    expect(activeChannels(configs, s)).toEqual(["email"]);
    expect(memberPrefs({ notifications: { digestEmail: false } })).toEqual({ digestEmail: false, hotAlertEmail: true });
    expect(memberPrefs(null)).toEqual({ digestEmail: true, hotAlertEmail: true });
  });
});

describe("message formats", () => {
  it("escapes lead text in HTML and Telegram", () => {
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe("&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;");
    const tg = alertTelegram([lead()], "https://portal.example");
    expect(tg).toContain("Al Noor &lt;Realty&gt; &amp; Co");
    expect(tg).not.toContain("<Realty>");
    expect(tg).toContain('<a href="https://portal.example/leads/lead-1">');
  });

  it("escapes Slack text and links leads", () => {
    const slack = alertSlack([lead()], "https://portal.example");
    const json = JSON.stringify(slack.blocks);
    expect(json).toContain("Al Noor &lt;Realty&gt; &amp; Co");
    expect(json).toContain("<https://portal.example/leads/lead-1|");
    expect(slack.text).toMatch(/Hot lead \(91\)/);
  });

  it("personalises the digest email with the reader's follow-ups", () => {
    const mail = digestEmail(digest(), { name: "Sara Khan", email: "sara@example.com", memberId: "u1" });
    expect(mail.to).toBe("sara@example.com");
    expect(mail.subject).toBe("2 hot leads to work · 2 follow-ups due — Thursday 10 December");
    expect(mail.html).toContain("Good morning, Sara");
    expect(mail.html).toContain("Your follow-ups due today");
    expect(mail.html).toContain("1 overdue");
    expect(mail.html).toContain("Team follow-ups due: Omar 1");
    expect(mail.html).toContain("Al Noor &lt;Realty&gt; &amp; Co");
    expect(mail.html).not.toContain("<Realty>");
    expect(mail.text).toContain("1. Al Noor <Realty> & Co (91)");

    const other = digestEmail(digest({ followUps: [] }), { name: "Omar", email: "o@example.com", memberId: "u2" });
    expect(other.subject).toBe("2 hot leads to work — Thursday 10 December");
    expect(other.html).not.toContain("Your follow-ups due today");
  });

  it("builds short digests for Slack and Telegram", () => {
    const slack = digestSlack(digest());
    expect(JSON.stringify(slack.blocks)).toContain("Sara Khan: 2 (1 overdue)");
    const tg = digestTelegram(digest({ topLeads: Array.from({ length: 50 }, (_, i) => lead({ id: `l${i}`, company: `Company ${i}`.repeat(5) })) }));
    expect(tg.length).toBeLessThanOrEqual(4000);
    expect(tg).toContain("<b>Top 20 hot leads</b>");
  });

  it("handles an empty digest", () => {
    const mail = digestEmail(digest({ topLeads: [], followUps: [] }), { name: "Sara", email: "s@example.com", memberId: "u1" });
    expect(mail.subject).toBe("Your morning digest — Thursday 10 December");
    expect(mail.html).toContain("No open hot leads right now");
  });
});

describe("senders (mocked)", () => {
  it("sends one email directly and many with the batch endpoint", async () => {
    const fetchMock = mockFetch(async () => Response.json({ id: "x" }));
    const config = { apiKey: "re_123456789abc", from: "Leads <a@b.co>" };
    const one = await sendEmails(config, [{ to: "a@x.co", subject: "s", html: "<p>h</p>", text: "t" }], fetchMock);
    expect(one).toEqual({ ok: true, sent: 1 });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    const many = await sendEmails(config, Array.from({ length: 3 }, (_, i) => ({ to: `p${i}@x.co`, subject: "s", html: "h", text: "t" })), fetchMock);
    expect(many).toEqual({ ok: true, sent: 3 });
    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails/batch");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_123456789abc");
    expect(JSON.parse(String(init.body))).toHaveLength(3);
  });

  it("reports provider errors with a hint", async () => {
    const fetchMock = mockFetch(async () => Response.json({ message: "The domain is not verified" }, { status: 403 }));
    const result = await sendEmails({ apiKey: "re_123456789abc", from: "a@b.co" }, [{ to: "x@y.co", subject: "s", html: "h", text: "t" }], fetchMock);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/verify your sending domain/);

    const tg = await sendTelegram({ token: TG_TOKEN, chatId: "-100123" }, "hi", mockFetch(async () => Response.json({ description: "Bad Request: chat not found" }, { status: 400 })));
    expect(tg.ok).toBe(false);
    if (!tg.ok) expect(tg.error).toMatch(/add the bot to the chat/);
  });

  it("posts to Slack and Telegram", async () => {
    const fetchMock = mockFetch(async () => new Response("ok"));
    expect(await sendSlack({ webhookUrl: SLACK }, { text: "hi" }, fetchMock)).toEqual({ ok: true, sent: 1 });
    expect(await sendTelegram({ token: TG_TOKEN, chatId: "-100123" }, "<b>hi</b>", fetchMock)).toEqual({ ok: true, sent: 1 });
    const body = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ chat_id: "-100123", parse_mode: "HTML" });
    expect(fetchMock.mock.calls[1][0]).toBe(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`);
  });
});

// ---------------------------------------------------------------- runner, against a fake database

type Row = Record<string, unknown>;

/** A tiny stand-in for the Supabase query builder: enough for the notification runner. */
function fakeDb(tables: Record<string, Row[]>) {
  let nextId = 1000;
  const from = (table: string) => {
    const state: { op: "select" | "insert" | "upsert" | "delete"; filters: ((r: Row) => boolean)[]; payload: Row | Row[] | null; head: boolean; limit?: number } = {
      op: "select",
      filters: [],
      payload: null,
      head: false,
    };
    const rows = () => (tables[table] ??= []);
    const run = (single = false) => {
      if (state.op === "insert") {
        const list = (Array.isArray(state.payload) ? state.payload : [state.payload]) as Row[];
        const items = list.map((r): Row => ({ id: nextId++, updated_at: new Date().toISOString(), ...r }));
        if (table === "settings" && items.some((i) => rows().some((r) => r.key === i.key))) return { data: null, error: { code: "23505", message: "duplicate key" } };
        rows().push(...items);
        return { data: items, error: null };
      }
      if (state.op === "upsert") {
        const item = state.payload as Row;
        const existing = rows().find((r) => r.key === item.key);
        if (existing) Object.assign(existing, item);
        else rows().push({ ...item });
        return { data: [item], error: null };
      }
      const matched = rows().filter((r) => state.filters.every((f) => f(r)));
      if (state.op === "delete") {
        tables[table] = rows().filter((r) => !matched.includes(r));
        return { data: matched, error: null };
      }
      if (state.head) return { data: null, count: matched.length, error: null };
      const limited = matched.slice(0, state.limit ?? matched.length);
      return single ? { data: limited[0] ?? null, error: null } : { data: limited, error: null };
    };
    const builder = {
      select(_cols?: string, opts?: { head?: boolean }) {
        if (state.op === "select") state.head = Boolean(opts?.head);
        return builder;
      },
      insert(payload: Row | Row[]) {
        state.op = "insert";
        state.payload = payload;
        return builder;
      },
      upsert(payload: Row) {
        state.op = "upsert";
        state.payload = payload;
        return builder;
      },
      delete() {
        state.op = "delete";
        return builder;
      },
      eq(col: string, value: unknown) {
        state.filters.push((r) => r[col] === value);
        return builder;
      },
      in(col: string, values: unknown[]) {
        state.filters.push((r) => values.includes(r[col]));
        return builder;
      },
      gte(col: string, value: string | number) {
        state.filters.push((r) => (r[col] as string | number) >= value);
        return builder;
      },
      lt(col: string, value: string | number) {
        state.filters.push((r) => (r[col] as string | number) < value);
        return builder;
      },
      like(col: string, pattern: string) {
        const prefix = pattern.replace(/%$/, "");
        state.filters.push((r) => String(r[col]).startsWith(prefix));
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        state.limit = n;
        return builder;
      },
      maybeSingle() {
        return Promise.resolve(run(true));
      },
      then<T>(resolve: (v: ReturnType<typeof run>) => T, reject?: (e: unknown) => T) {
        return Promise.resolve(run()).then(resolve, reject);
      },
    };
    return builder;
  };
  return { from, tables };
}

const NOW = Date.parse("2026-12-10T04:30:00Z"); // 08:30 in Dubai

function world() {
  return {
    settings: [{ key: "notifications", value: { digest_hour_local: 8, digest_timezone: "Asia/Dubai", instant_alert_min_score: 85 } }],
    team_members: [
      { id: "u1", full_name: "Sara Khan", email: "sara@example.com", role: "sdr", is_active: true, preferences: {} },
      { id: "u2", full_name: "Omar", email: "omar@example.com", role: "admin", is_active: true, preferences: { notifications: { hotAlertEmail: false } } },
      { id: "u3", full_name: "Gone", email: "gone@example.com", role: "sdr", is_active: false, preferences: {} },
    ],
    icps: [{ id: "icp-1", name: "Real Estate — UAE" }],
    leads: [
      { id: "hot-1", company_name: "Al Noor", person_name: "Layla", person_role: "Founder", lead_score: 92, score_tier: "hot", summary: "x", source_kind: "reddit", owner_id: "u1", icp_id: "icp-1", is_dnc: false, is_sample: false, status: "new", created_at: new Date(NOW - 3_600_000).toISOString() },
      { id: "hot-2", company_name: "Skyward", person_name: null, person_role: null, lead_score: 86, score_tier: "hot", summary: null, source_kind: "rss", owner_id: null, icp_id: null, is_dnc: false, is_sample: false, status: "new", created_at: new Date(NOW - 7_200_000).toISOString() },
      { id: "warm", company_name: "Warm Co", lead_score: 70, score_tier: "warm", source_kind: "rss", is_dnc: false, is_sample: false, status: "new", created_at: new Date(NOW - 3_600_000).toISOString() },
      { id: "dnc", company_name: "Opted Out", lead_score: 95, score_tier: "hot", source_kind: "rss", is_dnc: true, is_sample: false, status: "new", created_at: new Date(NOW - 3_600_000).toISOString() },
      { id: "sample", company_name: "Sample", lead_score: 99, score_tier: "hot", source_kind: "rss", is_dnc: false, is_sample: true, status: "new", created_at: new Date(NOW - 3_600_000).toISOString() },
      { id: "old", company_name: "Old", lead_score: 99, score_tier: "hot", source_kind: "rss", is_dnc: false, is_sample: false, status: "new", created_at: new Date(NOW - 5 * 86_400_000).toISOString() },
    ],
    lead_events: [] as Row[],
    outreach_messages: [{ id: "m1", sent_at: new Date(NOW - 20 * 3_600_000).toISOString() }],
    tasks: [{ id: "t1", title: "Follow-up 1", due_at: new Date(NOW - 3_600_000).toISOString(), assignee_id: "u1", lead_id: "hot-1", status: "open", lead: { company_name: "Al Noor", person_name: "Layla" } }],
  } as Record<string, Row[]>;
}

describe("notification runner", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.SLACK_WEBHOOK_URL = SLACK;
    process.env.RESEND_API_KEY = "re_123456789abc";
    process.env.APP_URL = "https://portal.example";
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it("alerts once per fresh hot lead, skipping opted-out, sample and old leads", async () => {
    const { loadNotifyContext, sendHotAlerts } = await import("./run");
    const db = fakeDb(world());
    const fetchMock = mockFetch(async () => Response.json({ id: "ok" }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = await loadNotifyContext(db as any, { now: NOW, fetch: fetchMock });
    expect(ctx.channels).toEqual(["email", "slack"]);
    const first = await sendHotAlerts(ctx);
    expect(first).toMatch(/^2 alerted/);
    expect(db.tables.lead_events.map((e) => e.lead_id).sort()).toEqual(["hot-1", "hot-2"]);
    const slackCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith("https://hooks.slack.com")) as unknown as [string, RequestInit];
    expect(String(slackCall[1].body)).toContain("2 new hot leads");
    // Only Sara gets alert emails (Omar turned them off; Gone is inactive).
    const emailCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith("https://api.resend.com")) as unknown as [string, RequestInit];
    expect(JSON.parse(String(emailCall[1].body)).to).toEqual(["sara@example.com"]);

    expect(await sendHotAlerts(ctx)).toBe("none");
  });

  it("releases the claim when every channel fails, so the next run retries", async () => {
    const { loadNotifyContext, sendHotAlerts } = await import("./run");
    const db = fakeDb(world());
    const failing = mockFetch(async () => new Response("nope", { status: 400 }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = await loadNotifyContext(db as any, { now: NOW, fetch: failing });
    await sendHotAlerts(ctx);
    expect(db.tables.lead_events).toHaveLength(0);
    const state = db.tables.settings.find((s) => s.key === "notification_state")?.value as { last_error: string };
    expect(state.last_error).toMatch(/slack/);
  });

  it("sends the morning digest once per day, only inside the window", async () => {
    const { loadNotifyContext, sendDigest, digestDue } = await import("./run");
    const db = fakeDb(world());
    const fetchMock = mockFetch(async () => Response.json({ id: "ok" }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = await loadNotifyContext(db as any, { now: NOW, fetch: fetchMock });

    expect(digestDue(ctx.settings, Date.parse("2026-12-10T03:00:00Z")).reason).toBe("not yet"); // 07:00 Dubai
    expect(digestDue(ctx.settings, Date.parse("2026-12-10T12:00:00Z")).reason).toBe("missed today's window"); // 16:00 Dubai

    expect(await sendDigest(ctx)).toMatch(/^sent/);
    expect(db.tables.settings.some((s) => s.key === "digest_sent.20261210")).toBe(true);
    // Email goes to both active members, each with their own follow-ups.
    const batch = fetchMock.mock.calls.find(([url]) => String(url) === "https://api.resend.com/emails/batch") as unknown as [string, RequestInit];
    const emails = JSON.parse(String(batch[1].body)) as { to: string[]; subject: string; html: string }[];
    expect(emails.map((e) => e.to[0]).sort()).toEqual(["omar@example.com", "sara@example.com"]);
    const sara = emails.find((e) => e.to[0] === "sara@example.com")!;
    expect(sara.subject).toContain("1 follow-up due");
    expect(sara.html).toContain("Al Noor");
    expect(sara.html).not.toContain("Opted Out");
    expect(sara.html).not.toContain("Sample");

    expect(await sendDigest(ctx)).toBe("already sent");
    expect(await sendDigest(ctx, { force: true })).toMatch(/^sent/);
  });

  it("does nothing without channels", async () => {
    delete process.env.SLACK_WEBHOOK_URL;
    delete process.env.RESEND_API_KEY;
    const { runNotifications } = await import("./run");
    const db = fakeDb(world());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await runNotifications(db as any, { now: NOW })).toEqual({ alerts: "no channels", digest: "no channels" });
  });
});
