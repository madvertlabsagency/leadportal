import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AnalyticsLeadRow, AnalyticsMessageRow, AnalyticsRaw, AnalyticsStatusEvent } from "@/lib/analytics/compute";
import type { CurrentMember } from "@/lib/auth";
import { FEED_SELECT, mapFeedRow } from "@/lib/leads/feed-query";
import { icpSummarySchema, LEAD_STATUSES, type IcpSummary, type LeadStatus } from "@/lib/leads/types";
import { log } from "@/lib/log";
import { roleSchema } from "@/lib/team/schemas";
import {
  DAILY_LIMIT_KEYS,
  dailyLimitKey,
  outreachActionSchema,
  parseDailyLimits,
  parseFollowUpDays,
  platformSchema,
} from "./constants";
import { dayRange, LEADS_PAGE_SIZE, type LeadQuery } from "./lead-query";
import {
  COMPANY_COLUMNS,
  CONTACT_COLUMNS,
  LEAD_EXTRA_COLUMNS,
  LEAD_LIST_EXTRA_COLUMNS,
  MESSAGE_COLUMNS,
  TASK_COLUMNS,
  TASK_LEAD_EMBED,
  TEMPLATE_COLUMNS,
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
} from "./mappers";
import {
  friendlyDbError,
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
} from "./repo";
import type { LogOutreachData, Tone } from "./schemas";
import type { DailyUsage, LeadDetail, LeadListItem, MemberOption, MessageReview, OutreachLogItem, OutreachSettings, TaskItem, TemplateItem } from "./types";

const memberRow = z.object({
  id: z.string(),
  email: z.string(),
  full_name: z.string().nullable(),
  role: roleSchema.catch("sdr"),
  is_active: z.boolean(),
});

const LIST_SELECT = `${FEED_SELECT}, ${LEAD_LIST_EXTRA_COLUMNS}`;
const PIPELINE_COLUMN_LIMIT = 40;

