import "server-only";

import type { CurrentMember } from "@/lib/auth";
import { mapFeedRow } from "@/lib/leads/feed-query";
import { LEAD_STATUSES, type IcpSummary, type LeadStatus } from "@/lib/leads/types";
import { DAILY_LIMIT_KEYS, dailyLimitKey, DEFAULT_DAILY_LIMITS, DEFAULT_FOLLOW_UP_DAYS, parseDailyLimits, parseFollowUpDays, PLATFORM_LABELS, type Outcome } from "@/lib/outreach/constants";
import { isLastCheck, nextFollowUpDue, statusAfterOutcome } from "@/lib/outreach/follow-up";
import { dayRange, DEFAULT_LEAD_QUERY, LEADS_PAGE_SIZE, type LeadQuery } from "@/lib/outreach/lead-query";
import {
  mapCompany,
  mapDrafts,
  mapEvent,
  mapLeadExtras,
  mapLeadListItems,
  mapMessage,
  mapPeople,
  mapTask,
  mapTemplate,
  type MemberLookup,
} from "@/lib/outreach/mappers";
import {
  RepoError,
  startOfDayIn,
  type DraftToSave,
  type LeadBrief,
  type OutreachLogFilter,
  type OutreachRepo,
  type OutreachResult,
  type OutsideOutreachRecord,
  type PipelineColumn,
  type PipelineFilter,
  type Preferences,
  type ResponseResult,
  type TaskFilter,
} from "@/lib/outreach/repo";
import type { LogOutreachData, Tone } from "@/lib/outreach/schemas";
import type { DailyUsage, LeadDetail, MemberOption, MessageReview, OutreachLogItem, OutreachSettings, TaskItem, TemplateItem } from "@/lib/outreach/types";
import type { AnalyticsLeadRow, AnalyticsRaw } from "@/lib/analytics/compute";
import { buildDemoHistory, type DemoHistory } from "./analytics-history";
import { createRng, DEMO_ICPS, generateSampleLead } from "./generator";

/**
 * Demo mode's database: the same rows the real tables hold, in memory, so every Phase 4 screen
 * works (and can be end-to-end tested) without Supabase. Shared by all requests of one server
 * process and reset when it restarts. Writes follow the same rules as the SQL functions.
 */

type Row = Record<string, unknown> & { id: string };

export type DemoRow = Row;
export type DemoDb = Db;

type Db = {
  leads: Row[];
  companies: Row[];
  contacts: Row[];
  messages: Row[];
  tasks: Row[];
  events: Row[];
  drafts: Row[];
  templates: Row[];
  dnc: { kind: string; value: string; id?: string; reason?: string | null; added_by?: string | null; created_at?: string }[];
  preferences: Map<string, Preferences>;
  seq: number;
  history?: DemoHistory;
  /** Status values background jobs would write to the settings table. */
  settings?: Record<string, unknown>;
  /** Full ICP rows for Settings (created on first use). */
  icpRows?: Row[];
};

const DAY = 86_400_000;
export const DEMO_ME_ID = "00000000-0000-4000-8000-000000000001";
const OMAR = "00000000-0000-4000-8000-00000000000a";
const SARA = "00000000-0000-4000-8000-00000000000b";

export const DEMO_TEAM: MemberOption[] = [
  { id: DEMO_ME_ID, name: "Demo Admin", role: "admin", isActive: true },
  { id: OMAR, name: "Omar Haddad", role: "manager", isActive: true },
  { id: SARA, name: "Sara Khan", role: "sdr", isActive: true },
  { id: "00000000-0000-4000-8000-00000000000c", name: "Jason Miller", role: "sdr", isActive: false },
];

const EXTRA_PEOPLE: [string, string][] = [
  ["Nadia Farouk", "Head of Marketing"],
  ["Tom Becker", "Sales Manager"],
  ["Aisha Rahman", "Operations Manager"],
  ["Luis Ortega", "Marketing Coordinator"],
];

const iso = (ms: number) => new Date(ms).toISOString();

function seed(): Db {
  const now = Date.now();
  const rng = createRng(7);
  const db: Db = {
    leads: [],
    companies: [],
    contacts: [],
    messages: [],
    tasks: [],
    events: [],
    drafts: [],
    templates: [],
    dnc: [],
    preferences: new Map(),
    seq: 1,
  };

  // Same seed and order as generateDemoBacklog(14, 7): the Live Feed's demo cards link here.
  for (let i = 0; i < 14; i++) {
    const createdAt = now - (i * 47 + rng() * 40) * 60_000;
    const bundle = generateSampleLead(rng, { now: new Date(createdAt), maxAgeHours: 10 });
    const icp = DEMO_ICPS.find((x) => x.slug === bundle.icpSlug)!;
    const companyId = `demo-co-${i}`;
    const contactId = `demo-ct-${i}`;
    db.companies.push({
      id: companyId,
      ...bundle.company,
      description: `${bundle.company.industry} company in ${bundle.company.city}. (Sample data.)`,
      address: null,
      enrichment: {
        website: { source: "sample data", url: bundle.company.website },
        email: { source: "contact page", url: `${bundle.company.website}/contact` },
        phone: { source: "contact page", url: `${bundle.company.website}/contact` },
      },
    });
    db.contacts.push({ id: contactId, company_id: companyId, ...bundle.contact, source_url: `${bundle.company.website}/about` });
    if (i % 3 === 0) {
      const [name, role] = EXTRA_PEOPLE[i % EXTRA_PEOPLE.length];
      db.contacts.push({
        id: `demo-ct-${i}-b`,
        company_id: companyId,
        full_name: name,
        role,
        is_decision_maker: true,
        email: null,
        email_status: "unknown",
        phone: null,
        whatsapp: null,
        linkedin_url: null,
        linkedin_confidence: "search",
        data_source: "company website /team page",
        source_url: `${bundle.company.website}/team`,
      });
    }
    db.leads.push({
      id: `demo-7-${i}`,
      created_at: iso(createdAt),
      ...bundle.lead,
      icp_id: icp.id,
      company_id: companyId,
      primary_contact_id: contactId,
      raw_signal_id: null,
      status: "new",
      owner_id: null,
      locked_by: null,
      locked_until: null,
      is_dnc: false,
      outcome: null,
      outcome_at: null,
      outcome_platform: null,
      outcome_note: null,
      outreach_count: 0,
      last_outreach_at: null,
      last_outreach_platform: null,
      next_follow_up_at: null,
      first_touch_at: null,
      last_activity_at: null,
    });
    db.events.push({ id: `ev-${db.seq++}`, lead_id: `demo-7-${i}`, actor_id: null, type: "created", from_value: null, to_value: "new", payload: { source_kind: bundle.lead.source_kind }, created_at: iso(createdAt) });
  }

  // A worked pipeline: some contacted (one follow-up overdue), one interested, one said no.
  const store = new DemoOutreachRepo(db);
  const me = { id: DEMO_ME_ID, role: "admin", fullName: "Demo Admin", email: "demo@madvertlabs.example", avatarUrl: null } as CurrentMember;
  const sara = { ...me, id: SARA, role: "sdr", fullName: "Sara Khan" } as CurrentMember;
  const log = (leadId: string, who: CurrentMember, platform: LogOutreachData["platform"], daysAgo: number, message: string) =>
    store.recordOutreachSync({ leadId, platform, action: platform === "phone" ? "call" : "message", message, sentAt: iso(now - daysAgo * DAY) }, who);
  log("demo-7-3", me, "linkedin", 4, "Hi — saw your post about needing more booked appointments. We run Meta ads for installers and book calls straight into your calendar. Worth a quick chat?");
  log("demo-7-5", sara, "email", 2, "Quick idea on your lead costs: exclusive Meta leads with a qualifying form usually cut no-shows in half. Happy to share what we'd test first.");
  log("demo-7-6", me, "whatsapp", 6, "Hello! We help brokerages get off-plan buyer leads from Meta ads. Can I send you a 2-minute case study?");
  log("demo-7-6", me, "whatsapp", 2, "Following up on the case study. Would Thursday work for a 10-minute call?");
  store.recordResponseSync({ leadId: "demo-7-6", outcome: "positive", platform: "whatsapp", note: "Asked for pricing and a call on Thursday", followUpDays: 2 }, me);
  log("demo-7-8", sara, "linkedin", 9, "Hi! Noticed you're hiring a media buyer. Would an agency trial before hiring be useful?");
  store.recordResponseSync({ leadId: "demo-7-8", outcome: "not_interested", platform: "linkedin", note: "Already hired in-house" }, sara);
  store.addOutsideOutreachSync(
    {
      personName: "Karim Nasser",
      personRole: "Founder",
      isDecisionMaker: true,
      companyName: "Nasser Fit-Out Studio",
      companyWebsite: undefined,
      linkedinUrl: "https://www.linkedin.com/in/karim-nasser-sample",
      email: undefined,
      phone: undefined,
      country: "AE",
      city: "Dubai",
      icpId: "demo-icp-interior",
      platform: "linkedin",
      action: "connection_request",
      message: "Hi Karim, loved the villa project you shared. We help fit-out studios win more projects with Instagram ads. Happy to connect!",
      subject: undefined,
      sentAt: iso(now - 1 * DAY),
      note: "Pitched directly on LinkedIn (sample).",
      followUpDays: null,
      templateId: undefined,
      aiScore: 78,
      companyDomain: null,
      leadScore: 52,
      scoreTier: "warm",
      scoreBreakdown: {},
      channels: ["linkedin"],
    },
    me,
  );

  const review: MessageReview = {
    score: 82,
    verdict: "Strong, specific opener. Tighten the ask.",
    checks: [
      { key: "personal", label: "Personal to them", score: 8, note: "Mentions their post" },
      { key: "value", label: "Clear value", score: 8, note: "Booked appointments, not just leads" },
      { key: "cta", label: "Easy next step", score: 7, note: "Ask for a yes/no reply" },
    ],
    strengths: ["References their exact problem", "Short enough for LinkedIn"],
    issues: ["The question could be easier to answer"],
    improved: null,
    improvedSubject: null,
    mode: "rules",
    model: null,
    checkedAt: iso(now - 2 * DAY),
  };
  db.templates.push(
    {
      id: "demo-tpl-1",
      name: "Solar: booked appointments opener",
      platform: "linkedin",
      step: 1,
      icp_id: "demo-icp-solar",
      subject: null,
      body: "Hi {first_name}, saw your post about {their_problem}. We run Meta ads for solar installers that book appointments straight into your calendar. Open to a quick look at what we'd test first?",
      review,
      review_score: 82,
      uses: 12,
      created_by: DEMO_ME_ID,
      updated_at: iso(now - 2 * DAY),
      is_archived: false,
    },
    {
      id: "demo-tpl-2",
      name: "Real estate: off-plan follow-up",
      platform: "email",
      step: 2,
      icp_id: "demo-icp-realestate",
      subject: "Re: off-plan buyer leads",
      body: "Hi {first_name}, following up on my note about off-plan buyers. We recently helped a Dubai brokerage cut cost per qualified lead by 38%. Worth a 10-minute call this week?\n\nIf this isn't relevant, just reply \"no\" and I won't follow up.",
      review: null,
      review_score: null,
      uses: 3,
      created_by: SARA,
      updated_at: iso(now - 5 * DAY),
      is_archived: false,
    },
  );
  return db;
}