/** Strips characters that have meaning inside a PostgREST or()/ilike filter. */
function searchTerm(q: string): string {
  return q.replace(/[%,()*:"'\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export class SupabaseOutreachRepo implements OutreachRepo {
  readonly mode = "live" as const;
  private teamPromise?: Promise<MemberOption[]>;
  private icpsPromise?: Promise<IcpSummary[]>;
  private settingsPromise?: Promise<OutreachSettings>;

  constructor(private readonly db: SupabaseClient) {}

  // ------------------------------------------------------------------ lookups
  team(): Promise<MemberOption[]> {
    this.teamPromise ??= (async () => {
      const { data, error } = await this.db.from("team_members").select("id, email, full_name, role, is_active").order("full_name");
      if (error) throw new Error(`Couldn't load the team: ${error.message}`);
      return z
        .array(memberRow)
        .parse(data ?? [])
        .map((m) => ({ id: m.id, name: m.full_name ?? m.email.split("@")[0], role: m.role, isActive: m.is_active }));
    })();
    return this.teamPromise;
  }

  private async members(): Promise<MemberLookup> {
    return new Map((await this.team()).map((m) => [m.id, m]));
  }

  icps(): Promise<IcpSummary[]> {
    this.icpsPromise ??= (async () => {
      const { data, error } = await this.db.from("icps").select("id, slug, name, color").order("sort_order");
      if (error) throw new Error(`Couldn't load ICPs: ${error.message}`);
      return icpSummarySchema.array().catch([]).parse(data ?? []);
    })();
    return this.icpsPromise;
  }

  settings(): Promise<OutreachSettings> {
    this.settingsPromise ??= (async () => {
      const { data } = await this.db
        .from("settings")
        .select("key, value")
        .in("key", ["follow_up", "daily_limits", "brand", "notifications"]);
      const byKey = new Map((data ?? []).map((r) => [r.key as string, r.value as Record<string, unknown> | null]));
      const tz = byKey.get("notifications")?.digest_timezone;
      const brandName = byKey.get("brand")?.name;
      return {
        followUpDays: parseFollowUpDays(byKey.get("follow_up")),
        dailyLimits: parseDailyLimits(byKey.get("daily_limits")),
        brandName: typeof brandName === "string" && brandName ? brandName : "Madvert Labs",
        timezone: typeof tz === "string" && tz ? tz : "Asia/Dubai",
      };
    })();
    return this.settingsPromise;
  }

  async usageToday(memberId: string, timezone: string): Promise<DailyUsage> {
    const usage = Object.fromEntries(DAILY_LIMIT_KEYS.map((k) => [k, 0])) as DailyUsage;
    const { data, error } = await this.db
      .from("outreach_messages")
      .select("platform, action")
      .eq("sent_by", memberId)
      .gte("sent_at", startOfDayIn(timezone).toISOString())
      .limit(2000);
    if (error) return usage; // counters are a convenience: never block the page on them
    for (const row of data ?? []) {
      const platform = platformSchema.safeParse(row.platform);
      const action = outreachActionSchema.safeParse(row.action);
      if (!platform.success || !action.success) continue;
      const key = dailyLimitKey(platform.data, action.data);
      if (key) usage[key] += 1;
    }
    return usage;
  }

  async dueTaskCount(memberId: string): Promise<number> {
    const { count, error } = await this.db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("assignee_id", memberId)
      .eq("status", "open")
      .lte("due_at", new Date().toISOString());
    return error ? 0 : (count ?? 0);
  }

  // ------------------------------------------------------------------ reads
  async leadDetail(id: string, me: CurrentMember): Promise<LeadDetail | null> {
    const { data: row, error } = await this.db.from("leads").select(`${FEED_SELECT}, ${LEAD_EXTRA_COLUMNS}`).eq("id", id).maybeSingle();
    if (error) {
      if (/invalid input syntax for type uuid/i.test(error.message)) return null;
      throw new Error(friendlyDbError(error, `Couldn't load this lead: ${error.message}`));
    }
    if (!row) return null;

    const members = await this.members();
    const feed = mapFeedRow(row);
    const extras = mapLeadExtras(row, members);
    const settings = await this.settings();

    const [company, contacts, signal, messages, tasks, events, drafts, templates, icps, usageToday] = await Promise.all([
      extras.companyId
        ? this.db.from("companies").select(COMPANY_COLUMNS).eq("id", extras.companyId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      extras.companyId
        ? this.db.from("contacts").select(CONTACT_COLUMNS).eq("company_id", extras.companyId).limit(50)
        : extras.primaryContactId
          ? this.db.from("contacts").select(CONTACT_COLUMNS).eq("id", extras.primaryContactId)
          : Promise.resolve({ data: [], error: null }),
      extras.rawSignalId
        ? this.db.from("raw_signals").select("title, body, author, url, posted_at").eq("id", extras.rawSignalId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      this.db.from("outreach_messages").select(MESSAGE_COLUMNS).eq("lead_id", id).order("sent_at", { ascending: false }).limit(100),
      this.db.from("tasks").select(`${TASK_COLUMNS}, ${TASK_LEAD_EMBED}`).eq("lead_id", id).order("due_at").limit(50),
      this.db.from("lead_events").select("id, type, actor_id, from_value, to_value, payload, created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(100),
      this.db.from("outreach_drafts").select("id, channel, tone, subject, body, is_edited, model, updated_at").eq("lead_id", id).order("updated_at", { ascending: false }).limit(60),
      this.templates(me),
      this.icps(),
      this.usageToday(me.id, settings.timezone),
    ]);
    // Missing Phase 4 tables show as an error on the outreach parts only, not a broken page.
    for (const res of [messages, tasks, events]) {
      if (res.error) log.warn("lead_detail.partial_load", { lead: id, message: res.error.message });
    }

    const signalRow = signal.data as { title: string | null; body: string | null; author: string | null; url: string | null; posted_at: string | null } | null;
    const isManager = me.role !== "sdr";
    return {
      mode: "live",
      lead: { ...feed, ...extras },
      signal: signalRow
        ? { title: signalRow.title, body: signalRow.body, author: signalRow.author, url: signalRow.url, postedAt: signalRow.posted_at }
        : null,
      company: company.data ? mapCompany(company.data) : null,
      people: mapPeople(contacts.data ?? [], extras.primaryContactId, feed.companyName),
      messages: (messages.data ?? []).map((m) => mapMessage(m, members)),
      tasks: (tasks.data ?? []).map((t) => mapTask(t, members)),
      activity: (events.data ?? []).map((e) => mapEvent(e, members)),
      drafts: mapDrafts(drafts.data ?? []),
      team: (await this.team()).filter((m) => m.isActive),
      templates,
      icps,
      me: { id: me.id, role: me.role, name: me.fullName },
      canWork: isManager || !extras.ownerId || extras.ownerId === me.id,
      settings,
      usageToday,
      aiAvailable: false, // filled in by the loader (needs the server-side key + budget)
    };
  }

  async leadBrief(id: string): Promise<LeadBrief | null> {
    const { data, error } = await this.db
      .from("leads")
      .select(
        "id, company_name, person_name, person_role, country, city, icp_id, intent_type, summary, evidence_quote, source_kind, signal_posted_at, icp:icps ( name, description ), company:companies ( description, website )",
      )
      .eq("id", id)
      .maybeSingle();
    if (error || !data) return null;
    const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
    const icp = one(data.icp as unknown as { name: string; description: string | null } | null);
    const company = one(data.company as unknown as { description: string | null; website: string | null } | null);
    return {
      id: data.id,
      companyName: data.company_name,
      personName: data.person_name,
      personRole: data.person_role,
      country: data.country,
      city: data.city,
      icpId: data.icp_id,
      icpName: icp?.name ?? null,
      icpDescription: icp?.description ?? null,
      intentType: data.intent_type,
      summary: data.summary,
      evidenceQuote: data.evidence_quote,
      sourceKind: data.source_kind,
      signalPostedAt: data.signal_posted_at,
      companyDescription: company?.description ?? null,
      website: company?.website ?? null,
    };
  }

  async readSetting(key: string): Promise<unknown> {
    const { data, error } = await this.db.from("settings").select("value").eq("key", key).maybeSingle();
    if (error) {
      log.warn("settings.read_failed", { key, error: error.message });
      return null;
    }
    return data?.value ?? null;
  }

  async writeSetting(key: string, value: unknown, me: CurrentMember): Promise<void> {
    const { data, error } = await this.db.from("settings").upsert({ key, value, updated_by: me.id }, { onConflict: "key" }).select("key");
    if (error) throw new RepoError(/row-level security|permission/i.test(error.message) ? "Only admins can change workspace settings." : friendlyDbError(error, "Couldn't save the setting."));
    if (!data?.length) throw new RepoError("Only admins can change workspace settings.");
    this.settingsPromise = undefined;
  }

  async listLeads(query: LeadQuery, me: CurrentMember): Promise<{ rows: LeadListItem[]; total: number }> {
    const from = (query.page - 1) * LEADS_PAGE_SIZE;
    const { data, error, count } = await this.leadListQuery(query, me, null).range(from, from + LEADS_PAGE_SIZE - 1);
    if (error) throw new Error(friendlyDbError(error, `Couldn't load leads: ${error.message}`));
    return { rows: mapLeadListItems(data ?? [], await this.members()), total: count ?? 0 };
  }

  async exportLeads(query: LeadQuery, me: CurrentMember, opts: { ids: string[] | null; limit: number }): Promise<{ rows: LeadListItem[]; total: number }> {
    const PAGE = 1000;
    const rows: unknown[] = [];
    let total = 0;
    for (let from = 0; from < opts.limit; from += PAGE) {
      const to = Math.min(from + PAGE, opts.limit) - 1;
      const { data, error, count } = await this.leadListQuery(query, me, opts.ids).range(from, to);
      if (error) throw new Error(friendlyDbError(error, `Couldn't export leads: ${error.message}`));
      total = count ?? total;
      rows.push(...(data ?? []));
      if (!data || data.length < to - from + 1) break;
    }
    return { rows: mapLeadListItems(rows, await this.members()), total: Math.max(total, rows.length) };
  }

  /** The Leads table's query: filters and sort, no paging. With ids, only those leads (filters ignored). */
  private leadListQuery(query: LeadQuery, me: CurrentMember, ids: string[] | null) {
    let q = this.db.from("leads").select(LIST_SELECT, { count: "exact" }).eq("is_dnc", false);
    if (ids) {
      q = q.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      query = { ...query, icp: null, owner: "all", q: "", tier: null, status: [], source: null, origin: "all", has: [], outcome: null, followUp: null, country: null, from: null, to: null };
    }
    q = this.applyCommonFilters(q, { icpId: query.icp, owner: query.owner, q: query.q }, me);
    if (query.tier) q = q.eq("score_tier", query.tier);
    if (query.status.length) q = q.in("status", query.status);
    if (query.source) q = q.eq("source_kind", query.source);
    if (query.origin === "intent") q = q.neq("source_kind", "outreach");
    if (query.origin === "outreach") q = q.eq("source_kind", "outreach");
    if (query.has.length) q = q.contains("channels", query.has);
    if (query.outcome === "none") q = q.is("outcome", null);
    else if (query.outcome) q = q.eq("outcome", query.outcome);
    if (query.followUp === "due") q = q.lte("next_follow_up_at", new Date().toISOString());
    if (query.country) q = q.eq("country", query.country);
    const range = dayRange(query.from, query.to);
    if (range.gte) q = q.gte("created_at", range.gte);
    if (range.lt) q = q.lt("created_at", range.lt);

    switch (query.sort) {
      case "score":
        q = q.order("lead_score", { ascending: false }).order("created_at", { ascending: false });
        break;
      case "activity":
        q = q.order("last_activity_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
        break;
      case "follow_up":
        q = q.order("next_follow_up_at", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
        break;
      default:
        q = q.order("created_at", { ascending: false });
    }
    // A stable tie-breaker so pages never repeat or skip a lead.
    return q.order("id", { ascending: true });
  }

  // Shared by the table and the board. The query builder's generics are too deep to name here.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private applyCommonFilters(q: any, filter: PipelineFilter, me: CurrentMember) {
    if (filter.icpId) q = q.eq("icp_id", filter.icpId);
    if (filter.owner === "me") q = q.eq("owner_id", me.id);
    else if (filter.owner === "unassigned") q = q.is("owner_id", null);
    else if (filter.owner !== "all") q = q.eq("owner_id", filter.owner);
    const term = searchTerm(filter.q);
    if (term) q = q.or(`company_name.ilike.*${term}*,person_name.ilike.*${term}*,summary.ilike.*${term}*`);
    return q;
  }

  async pipeline(filter: PipelineFilter, me: CurrentMember): Promise<PipelineColumn[]> {
    const members = await this.members();
    const results = await Promise.all(
      LEAD_STATUSES.map(async (status) => {
        let q = this.db.from("leads").select(LIST_SELECT, { count: "exact" }).eq("is_dnc", false).eq("status", status);
        q = this.applyCommonFilters(q, filter, me);
        const order = status === "new" ? "lead_score" : "last_activity_at";
        const { data, error, count } = await q
          .order(order, { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false })
          .limit(PIPELINE_COLUMN_LIMIT);
        if (error) throw new Error(friendlyDbError(error, `Couldn't load the pipeline: ${error.message}`));
        return { status, rows: mapLeadListItems(data ?? [], members), total: count ?? 0 };
      }),
    );
    return results;
  }

  async tasks(filter: TaskFilter, me: CurrentMember): Promise<TaskItem[]> {
    let q = this.db.from("tasks").select(`${TASK_COLUMNS}, ${TASK_LEAD_EMBED}`);
    if (filter.scope === "mine") q = q.eq("assignee_id", me.id);
    if (filter.includeDone) {
      q = q.or(`status.eq.open,completed_at.gte.${new Date(Date.now() - 7 * 86_400_000).toISOString()}`);
    } else {
      q = q.eq("status", "open");
    }
    const { data, error } = await q.order("due_at").limit(300);
    if (error) throw new Error(friendlyDbError(error, `Couldn't load tasks: ${error.message}`));
    const members = await this.members();
    return (data ?? []).map((t) => mapTask(t, members));
  }

  async outreachLog(filter: OutreachLogFilter, _me: CurrentMember): Promise<OutreachLogItem[]> {
    let q = this.db
      .from("outreach_messages")
      .select(`${MESSAGE_COLUMNS}, lead:leads!inner ( company_name, person_name, status, outcome, next_follow_up_at, is_dnc )`)
      .order("sent_at", { ascending: false })
      .limit(Math.min(500, filter.limit));
    if (filter.platform) q = q.eq("platform", filter.platform);
    if (filter.sentBy) q = q.eq("sent_by", filter.sentBy);
    if (filter.outcome === "waiting") q = q.is("lead.outcome", null);
    else if (filter.outcome) q = q.eq("lead.outcome", filter.outcome);
    const { data, error } = await q;
    if (error) throw new Error(friendlyDbError(error, `Couldn't load the outreach log: ${error.message}`));
    const members = await this.members();
    const items: OutreachLogItem[] = [];
    for (const row of data ?? []) {
      const lead = (Array.isArray(row.lead) ? row.lead[0] : row.lead) as {
        company_name: string | null;
        person_name: string | null;
        status: LeadStatus;
        outcome: string | null;
        next_follow_up_at: string | null;
      } | null;
      if (!lead) continue;
      const message = mapMessage(row, members);
      items.push({
        ...message,
        leadTitle: lead.company_name ?? lead.person_name ?? "Unknown company",
        leadStatus: lead.status,
        leadOutcome: (lead.outcome as OutreachLogItem["leadOutcome"]) ?? null,
        nextFollowUpAt: lead.next_follow_up_at,
      });
    }
    return items;
  }

  async templates(me: CurrentMember): Promise<TemplateItem[]> {
    const { data, error } = await this.db
      .from("outreach_templates")
      .select(TEMPLATE_COLUMNS)
      .eq("is_archived", false)
      .order("review_score", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) {
      log.warn("templates.load_failed", { message: error.message });
      return [];
    }
    const [members, icps] = await Promise.all([this.members(), this.icps()]);
    return (data ?? []).map((t) => mapTemplate(t, members, icps, { id: me.id, isManager: me.role !== "sdr" }));
  }

  async preferences(me: CurrentMember): Promise<Preferences> {
    const { data } = await this.db.from("team_members").select("preferences").eq("id", me.id).maybeSingle();
    const prefs = (data?.preferences ?? {}) as Preferences;
    return { savedViews: Array.isArray(prefs.savedViews) ? prefs.savedViews.slice(0, 20) : [] };
  }

  // ------------------------------------------------------------------ writes
  private async rpc<T>(fn: string, args: Record<string, unknown>, fallback: string): Promise<T> {
    const { data, error } = await this.db.rpc(fn, args);
    if (error) {
      log.warn(`outreach.${fn}_failed`, { code: error.code, message: error.message });
      throw new RepoError(friendlyDbError(error, fallback));
    }
    return data as T;
  }

  async recordOutreach(input: LogOutreachData, _me: CurrentMember): Promise<OutreachResult> {
    const data = await this.rpc<{ step: number; next_follow_up_at: string | null }>(
      "record_outreach",
      {
        p_lead_id: input.leadId,
        p_platform: input.platform,
        p_action: input.action,
        p_message: input.message ?? null,
        p_subject: input.subject ?? null,
        p_contact_id: input.contactId ?? null,
        p_recipient_name: input.recipientName ?? null,
        p_recipient_role: input.recipientRole ?? null,
        p_sent_at: input.sentAt ?? null,
        p_outside: input.outside ?? false,
        p_follow_up_days: input.followUpDays ?? null,
        p_template_id: input.templateId ?? null,
        p_ai_score: input.aiScore ?? null,
      },
      "Couldn't log this message. Please try again.",
    );
    return { leadId: input.leadId, step: data.step, nextFollowUpAt: data.next_follow_up_at };
  }

  async recordResponse(
    input: Parameters<OutreachRepo["recordResponse"]>[0],
    _me: CurrentMember,
  ): Promise<ResponseResult> {
    const data = await this.rpc<{ status: LeadStatus; next_follow_up_at: string | null }>(
      "record_response",
      {
        p_lead_id: input.leadId,
        p_outcome: input.outcome,
        p_platform: input.platform ?? null,
        p_note: input.note ?? null,
        p_follow_up_days: input.followUpDays ?? null,
        p_opt_out: input.optOut ?? false,
      },
      "Couldn't save the response. Please try again.",
    );
    return { status: data.status, nextFollowUpAt: data.next_follow_up_at };
  }

  async moveLead(leadId: string, status: LeadStatus, _me: CurrentMember): Promise<void> {
    await this.rpc("move_lead", { p_lead_id: leadId, p_status: status }, "Couldn't move this lead.");
  }

  async addOutsideOutreach(input: OutsideOutreachRecord, _me: CurrentMember): Promise<OutreachResult> {
    const data = await this.rpc<{ lead_id: string; step: number; next_follow_up_at: string | null; created_lead: boolean }>(
      "add_outside_outreach",
      {
        p: {
          person_name: input.personName,
          person_role: input.personRole ?? null,
          is_decision_maker: input.isDecisionMaker ?? false,
          company_name: input.companyName,
          company_website: input.companyWebsite ?? null,
          company_domain: input.companyDomain,
          linkedin_url: input.linkedinUrl ?? null,
          email: input.email ?? null,
          phone: input.phone ?? null,
          country: input.country ?? null,
          city: input.city ?? null,
          icp_id: input.icpId ?? null,
          platform: input.platform,
          action: input.action,
          message: input.message ?? null,
          subject: input.subject ?? null,
          sent_at: input.sentAt ?? null,
          note: input.note ?? null,
          follow_up_days: input.followUpDays ?? null,
          template_id: input.templateId ?? null,
          ai_score: input.aiScore ?? null,
          lead_score: input.leadScore,
          score_tier: input.scoreTier,
          score_breakdown: input.scoreBreakdown,
          channels: input.channels,
        },
      },
      "Couldn't save this outreach. Please try again.",
    );
    return { leadId: data.lead_id, step: data.step, nextFollowUpAt: data.next_follow_up_at, createdLead: data.created_lead };
  }

  async addNote(leadId: string, text: string, me: CurrentMember): Promise<void> {
    const { error } = await this.db.from("lead_events").insert({ lead_id: leadId, actor_id: me.id, type: "note", payload: { text } });
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't save the note."));
  }

  async assign(leadIds: string[], ownerId: string | null, me: CurrentMember): Promise<number> {
    if (me.role === "sdr" && ownerId !== null && ownerId !== me.id) {
      throw new RepoError("Only managers can give a lead to someone else. You can claim it for yourself.");
    }
    const { data, error } = await this.db.from("leads").update({ owner_id: ownerId }).in("id", leadIds).select("id");
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't change the owner."));
    return data?.length ?? 0;
  }

  async bulkStatus(leadIds: string[], status: LeadStatus, me: CurrentMember): Promise<number> {
    let moved = 0;
    for (const id of leadIds) {
      try {
        await this.moveLead(id, status, me);
        moved += 1;
      } catch (error) {
        log.warn("leads.bulk_status_skipped", { lead: id, message: (error as Error).message });
      }
    }
    return moved;
  }

  async lock(leadId: string, minutes: number, me: CurrentMember): Promise<string | null> {
    const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
    const { data, error } = await this.db
      .from("leads")
      .update({ locked_by: until ? me.id : null, locked_until: until })
      .eq("id", leadId)
      .select("id");
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't change the lock."));
    if (!data?.length) throw new RepoError("You can only lock leads that are yours or unassigned.");
    return until;
  }

  async addPerson(input: Parameters<OutreachRepo["addPerson"]>[0], _me: CurrentMember): Promise<string> {
    const { data: lead, error: leadError } = await this.db
      .from("leads")
      .select("id, company_id, primary_contact_id")
      .eq("id", input.leadId)
      .maybeSingle();
    if (leadError || !lead) throw new RepoError("Lead not found.");
    const { data, error } = await this.db
      .from("contacts")
      .insert({
        company_id: lead.company_id,
        full_name: input.name,
        role: input.role ?? null,
        is_decision_maker: input.isDecisionMaker ?? false,
        email: input.email ?? null,
        email_status: input.email ? "provided" : "unknown",
        phone: input.phone ?? null,
        linkedin_url: input.linkedinUrl ?? null,
        linkedin_confidence: input.linkedinUrl ? "exact" : null,
        data_source: "Added by your team",
      })
      .select("id")
      .single();
    if (error || !data) throw new RepoError(friendlyDbError(error, "Couldn't add this person."));
    if (input.makePrimary || !lead.primary_contact_id) {
      const { error: updateError } = await this.db
        .from("leads")
        .update({ primary_contact_id: data.id, person_name: input.name, person_role: input.role ?? null })
        .eq("id", input.leadId);
      if (updateError) log.warn("leads.primary_contact_update_failed", { lead: input.leadId, message: updateError.message });
    }
    return data.id as string;
  }

  async createTask(input: Parameters<OutreachRepo["createTask"]>[0], me: CurrentMember): Promise<string> {
    const assignee = me.role === "sdr" ? me.id : (input.assigneeId ?? me.id);
    const { data, error } = await this.db
      .from("tasks")
      .insert({
        lead_id: input.leadId ?? null,
        title: input.title,
        kind: input.kind ?? "other",
        due_at: input.dueAt,
        notes: input.notes ?? null,
        assignee_id: assignee,
        created_by: me.id,
      })
      .select("id")
      .single();
    if (error || !data) throw new RepoError(friendlyDbError(error, "Couldn't create the task."));
    if (input.leadId) await this.syncFollowUpDate(input.leadId);
    return data.id as string;
  }

  async updateTask(input: Parameters<OutreachRepo["updateTask"]>[0], _me: CurrentMember): Promise<void> {
    const { data: current, error: readError } = await this.db.from("tasks").select("id, lead_id, due_at, kind").eq("id", input.id).maybeSingle();
    if (readError || !current) throw new RepoError("Task not found.");
    const patch: Record<string, unknown> = {};
    if (input.status) {
      patch.status = input.status;
      patch.completed_at = input.status === "open" ? null : new Date().toISOString();
    }
    if (input.snoozeDays) {
      const base = Math.max(Date.now(), new Date(current.due_at as string).getTime());
      patch.due_at = new Date(base + input.snoozeDays * 86_400_000).toISOString();
      patch.status = "open";
      patch.completed_at = null;
    }
    const { data, error } = await this.db.from("tasks").update(patch).eq("id", input.id).select("id");
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't update the task."));
    if (!data?.length) throw new RepoError("Only the person it's assigned to (or a manager) can change this task.");
    if (current.lead_id && current.kind === "follow_up") await this.syncFollowUpDate(current.lead_id as string);
  }

  /** Keeps leads.next_follow_up_at = the earliest open follow-up task (best effort; RLS may refuse). */
  private async syncFollowUpDate(leadId: string) {
    const { data } = await this.db
      .from("tasks")
      .select("due_at")
      .eq("lead_id", leadId)
      .eq("kind", "follow_up")
      .eq("status", "open")
      .order("due_at")
      .limit(1);
    const next = (data?.[0]?.due_at as string | undefined) ?? null;
    const { error } = await this.db.from("leads").update({ next_follow_up_at: next }).eq("id", leadId);
    if (error) log.warn("leads.follow_up_sync_failed", { lead: leadId, message: error.message });
  }

  async saveTemplate(input: Parameters<OutreachRepo["saveTemplate"]>[0], me: CurrentMember): Promise<string> {
    const row = {
      name: input.name,
      platform: input.platform,
      step: input.step,
      icp_id: input.icpId,
      subject: input.subject ?? null,
      body: input.body,
    };
    if (input.id) {
      // Editing the text clears the old score: it no longer describes this message.
      const { data, error } = await this.db
        .from("outreach_templates")
        .update({ ...row, review: null, review_score: null, reviewed_at: null })
        .eq("id", input.id)
        .select("id");
      if (error) throw new RepoError(friendlyDbError(error, "Couldn't save the template."));
      if (!data?.length) throw new RepoError("Only the author (or a manager) can edit this template.");
      return input.id;
    }
    const { data, error } = await this.db.from("outreach_templates").insert({ ...row, created_by: me.id }).select("id").single();
    if (error || !data) throw new RepoError(friendlyDbError(error, "Couldn't save the template."));
    return data.id as string;
  }

  async deleteTemplate(id: string, _me: CurrentMember): Promise<void> {
    const { data, error } = await this.db.from("outreach_templates").update({ is_archived: true }).eq("id", id).select("id");
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't delete the template."));
    if (!data?.length) throw new RepoError("Only the author (or a manager) can delete this template.");
  }

  async saveTemplateReview(id: string, review: MessageReview, _me: CurrentMember): Promise<void> {
    const { error } = await this.db
      .from("outreach_templates")
      .update({ review, review_score: review.score, reviewed_at: review.checkedAt })
      .eq("id", id);
    if (error) log.warn("templates.review_save_failed", { template: id, message: error.message });
  }

  async saveDrafts(leadId: string, drafts: DraftToSave[], tone: Tone, model: string | null, me: CurrentMember): Promise<void> {
    if (!drafts.length) return;
    const { error } = await this.db.from("outreach_drafts").insert(
      drafts.map((d) => ({
        lead_id: leadId,
        channel: d.channel,
        tone,
        subject: d.subject,
        body: d.body,
        model,
        created_by: me.id,
      })),
    );
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't save the drafts."));
  }

  async updateDraft(id: string, subject: string | null, body: string, _me: CurrentMember): Promise<void> {
    const { data, error } = await this.db
      .from("outreach_drafts")
      .update({ subject, body, is_edited: true })
      .eq("id", id)
      .select("id");
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't save the draft."));
    if (!data?.length) throw new RepoError("Only the person who generated this draft (or a manager) can edit it.");
  }

  async savePreferences(prefs: Preferences, me: CurrentMember): Promise<void> {
    const { data } = await this.db.from("team_members").select("preferences").eq("id", me.id).maybeSingle();
    const current = (data?.preferences ?? {}) as Record<string, unknown>;
    const { error } = await this.db.from("team_members").update({ preferences: { ...current, ...prefs } }).eq("id", me.id);
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't save your view."));
  }

  async analyticsRaw(fromIso: string, toIso: string): Promise<AnalyticsRaw> {
    const PAGE = 1000;
    const CAP = 25_000;
    let truncated = false;
    // PostgREST returns at most 1,000 rows per request, so read in pages (newest first) up to a cap.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const readAll = async (build: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>) => {
      const rows: Record<string, unknown>[] = [];
      for (let start = 0; start < CAP; start += PAGE) {
        const { data, error } = await build(start, start + PAGE - 1);
        if (error) throw new Error(friendlyDbError(error, `Couldn't load analytics: ${error.message}`));
        rows.push(...(data ?? []));
        if (!data || data.length < PAGE) return rows;
      }
      truncated = true;
      return rows;
    };
    const [leadRows, messageRows, eventRows] = await Promise.all([
      readAll((a, b) =>
        this.db
          .from("leads")
          .select("id, created_at, source_kind, icp_id, lead_score, score_tier, status, owner_id, first_touch_at, outcome, outcome_platform, last_outreach_platform, is_sample")
          .eq("is_dnc", false)
          .gte("created_at", fromIso)
          .lt("created_at", toIso)
          .order("created_at", { ascending: false })
          .range(a, b),
      ),
      readAll((a, b) =>
        this.db
          .from("outreach_messages")
          .select("lead_id, sent_by, platform, sent_at, lead:leads!inner(status, outcome, outcome_platform, last_outreach_platform, icp_id, is_sample, is_dnc)")
          .gte("sent_at", fromIso)
          .lt("sent_at", toIso)
          .eq("lead.is_dnc", false)
          .order("sent_at", { ascending: false })
          .range(a, b),
      ),
      readAll((a, b) =>
        this.db
          .from("lead_events")
          .select("lead_id, to_value")
          .eq("type", "status_changed")
          .gte("created_at", fromIso)
          .lt("created_at", toIso)
          .order("created_at", { ascending: false })
          .range(a, b),
      ),
    ]);
    const leads: AnalyticsLeadRow[] = leadRows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      sourceKind: String(r.source_kind),
      icpId: (r.icp_id as string | null) ?? null,
      leadScore: Number(r.lead_score) || 0,
      scoreTier: r.score_tier as AnalyticsLeadRow["scoreTier"],
      status: r.status as LeadStatus,
      ownerId: (r.owner_id as string | null) ?? null,
      firstTouchAt: (r.first_touch_at as string | null) ?? null,
      outcome: (r.outcome as AnalyticsLeadRow["outcome"]) ?? null,
      outcomePlatform: (r.outcome_platform as AnalyticsLeadRow["outcomePlatform"]) ?? null,
      lastOutreachPlatform: (r.last_outreach_platform as AnalyticsLeadRow["lastOutreachPlatform"]) ?? null,
      isSample: r.is_sample === true,
    }));
    const messages: AnalyticsMessageRow[] = messageRows.flatMap((r) => {
      const lead = (Array.isArray(r.lead) ? r.lead[0] : r.lead) as Record<string, unknown> | null;
      if (!lead) return [];
      return [
        {
          leadId: String(r.lead_id),
          sentBy: (r.sent_by as string | null) ?? null,
          platform: r.platform as AnalyticsMessageRow["platform"],
          sentAt: String(r.sent_at),
          lead: {
            status: lead.status as LeadStatus,
            outcome: (lead.outcome as AnalyticsLeadRow["outcome"]) ?? null,
            outcomePlatform: (lead.outcome_platform as AnalyticsLeadRow["outcomePlatform"]) ?? null,
            lastOutreachPlatform: (lead.last_outreach_platform as AnalyticsLeadRow["lastOutreachPlatform"]) ?? null,
            icpId: (lead.icp_id as string | null) ?? null,
            isSample: lead.is_sample === true,
          },
        },
      ];
    });
    const statusEvents: AnalyticsStatusEvent[] = eventRows.map((r) => ({ leadId: String(r.lead_id), toValue: String(r.to_value ?? "") }));
    return { leads, messages, statusEvents, truncated };
  }
}