declare global {
  var __madvertDemoOutreach: Db | undefined;
}

/** The demo database shared by every demo repository in this server process. */
export function demoDb(): Db {
  globalThis.__madvertDemoOutreach ??= seed();
  return globalThis.__madvertDemoOutreach;
}

const MEMBERS: MemberLookup = new Map(DEMO_TEAM.map((m) => [m.id, m]));
const ICPS: IcpSummary[] = DEMO_ICPS.map(({ id, slug, name, color }) => ({ id, slug, name, color }));
const SETTINGS: OutreachSettings = {
  followUpDays: DEFAULT_FOLLOW_UP_DAYS,
  dailyLimits: DEFAULT_DAILY_LIMITS,
  brandName: "Madvert Labs",
  timezone: "Asia/Dubai",
};

export class DemoOutreachRepo implements OutreachRepo {
  readonly mode = "demo" as const;
  constructor(private readonly db: Db = demoDb()) {}

  /** The demo defaults, with whatever was changed on the Settings page. */
  private liveSettings(): OutreachSettings {
    const saved = this.db.settings ?? {};
    const brand = saved.brand as { name?: unknown } | undefined;
    return {
      ...SETTINGS,
      followUpDays: saved.follow_up ? parseFollowUpDays(saved.follow_up) : SETTINGS.followUpDays,
      dailyLimits: saved.daily_limits ? parseDailyLimits(saved.daily_limits) : SETTINGS.dailyLimits,
      brandName: typeof brand?.name === "string" && brand.name ? brand.name : SETTINGS.brandName,
    };
  }

  private nextId(prefix: string) {
    return `demo-${prefix}-${this.db.seq++}`;
  }

  private lead(id: string): Row {
    const lead = this.db.leads.find((l) => l.id === id);
    if (!lead) throw new RepoError("Lead not found.");
    return lead;
  }

  /** The joined row shape FEED_SELECT returns. */
  private joined(lead: Row): Row {
    const icp = ICPS.find((i) => i.id === lead.icp_id) ?? null;
    const company = this.db.companies.find((c) => c.id === lead.company_id) ?? null;
    const contact = this.db.contacts.find((c) => c.id === lead.primary_contact_id) ?? null;
    return { ...lead, icp, company, contact };
  }

  private event(leadId: string, actorId: string | null, type: string, from: string | null, to: string | null, payload: Record<string, unknown> = {}) {
    this.db.events.push({ id: `ev-${this.db.seq++}`, lead_id: leadId, actor_id: actorId, type, from_value: from, to_value: to, payload, created_at: iso(Date.now()) });
  }

  private setStatus(lead: Row, status: LeadStatus, actorId: string) {
    if (lead.status === status) return;
    this.event(lead.id, actorId, "status_changed", lead.status as string, status);
    if (!lead.owner_id && status !== "new") {
      lead.owner_id = actorId;
      this.event(lead.id, actorId, "assigned", null, actorId);
    }
    if (!lead.first_touch_at && ["contacted", "connected", "replied", "meeting_booked", "proposal", "won"].includes(status)) {
      lead.first_touch_at = iso(Date.now());
    }
    lead.status = status;
    lead.last_activity_at = iso(Date.now());
  }

  private openFollowUps(leadId: string) {
    return this.db.tasks.filter((t) => t.lead_id === leadId && t.kind === "follow_up" && t.status === "open");
  }

  private closeFollowUps(leadId: string, status: "done" | "skipped", onlyNoReply = false) {
    for (const t of this.openFollowUps(leadId)) {
      if (onlyNoReply && t.reason !== "no_reply") continue;
      t.status = status;
      t.completed_at = iso(Date.now());
    }
  }

  private taskWithLead(task: Row): Row {
    const lead = this.db.leads.find((l) => l.id === task.lead_id);
    return {
      ...task,
      lead: lead
        ? {
            company_name: lead.company_name,
            person_name: lead.person_name,
            status: lead.status,
            last_outreach_platform: lead.last_outreach_platform,
            outreach_count: lead.outreach_count,
          }
        : null,
    };
  }

  // ------------------------------------------------------------------ lookups
  async team() {
    return DEMO_TEAM;
  }
  async icps() {
    return ICPS;
  }
  async settings() {
    return this.liveSettings();
  }
  async usageToday(memberId: string, timezone: string): Promise<DailyUsage> {
    const usage = Object.fromEntries(DAILY_LIMIT_KEYS.map((k) => [k, 0])) as DailyUsage;
    const since = startOfDayIn(timezone).toISOString();
    for (const m of this.db.messages) {
      if (m.sent_by !== memberId || (m.sent_at as string) < since) continue;
      const key = dailyLimitKey(m.platform as never, m.action as never);
      if (key) usage[key] += 1;
    }
    return usage;
  }
  async dueTaskCount(memberId: string) {
    const now = iso(Date.now());
    return this.db.tasks.filter((t) => t.assignee_id === memberId && t.status === "open" && (t.due_at as string) <= now).length;
  }

  // ------------------------------------------------------------------ reads
  async leadDetail(id: string, me: CurrentMember): Promise<LeadDetail | null> {
    const lead = this.db.leads.find((l) => l.id === id);
    if (!lead) return null;
    const row = this.joined(lead);
    const extras = mapLeadExtras(row, MEMBERS);
    const company = this.db.companies.find((c) => c.id === lead.company_id);
    return {
      mode: "demo",
      lead: { ...mapFeedRow(row), ...extras },
      signal: lead.evidence_quote
        ? {
            title: null,
            body: `${lead.evidence_quote as string}\n\n(Sample signal: in live mode this shows the full original post.)`,
            author: null,
            url: lead.source_url as string | null,
            postedAt: lead.signal_posted_at as string | null,
          }
        : null,
      company: company ? mapCompany(company) : null,
      people: mapPeople(
        this.db.contacts.filter((c) => c.company_id === lead.company_id),
        lead.primary_contact_id as string | null,
        lead.company_name as string | null,
      ),
      messages: this.db.messages
        .filter((m) => m.lead_id === id)
        .sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))
        .map((m) => mapMessage(m, MEMBERS)),
      tasks: this.db.tasks
        .filter((t) => t.lead_id === id)
        .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))
        .map((t) => mapTask(this.taskWithLead(t), MEMBERS)),
      activity: this.db.events
        .filter((e) => e.lead_id === id)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map((e) => mapEvent(e, MEMBERS)),
      drafts: mapDrafts(this.db.drafts.filter((d) => d.lead_id === id)),
      team: DEMO_TEAM.filter((m) => m.isActive),
      templates: await this.templates(me),
      icps: ICPS,
      me: { id: me.id, role: me.role, name: me.fullName },
      canWork: true,
      settings: this.liveSettings(),
      usageToday: await this.usageToday(me.id, SETTINGS.timezone),
      aiAvailable: false,
    };
  }

  async leadBrief(id: string): Promise<LeadBrief | null> {
    const lead = this.db.leads.find((l) => l.id === id);
    if (!lead) return null;
    const icp = DEMO_ICPS.find((i) => i.id === lead.icp_id);
    const company = this.db.companies.find((c) => c.id === lead.company_id);
    return {
      id,
      companyName: lead.company_name as string | null,
      personName: lead.person_name as string | null,
      personRole: lead.person_role as string | null,
      country: lead.country as string | null,
      city: lead.city as string | null,
      icpId: (lead.icp_id as string) ?? null,
      icpName: icp?.name ?? null,
      icpDescription: null,
      intentType: lead.intent_type as string,
      summary: lead.summary as string | null,
      evidenceQuote: lead.evidence_quote as string | null,
      sourceKind: lead.source_kind as string,
      signalPostedAt: lead.signal_posted_at as string | null,
      companyDescription: (company?.description as string) ?? null,
      website: (company?.website as string) ?? null,
    };
  }

  private filterLeads(filter: PipelineFilter, me: CurrentMember): Row[] {
    const term = filter.q.trim().toLowerCase();
    return this.db.leads.filter((l) => {
      if (l.is_dnc) return false;
      if (filter.icpId && l.icp_id !== filter.icpId) return false;
      if (filter.owner === "me" && l.owner_id !== me.id) return false;
      if (filter.owner === "unassigned" && l.owner_id) return false;
      if (!["all", "me", "unassigned"].includes(filter.owner) && l.owner_id !== filter.owner) return false;
      if (term && ![l.company_name, l.person_name, l.summary].some((v) => String(v ?? "").toLowerCase().includes(term))) return false;
      return true;
    });
  }

  async readSetting(key: string): Promise<unknown> {
    return this.db.settings?.[key] ?? null;
  }

  async writeSetting(key: string, value: unknown, me: CurrentMember): Promise<void> {
    if (me.role !== "admin") throw new RepoError("Only admins can change workspace settings.");
    this.db.settings = { ...this.db.settings, [key]: structuredClone(value) };
  }

  async listLeads(query: LeadQuery, me: CurrentMember) {
    const rows = this.matchLeads(query, me);
    const start = (query.page - 1) * LEADS_PAGE_SIZE;
    return { rows: mapLeadListItems(rows.slice(start, start + LEADS_PAGE_SIZE).map((l) => this.joined(l)), MEMBERS), total: rows.length };
  }

  async exportLeads(query: LeadQuery, me: CurrentMember, opts: { ids: string[] | null; limit: number }) {
    let rows = this.matchLeads(opts.ids ? { ...DEFAULT_LEAD_QUERY, sort: query.sort } : query, me);
    if (opts.ids) {
      const wanted = new Set(opts.ids);
      rows = rows.filter((l) => wanted.has(l.id as string));
    }
    return { rows: mapLeadListItems(rows.slice(0, opts.limit).map((l) => this.joined(l)), MEMBERS), total: rows.length };
  }

  private matchLeads(query: LeadQuery, me: CurrentMember): Row[] {
    const range = dayRange(query.from, query.to);
    const now = iso(Date.now());
    let rows = this.filterLeads({ icpId: query.icp, owner: query.owner, q: query.q }, me).filter((l) => {
      if (query.tier && l.score_tier !== query.tier) return false;
      if (query.status.length && !query.status.includes(l.status as LeadStatus)) return false;
      if (query.source && l.source_kind !== query.source) return false;
      if (query.origin === "intent" && l.source_kind === "outreach") return false;
      if (query.origin === "outreach" && l.source_kind !== "outreach") return false;
      if (query.has.some((c) => !(l.channels as string[]).includes(c))) return false;
      if (query.outcome === "none" && l.outcome) return false;
      if (query.outcome && query.outcome !== "none" && l.outcome !== query.outcome) return false;
      if (query.followUp === "due" && !(l.next_follow_up_at && (l.next_follow_up_at as string) <= now)) return false;
      if (query.country && l.country !== query.country) return false;
      if (range.gte && (l.created_at as string) < range.gte) return false;
      if (range.lt && (l.created_at as string) >= range.lt) return false;
      return true;
    });
    const by = (key: string, dir: 1 | -1) => (a: Row, b: Row) => {
      const av = a[key] ?? null;
      const bv = b[key] ?? null;
      if (av === bv) return String(b.created_at).localeCompare(String(a.created_at));
      if (av === null) return 1;
      if (bv === null) return -1;
      return (av < bv ? -1 : 1) * dir;
    };
    rows = [...rows].sort(
      query.sort === "score"
        ? by("lead_score", -1)
        : query.sort === "activity"
          ? by("last_activity_at", -1)
          : query.sort === "follow_up"
            ? by("next_follow_up_at", 1)
            : by("created_at", -1),
    );
    return rows;
  }

  async pipeline(filter: PipelineFilter, me: CurrentMember): Promise<PipelineColumn[]> {
    const rows = this.filterLeads(filter, me);
    return LEAD_STATUSES.map((status) => {
      const inColumn = rows
        .filter((l) => l.status === status)
        .sort((a, b) =>
          status === "new"
            ? Number(b.lead_score) - Number(a.lead_score)
            : String(b.last_activity_at ?? "").localeCompare(String(a.last_activity_at ?? "")),
        );
      return { status, rows: mapLeadListItems(inColumn.slice(0, 40).map((l) => this.joined(l)), MEMBERS), total: inColumn.length };
    });
  }

  async tasks(filter: TaskFilter, me: CurrentMember): Promise<TaskItem[]> {
    const weekAgo = iso(Date.now() - 7 * DAY);
    return this.db.tasks
      .filter((t) => (filter.scope === "all" || t.assignee_id === me.id) && (t.status === "open" || (filter.includeDone && String(t.completed_at ?? "") >= weekAgo)))
      .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))
      .map((t) => mapTask(this.taskWithLead(t), MEMBERS));
  }

  async outreachLog(filter: OutreachLogFilter): Promise<OutreachLogItem[]> {
    return this.db.messages
      .filter((m) => {
        const lead = this.db.leads.find((l) => l.id === m.lead_id);
        if (!lead || lead.is_dnc) return false;
        if (filter.platform && m.platform !== filter.platform) return false;
        if (filter.sentBy && m.sent_by !== filter.sentBy) return false;
        if (filter.outcome === "waiting" && lead.outcome) return false;
        if (filter.outcome && filter.outcome !== "waiting" && lead.outcome !== filter.outcome) return false;
        return true;
      })
      .sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))
      .slice(0, filter.limit)
      .map((m) => {
        const lead = this.db.leads.find((l) => l.id === m.lead_id)!;
        return {
          ...mapMessage(m, MEMBERS),
          leadTitle: (lead.company_name ?? lead.person_name ?? "Unknown company") as string,
          leadStatus: lead.status as LeadStatus,
          leadOutcome: (lead.outcome as Outcome | null) ?? null,
          nextFollowUpAt: (lead.next_follow_up_at as string | null) ?? null,
        };
      });
  }

  async templates(me: CurrentMember): Promise<TemplateItem[]> {
    return this.db.templates
      .filter((t) => !t.is_archived)
      .sort((a, b) => Number(b.review_score ?? -1) - Number(a.review_score ?? -1))
      .map((t) => mapTemplate(t, MEMBERS, ICPS, { id: me.id, isManager: me.role !== "sdr" }));
  }

  async preferences(me: CurrentMember): Promise<Preferences> {
    return this.db.preferences.get(me.id) ?? { savedViews: [] };
  }

  // ------------------------------------------------------------------ writes
  recordOutreachSync(
    input: Pick<LogOutreachData, "leadId" | "platform"> & Partial<Omit<LogOutreachData, "leadId" | "platform">>,
    me: CurrentMember,
    outside = input.outside ?? false,
  ): OutreachResult {
    const lead = this.lead(input.leadId);
    if (lead.outcome === "do_not_continue") throw new RepoError("They asked not to be contacted again");
    const now = Date.now();
    const sentAt = input.sentAt ? new Date(input.sentAt).getTime() : now;
    const step = this.db.messages.filter((m) => m.lead_id === lead.id).length + 1;
    const contact = input.contactId ? this.db.contacts.find((c) => c.id === input.contactId) : null;
    const recipient = input.recipientName ?? (contact?.full_name as string | undefined) ?? null;
    const id = this.nextId("msg");
    this.db.messages.push({
      id,
      lead_id: lead.id,
      contact_id: input.contactId ?? null,
      sent_by: me.id,
      platform: input.platform,
      action: input.action ?? "message",
      step,
      recipient_name: recipient,
      recipient_role: input.recipientRole ?? (contact?.role as string | undefined) ?? null,
      subject: input.subject ?? null,
      message: input.message ?? null,
      sent_at: iso(sentAt),
      logged_outside: outside,
      template_id: input.templateId ?? null,
      ai_score: input.aiScore ?? null,
    });
    const template = input.templateId ? this.db.templates.find((t) => t.id === input.templateId) : null;
    if (template) template.uses = Number(template.uses) + 1;

    const firstTouch = Math.min(lead.first_touch_at ? new Date(lead.first_touch_at as string).getTime() : sentAt, sentAt);
    if (lead.status === "new" || lead.status === "researching") this.setStatus(lead, "contacted", me.id);
    lead.owner_id ??= me.id;
    lead.first_touch_at = iso(firstTouch);
    if (lead.outcome === "no_response") lead.outcome = null;

    let due: number | null = null;
    if (input.followUpDays !== null && input.followUpDays !== undefined) {
      due = input.followUpDays > 0 ? sentAt + input.followUpDays * DAY : null;
    } else if (!lead.outcome && (lead.status === "contacted" || lead.status === "connected")) {
      due = nextFollowUpDue(new Date(firstTouch), new Date(sentAt), step, this.liveSettings().followUpDays)?.getTime() ?? null;
    }
    if (due !== null && due < now) due = now;
    this.closeFollowUps(lead.id, "done");
    const name = recipient ?? (lead.person_name as string | null) ?? (lead.company_name as string | null) ?? "this lead";
    if (due !== null) {
      this.db.tasks.push({
        id: this.nextId("task"),
        lead_id: lead.id,
        assignee_id: lead.owner_id,
        created_by: me.id,
        kind: "follow_up",
        reason: "no_reply",
        title: input.followUpDays == null && isLastCheck(step, this.liveSettings().followUpDays)
          ? `Last check: no reply from ${name}?`
          : `Follow up with ${name} on ${PLATFORM_LABELS[input.platform].replace(" call", "")}`,
        notes: `No reply yet to message ${step}. If they answered, record the response instead.`,
        due_at: iso(due),
        status: "open",
        completed_at: null,
      });
    }
    lead.outreach_count = Number(lead.outreach_count) + 1;
    lead.last_outreach_at = iso(Math.max(lead.last_outreach_at ? new Date(lead.last_outreach_at as string).getTime() : 0, sentAt));
    lead.last_outreach_platform = input.platform;
    lead.last_activity_at = iso(now);
    lead.next_follow_up_at = due === null ? null : iso(due);
    this.event(lead.id, me.id, "outreach_sent", null, input.platform, { step, outside, recipient: name, next_follow_up_at: lead.next_follow_up_at });
    return { leadId: lead.id, step, nextFollowUpAt: lead.next_follow_up_at as string | null };
  }

  async recordOutreach(input: LogOutreachData, me: CurrentMember) {
    return this.recordOutreachSync(input, me);
  }

  recordResponseSync(input: Parameters<OutreachRepo["recordResponse"]>[0], me: CurrentMember): ResponseResult {
    const lead = this.lead(input.leadId);
    const previous = (lead.outcome as string | null) ?? null;
    this.setStatus(lead, statusAfterOutcome(lead.status as LeadStatus, input.outcome), me.id);
    this.closeFollowUps(lead.id, "skipped");
    let due: string | null = null;
    if ((input.followUpDays ?? 0) > 0 && !["not_interested", "do_not_continue", "no_response"].includes(input.outcome)) {
      due = iso(Date.now() + input.followUpDays! * DAY);
      const name = (lead.person_name ?? lead.company_name ?? "this lead") as string;
      this.db.tasks.push({
        id: this.nextId("task"),
        lead_id: lead.id,
        assignee_id: lead.owner_id ?? me.id,
        created_by: me.id,
        kind: "follow_up",
        reason: "next_step",
        title:
          input.outcome === "later"
            ? `Check back with ${name}`
            : input.outcome === "meeting"
              ? `Prepare for the meeting with ${name}`
              : input.outcome === "wrong_contact"
                ? `Find the right person at ${lead.company_name ?? name}`
                : `Next step with ${name}`,
        notes: input.note ?? null,
        due_at: due,
        status: "open",
        completed_at: null,
      });
    }
    lead.outcome = input.outcome;
    lead.outcome_at = iso(Date.now());
    lead.outcome_platform = input.platform ?? lead.last_outreach_platform ?? null;
    lead.outcome_note = input.note ?? null;
    lead.owner_id ??= me.id;
    lead.next_follow_up_at = due;
    this.event(lead.id, me.id, "response_logged", previous, input.outcome, { platform: lead.outcome_platform, note: input.note ?? null, opt_out: input.optOut ?? false });
    if (input.optOut) {
      const company = this.db.companies.find((c) => c.id === lead.company_id);
      if (company?.domain) this.db.dnc.push({ kind: "domain", value: company.domain as string });
      for (const l of this.db.leads) if (l.id === lead.id || (lead.company_id && l.company_id === lead.company_id)) l.is_dnc = true;
    }
    return { status: lead.status as LeadStatus, nextFollowUpAt: due };
  }

  async recordResponse(input: Parameters<OutreachRepo["recordResponse"]>[0], me: CurrentMember) {
    return this.recordResponseSync(input, me);
  }

  async moveLead(leadId: string, status: LeadStatus, me: CurrentMember) {
    const lead = this.lead(leadId);
    if (["replied", "meeting_booked", "proposal", "won", "lost", "not_a_fit"].includes(status)) {
      this.closeFollowUps(leadId, "skipped", !["won", "lost", "not_a_fit"].includes(status));
      const next = this.openFollowUps(leadId).map((t) => t.due_at as string).sort()[0] ?? null;
      lead.next_follow_up_at = ["won", "lost", "not_a_fit"].includes(status) ? null : next;
    }
    this.setStatus(lead, status, me.id);
  }

  addOutsideOutreachSync(input: OutsideOutreachRecord, me: CurrentMember): OutreachResult {
    const domain = input.companyDomain;
    if (domain && this.db.dnc.some((d) => d.kind === "domain" && (domain === d.value || domain.endsWith(`.${d.value}`)))) {
      throw new RepoError("This company or person is on the Do-Not-Contact list");
    }
    const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    let company = (domain && this.db.companies.find((c) => c.domain === domain)) || this.db.companies.find((c) => norm(c.name) === norm(input.companyName));
    if (!company) {
      company = {
        id: this.nextId("co"),
        name: input.companyName,
        domain,
        website: input.companyWebsite ?? null,
        country: input.country ?? null,
        city: input.city ?? null,
        description: null,
        industry: null,
        address: null,
        email: null,
        phone: null,
        whatsapp: null,
        linkedin_url: null,
        x_url: null,
        instagram_url: null,
        facebook_url: null,
        enriched_at: null,
        enrichment: {},
      };
      this.db.companies.push(company);
    }
    let contact = this.db.contacts.find(
      (c) => c.company_id === company!.id && ((input.linkedinUrl && c.linkedin_url === input.linkedinUrl) || norm(c.full_name) === norm(input.personName)),
    );
    if (!contact) {
      contact = {
        id: this.nextId("ct"),
        company_id: company.id,
        full_name: input.personName,
        role: input.personRole ?? null,
        is_decision_maker: input.isDecisionMaker ?? false,
        email: input.email ?? null,
        email_status: input.email ? "provided" : "unknown",
        phone: input.phone ?? null,
        whatsapp: null,
        linkedin_url: input.linkedinUrl ?? null,
        linkedin_confidence: input.linkedinUrl?.includes("/in/") ? "exact" : null,
        data_source: "Added by your team (outreach outside the portal)",
        source_url: null,
      };
      this.db.contacts.push(contact);
    }
    let lead = this.db.leads.filter((l) => l.company_id === company!.id && !l.is_dnc).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    let createdLead = false;
    if (!lead) {
      const now = iso(Date.now());
      lead = {
        id: this.nextId("lead"),
        created_at: now,
        company_id: company.id,
        primary_contact_id: contact.id,
        icp_id: input.icpId ?? null,
        company_name: input.companyName,
        person_name: input.personName,
        person_role: input.personRole ?? null,
        country: input.country ?? null,
        city: input.city ?? null,
        intent_type: "other",
        intent_score: 50,
        urgency: "medium",
        lead_score: input.leadScore,
        score_tier: input.scoreTier,
        score_breakdown: input.scoreBreakdown,
        summary: input.note ?? "Prospect our team reached out to directly.",
        evidence_quote: null,
        ai_reasoning: null,
        source_kind: "outreach",
        source_url: input.linkedinUrl ?? null,
        signal_posted_at: null,
        channels: input.channels,
        tags: [],
        is_sample: true,
        raw_signal_id: null,
        status: "new",
        owner_id: me.id,
        locked_by: null,
        locked_until: null,
        is_dnc: false,
        outcome: null,
        outcome_at: null,
        outcome_platform: null,
        outcome_note: null,
        outreach_count: 0,
        last_outreach_at: null,
        last_outreach_platform: null,
        next_follow_up_at: null,
        first_touch_at: null,
        last_activity_at: now,
      };
      this.db.leads.unshift(lead);
      this.event(lead.id, me.id, "created", null, "new", { source_kind: "outreach" });
      createdLead = true;
    } else {
      lead.primary_contact_id ??= contact.id;
      lead.person_name ??= input.personName;
    }
    const result = this.recordOutreachSync(
      {
        leadId: lead.id,
        platform: input.platform,
        action: input.action,
        message: input.message,
        subject: input.subject,
        contactId: contact.id,
        recipientName: input.personName,
        recipientRole: input.personRole,
        sentAt: input.sentAt,
        followUpDays: input.followUpDays ?? null,
        templateId: input.templateId,
        aiScore: input.aiScore ?? null,
      },
      me,
      true,
    );
    return { ...result, createdLead };
  }

  async addOutsideOutreach(input: OutsideOutreachRecord, me: CurrentMember) {
    return this.addOutsideOutreachSync(input, me);
  }

  async addNote(leadId: string, text: string, me: CurrentMember) {
    this.lead(leadId);
    this.event(leadId, me.id, "note", null, null, { text });
  }

  async assign(leadIds: string[], ownerId: string | null, me: CurrentMember) {
    let n = 0;
    for (const id of leadIds) {
      const lead = this.lead(id);
      if (lead.owner_id === ownerId) continue;
      this.event(id, me.id, ownerId ? "assigned" : "unassigned", lead.owner_id as string | null, ownerId);
      lead.owner_id = ownerId;
      n += 1;
    }
    return n;
  }

  async bulkStatus(leadIds: string[], status: LeadStatus, me: CurrentMember) {
    for (const id of leadIds) await this.moveLead(id, status, me);
    return leadIds.length;
  }

  async lock(leadId: string, minutes: number, me: CurrentMember) {
    const lead = this.lead(leadId);
    const until = minutes > 0 ? iso(Date.now() + minutes * 60_000) : null;
    this.event(leadId, me.id, until ? "locked" : "unlocked", lead.locked_by as string | null, until ? me.id : null);
    lead.locked_by = until ? me.id : null;
    lead.locked_until = until;
    return until;
  }

  async addPerson(input: Parameters<OutreachRepo["addPerson"]>[0]) {
    const lead = this.lead(input.leadId);
    const id = this.nextId("ct");
    this.db.contacts.push({
      id,
      company_id: lead.company_id,
      full_name: input.name,
      role: input.role ?? null,
      is_decision_maker: input.isDecisionMaker ?? false,
      email: input.email ?? null,
      email_status: input.email ? "provided" : "unknown",
      phone: input.phone ?? null,
      whatsapp: null,
      linkedin_url: input.linkedinUrl ?? null,
      linkedin_confidence: input.linkedinUrl ? "exact" : null,
      data_source: "Added by your team",
      source_url: null,
    });
    if (input.makePrimary || !lead.primary_contact_id) {
      lead.primary_contact_id = id;
      lead.person_name = input.name;
      lead.person_role = input.role ?? null;
    }
    return id;
  }

  async createTask(input: Parameters<OutreachRepo["createTask"]>[0], me: CurrentMember) {
    const id = this.nextId("task");
    this.db.tasks.push({
      id,
      lead_id: input.leadId ?? null,
      assignee_id: me.role === "sdr" ? me.id : (input.assigneeId ?? me.id),
      created_by: me.id,
      kind: input.kind ?? "other",
      reason: null,
      title: input.title,
      notes: input.notes ?? null,
      due_at: input.dueAt,
      status: "open",
      completed_at: null,
    });
    return id;
  }

  async updateTask(input: Parameters<OutreachRepo["updateTask"]>[0]) {
    const task = this.db.tasks.find((t) => t.id === input.id);
    if (!task) throw new RepoError("Task not found.");
    if (input.status) {
      task.status = input.status;
      task.completed_at = input.status === "open" ? null : iso(Date.now());
    }
    if (input.snoozeDays) {
      task.due_at = iso(Math.max(Date.now(), new Date(task.due_at as string).getTime()) + input.snoozeDays * DAY);
      task.status = "open";
      task.completed_at = null;
    }
    if (task.lead_id && task.kind === "follow_up") {
      const lead = this.db.leads.find((l) => l.id === task.lead_id);
      if (lead) lead.next_follow_up_at = this.openFollowUps(lead.id).map((t) => t.due_at as string).sort()[0] ?? null;
    }
  }

  async saveTemplate(input: Parameters<OutreachRepo["saveTemplate"]>[0], me: CurrentMember) {
    const row = { name: input.name, platform: input.platform, step: input.step, icp_id: input.icpId, subject: input.subject ?? null, body: input.body, updated_at: iso(Date.now()) };
    if (input.id) {
      const t = this.db.templates.find((x) => x.id === input.id);
      if (!t) throw new RepoError("Template not found.");
      Object.assign(t, row, { review: null, review_score: null });
      return input.id;
    }
    const id = this.nextId("tpl");
    this.db.templates.unshift({ id, ...row, review: null, review_score: null, uses: 0, created_by: me.id, is_archived: false });
    return id;
  }

  async deleteTemplate(id: string) {
    const t = this.db.templates.find((x) => x.id === id);
    if (t) t.is_archived = true;
  }

  async saveTemplateReview(id: string, review: MessageReview) {
    const t = this.db.templates.find((x) => x.id === id);
    if (t) Object.assign(t, { review, review_score: review.score });
  }

  async saveDrafts(leadId: string, drafts: DraftToSave[], tone: Tone, model: string | null, me: CurrentMember) {
    const now = iso(Date.now());
    for (const d of drafts) {
      this.db.drafts.push({ id: this.nextId("draft"), lead_id: leadId, channel: d.channel, tone, subject: d.subject, body: d.body, is_edited: false, model, created_by: me.id, updated_at: now });
    }
  }

  async updateDraft(id: string, subject: string | null, body: string) {
    const d = this.db.drafts.find((x) => x.id === id);
    if (!d) throw new RepoError("Draft not found.");
    Object.assign(d, { subject, body, is_edited: true, updated_at: iso(Date.now()) });
  }

  async savePreferences(prefs: Preferences, me: CurrentMember) {
    this.db.preferences.set(me.id, { ...(this.db.preferences.get(me.id) ?? {}), ...prefs });
  }

  async analyticsRaw(fromIso: string, toIso: string): Promise<AnalyticsRaw> {
    const from = Date.parse(fromIso);
    const to = Date.parse(toIso);
    const within = (iso: unknown) => {
      const t = Date.parse(String(iso));
      return t >= from && t < to;
    };
    this.db.history ??= buildDemoHistory(Date.now(), DEMO_TEAM.filter((m) => m.isActive).map((m) => m.id));
    const leadOf = (lead: Row): AnalyticsLeadRow => ({
      id: lead.id,
      createdAt: String(lead.created_at),
      sourceKind: String(lead.source_kind),
      icpId: (lead.icp_id as string | null) ?? null,
      leadScore: Number(lead.lead_score) || 0,
      scoreTier: lead.score_tier as AnalyticsLeadRow["scoreTier"],
      status: lead.status as LeadStatus,
      ownerId: (lead.owner_id as string | null) ?? null,
      firstTouchAt: (lead.first_touch_at as string | null) ?? null,
      outcome: (lead.outcome as AnalyticsLeadRow["outcome"]) ?? null,
      outcomePlatform: (lead.outcome_platform as AnalyticsLeadRow["outcomePlatform"]) ?? null,
      lastOutreachPlatform: (lead.last_outreach_platform as AnalyticsLeadRow["lastOutreachPlatform"]) ?? null,
      isSample: true,
    });
    const live = this.db.leads.filter((l) => !l.is_dnc);
    const liveById = new Map(live.map((l) => [l.id, leadOf(l)]));
    const history = this.db.history;
    return {
      leads: [...history.leads.filter((l) => within(l.createdAt)), ...live.filter((l) => within(l.created_at)).map(leadOf)],
      messages: [
        ...history.messages.filter((m) => within(m.sentAt)),
        ...this.db.messages.flatMap((m) => {
          const lead = liveById.get(String(m.lead_id));
          if (!lead || !within(m.sent_at)) return [];
          return [
            {
              leadId: lead.id,
              sentBy: (m.sent_by as string | null) ?? null,
              platform: m.platform as AnalyticsLeadRow["outcomePlatform"] & string,
              sentAt: String(m.sent_at),
              lead: {
                status: lead.status,
                outcome: lead.outcome,
                outcomePlatform: lead.outcomePlatform,
                lastOutreachPlatform: lead.lastOutreachPlatform,
                icpId: lead.icpId,
                isSample: true,
              },
            },
          ];
        }),
      ],
      statusEvents: [
        ...history.statusEvents,
        ...this.db.events.filter((e) => e.type === "status_changed" && within(e.created_at)).map((e) => ({ leadId: String(e.lead_id), toValue: String(e.to_value ?? "") })),
      ],
      truncated: false,
    };
  }
}
