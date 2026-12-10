import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentMember } from "@/lib/auth";
import { log } from "@/lib/log";
import { friendlyDbError, RepoError } from "@/lib/outreach/repo";
import { matchesDnc, normalizeDncPhone, type DncEntry, type DncKind } from "./dnc";
import { icpColumns, mapIcpRow, uniqueSlug, type IcpData, type IcpRecord } from "./icps";
import type { DataLookup, EraseResult, HiddenLead, WorkspaceRepo } from "./repo";
import type { AiSpendRow } from "./rules";
import { provenanceList } from "./sources";

const ICP_COLUMNS = "id, slug, name, geography, countries, cities, industry_keywords, intent_keywords, negative_keywords, description, color, is_active, sort_order";
const DAY = 86_400_000;

/** `ilike` treats _ and % as wildcards: escape them for an exact, case-insensitive match. */
const exact = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

type Matches = { companyIds: Set<string>; contactIds: Set<string> };

/**
 * Settings + Compliance data on Supabase. Reads run as the signed-in user (RLS applies).
 * `admin` (service role) is used only for follow-on writes the user's own role allows in
 * spirit but RLS can't express (hiding every lead an entry matches, opt-outs from the link).
 */
export class SupabaseWorkspaceRepo implements WorkspaceRepo {
  readonly mode = "live" as const;
  constructor(
    private readonly db: SupabaseClient,
    private readonly admin: SupabaseClient | null = null,
  ) {}

  private get writer() {
    return this.admin ?? this.db;
  }

  async listIcps(): Promise<IcpRecord[]> {
    const { data, error } = await this.db.from("icps").select(ICP_COLUMNS).order("sort_order").order("name");
    if (error) throw new Error(friendlyDbError(error, `Couldn't load ICPs: ${error.message}`));
    const since = new Date(Date.now() - 30 * DAY).toISOString();
    const counts = await Promise.all(
      (data ?? []).map(async (row) => {
        const { count } = await this.db.from("leads").select("id", { count: "exact", head: true }).eq("icp_id", row.id).gte("created_at", since);
        return count ?? null;
      }),
    );
    return (data ?? []).map((row, i) => mapIcpRow(row, counts[i])).filter((r): r is IcpRecord => r !== null);
  }

  async saveIcp(data: IcpData, me: CurrentMember): Promise<IcpRecord> {
    if (me.role === "sdr") throw new RepoError("Only managers and admins can edit ICPs.");
    const columns = icpColumns(data);
    let result;
    if (data.id) {
      result = await this.db.from("icps").update({ ...columns, updated_at: new Date().toISOString() }).eq("id", data.id).select(ICP_COLUMNS).maybeSingle();
    } else {
      const { data: existing } = await this.db.from("icps").select("slug, sort_order");
      const rows = existing ?? [];
      const slug = uniqueSlug(data.name, rows.map((r) => r.slug as string));
      const sortOrder = rows.reduce((n, r) => Math.max(n, Number(r.sort_order) || 0), 0) + 1;
      result = await this.db.from("icps").insert({ ...columns, slug, sort_order: sortOrder, created_by: me.id }).select(ICP_COLUMNS).maybeSingle();
    }
    if (result.error) {
      throw new RepoError(/row-level security|permission/i.test(result.error.message) ? "Only managers and admins can edit ICPs." : friendlyDbError(result.error, "Couldn't save the ICP."));
    }
    const record = mapIcpRow(result.data);
    if (!record) throw new RepoError("That ICP no longer exists. Refresh the page.");
    return record;
  }

  async aiSpendRows(): Promise<AiSpendRow[]> {
    const now = new Date();
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
    const { data, error } = await this.db.from("ai_usage_monthly").select("model, purpose, calls, cost_usd").eq("month", month);
    if (error) {
      log.warn("settings.ai_spend_failed", { error: error.message });
      return [];
    }
    return (data ?? []).map((r) => ({ model: String(r.model), purpose: String(r.purpose), calls: Number(r.calls) || 0, costUsd: Number(r.cost_usd) || 0 }));
  }

  // ------------------------------------------------------------------ Do-Not-Contact

  async listDnc(): Promise<DncEntry[]> {
    const [{ data, error }, members] = await Promise.all([
      this.db.from("dnc_list").select("id, kind, value, reason, added_by, created_at").order("created_at", { ascending: false }).limit(2000),
      this.db.from("team_members").select("id, full_name, email"),
    ]);
    if (error) throw new Error(friendlyDbError(error, `Couldn't load the Do-Not-Contact list: ${error.message}`));
    const names = new Map((members.data ?? []).map((m) => [m.id as string, (m.full_name as string) || (m.email as string)]));
    return (data ?? []).map((r) => ({
      id: String(r.id),
      kind: r.kind as DncKind,
      value: String(r.value),
      reason: (r.reason as string | null) ?? null,
      addedBy: r.added_by ? (names.get(r.added_by as string) ?? "A teammate") : null,
      createdAt: (r.created_at as string | null) ?? null,
    }));
  }

  /** Companies and contacts an entry points at. */
  private async findMatches(entries: { kind: DncKind; value: string }[], db: SupabaseClient = this.db): Promise<Matches> {
    const companyIds = new Set<string>();
    const contactIds = new Set<string>();
    const domains = entries.filter((e) => e.kind === "domain").map((e) => e.value);
    const emails = entries.filter((e) => e.kind === "email").map((e) => e.value);
    const phones = entries.filter((e) => e.kind === "phone").map((e) => e.value);

    for (const domain of domains) {
      const [companies, contacts] = await Promise.all([
        db.from("companies").select("id").or(`domain.eq."${domain}",domain.ilike."%.${domain}"`).limit(500),
        db.from("contacts").select("id, company_id").ilike("email", `%@${exact(domain)}`).limit(500),
      ]);
      for (const c of companies.data ?? []) companyIds.add(c.id as string);
      for (const c of contacts.data ?? []) {
        contactIds.add(c.id as string);
        if (c.company_id) companyIds.add(c.company_id as string);
      }
    }
    for (const email of emails) {
      const [companies, contacts] = await Promise.all([
        db.from("companies").select("id").ilike("email", exact(email)).limit(100),
        db.from("contacts").select("id, company_id").ilike("email", exact(email)).limit(100),
      ]);
      for (const c of companies.data ?? []) companyIds.add(c.id as string);
      for (const c of contacts.data ?? []) {
        contactIds.add(c.id as string);
        if (c.company_id) companyIds.add(c.company_id as string);
      }
    }
    if (phones.length) {
      // Phones are stored as published ("+971 4 123 4567"), so compare digits in code.
      const wanted = new Set(phones);
      const digits = (v: unknown) => (typeof v === "string" ? normalizeDncPhone(v) : null);
      const hit = (...values: unknown[]) => values.some((v) => {
        const d = digits(v);
        return d !== null && wanted.has(d);
      });
      const [companies, contacts] = await Promise.all([
        db.from("companies").select("id, phone, whatsapp").or("phone.not.is.null,whatsapp.not.is.null").limit(10_000),
        db.from("contacts").select("id, company_id, phone, whatsapp").or("phone.not.is.null,whatsapp.not.is.null").limit(10_000),
      ]);
      for (const c of companies.data ?? []) if (hit(c.phone, c.whatsapp)) companyIds.add(c.id as string);
      for (const c of contacts.data ?? []) {
        if (!hit(c.phone, c.whatsapp)) continue;
        contactIds.add(c.id as string);
        if (c.company_id) companyIds.add(c.company_id as string);
      }
    }
    return { companyIds, contactIds };
  }

  /** Lead ids belonging to the matched companies or contacts. */
  private async leadIdsFor(m: Matches, db: SupabaseClient, onlyVisible: boolean): Promise<string[]> {
    const ids = new Set<string>();
    const companyIds = [...m.companyIds];
    const contactIds = [...m.contactIds];
    for (let i = 0; i < companyIds.length; i += 100) {
      let q = db.from("leads").select("id").in("company_id", companyIds.slice(i, i + 100));
      if (onlyVisible) q = q.eq("is_dnc", false);
      const { data } = await q.limit(2000);
      for (const r of data ?? []) ids.add(r.id as string);
    }
    for (let i = 0; i < contactIds.length; i += 100) {
      let q = db.from("leads").select("id").in("primary_contact_id", contactIds.slice(i, i + 100));
      if (onlyVisible) q = q.eq("is_dnc", false);
      const { data } = await q.limit(2000);
      for (const r of data ?? []) ids.add(r.id as string);
    }
    return [...ids];
  }

  private async hide(leadIds: string[], actorId: string | null, why: string): Promise<number> {
    if (!leadIds.length) return 0;
    let hidden = 0;
    for (let i = 0; i < leadIds.length; i += 100) {
      const batch = leadIds.slice(i, i + 100);
      const { data, error } = await this.writer.from("leads").update({ is_dnc: true }).in("id", batch).eq("is_dnc", false).select("id");
      if (error) {
        log.warn("compliance.hide_failed", { error: error.message });
        continue;
      }
      hidden += data?.length ?? 0;
      if (data?.length) {
        await this.writer.from("lead_events").insert(data.map((r) => ({ lead_id: r.id, actor_id: actorId, type: "dnc_hidden", payload: { reason: why } })));
      }
    }
    return hidden;
  }

  async addDnc(entries: { kind: DncKind; value: string }[], reason: string | null, me: CurrentMember): Promise<{ added: number; hidden: number }> {
    if (!entries.length) return { added: 0, hidden: 0 };
    const { data, error } = await this.db
      .from("dnc_list")
      .upsert(entries.map((e) => ({ ...e, reason, added_by: me.id })), { onConflict: "kind,value", ignoreDuplicates: true })
      .select("id");
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't add to the Do-Not-Contact list."));
    const matches = await this.findMatches(entries, this.writer);
    const hidden = await this.hide(await this.leadIdsFor(matches, this.writer, true), me.id, reason ?? "Added to the Do-Not-Contact list");
    log.info("compliance.dnc_added", { by: me.id, added: data?.length ?? 0, hidden });
    return { added: data?.length ?? 0, hidden };
  }

  async removeDnc(id: string, me: CurrentMember): Promise<{ removed: DncEntry | null; unhidden: number }> {
    if (me.role === "sdr") throw new RepoError("Only managers and admins can remove entries. Ask a manager.");
    const { data, error } = await this.db.from("dnc_list").delete().eq("id", id).select("id, kind, value, reason, added_by, created_at").maybeSingle();
    if (error) throw new RepoError(friendlyDbError(error, "Couldn't remove the entry."));
    if (!data) return { removed: null, unhidden: 0 };
    const removed: DncEntry = { id: String(data.id), kind: data.kind as DncKind, value: String(data.value), reason: data.reason ?? null, addedBy: null, createdAt: data.created_at ?? null };

    // Show the leads this entry hid, unless another entry (or an opt-out) still covers them.
    const remaining = (await this.db.from("dnc_list").select("kind, value").limit(5000)).data ?? [];
    const matches = await this.findMatches([removed], this.writer);
    const candidates = await this.leadIdsFor(matches, this.writer, false);
    let unhidden = 0;
    for (let i = 0; i < candidates.length; i += 100) {
      const { data: leads } = await this.writer
        .from("leads")
        .select("id, company_id, primary_contact_id, is_dnc, company:companies(domain, email, phone, whatsapp)")
        .in("id", candidates.slice(i, i + 100))
        .eq("is_dnc", true);
      for (const lead of leads ?? []) {
        const company = (Array.isArray(lead.company) ? lead.company[0] : lead.company) as { domain?: string; email?: string; phone?: string; whatsapp?: string } | null;
        const { data: people } = lead.company_id
          ? await this.writer.from("contacts").select("email, phone, whatsapp").eq("company_id", lead.company_id).limit(50)
          : { data: [] as { email: string | null; phone: string | null; whatsapp: string | null }[] };
        const stillBlocked = matchesDnc(remaining as { kind: string; value: string }[], {
          domain: company?.domain,
          emails: [company?.email, ...(people ?? []).map((p) => p.email)],
          phones: [company?.phone, company?.whatsapp, ...(people ?? []).flatMap((p) => [p.phone, p.whatsapp])],
        });
        if (stillBlocked) continue;
        const { error: upErr } = await this.writer.from("leads").update({ is_dnc: false }).eq("id", lead.id);
        if (upErr) continue;
        unhidden += 1;
        await this.writer.from("lead_events").insert({ lead_id: lead.id, actor_id: me.id, type: "dnc_unhidden", payload: { entry: `${removed.kind}:${removed.value}` } });
      }
    }
    log.info("compliance.dnc_removed", { by: me.id, unhidden });
    return { removed, unhidden };
  }

  async hiddenLeads(me: CurrentMember): Promise<HiddenLead[]> {
    if (me.role === "sdr") return [];
    const { data, error } = await this.db
      .from("leads")
      .select("id, company_name, person_name, lead_score, updated_at, company:companies(domain)")
      .eq("is_dnc", true)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(friendlyDbError(error, `Couldn't load hidden leads: ${error.message}`));
    return (data ?? []).map((r) => {
      const company = (Array.isArray(r.company) ? r.company[0] : r.company) as { domain?: string | null } | null;
      return {
        id: String(r.id),
        company: String(r.company_name ?? "Unknown company"),
        person: (r.person_name as string | null) ?? null,
        score: Number(r.lead_score) || 0,
        domain: company?.domain ?? null,
        updatedAt: (r.updated_at as string | null) ?? null,
      };
    });
  }

  async lookup(kind: DncKind, value: string, me: CurrentMember): Promise<DataLookup> {
    const matches = await this.findMatches([{ kind, value }]);
    const companyIds = [...matches.companyIds].slice(0, 100);
    const contactIds = [...matches.contactIds].slice(0, 200);
    const [companies, contacts, leadIds, dnc] = await Promise.all([
      companyIds.length ? this.db.from("companies").select("id, name, domain, website, email, phone, enrichment").in("id", companyIds) : Promise.resolve({ data: [] }),
      contactIds.length
        ? this.db.from("contacts").select("id, full_name, role, email, phone, data_source, source_url, company:companies(name)").in("id", contactIds)
        : Promise.resolve({ data: [] }),
      this.leadIdsFor({ companyIds: new Set(companyIds), contactIds: new Set(contactIds) }, this.db, false),
      this.db.from("dnc_list").select("kind, value").limit(5000),
    ]);
    const { data: leads } = leadIds.length
      ? await this.db.from("leads").select("id, company_name, person_name, status, source_kind, source_url, created_at, is_dnc").in("id", leadIds.slice(0, 200)).order("created_at", { ascending: false })
      : { data: [] };
    const companyRows = (companies.data ?? []) as Record<string, unknown>[];
    const contactRows = (contacts.data ?? []) as Record<string, unknown>[];
    log.info("compliance.lookup", { by: me.id, kind, companies: companyRows.length, contacts: contactRows.length });
    return {
      query: value,
      kind,
      value,
      onDnc: matchesDnc((dnc.data ?? []) as { kind: string; value: string }[], kind === "domain" ? { domain: value } : kind === "email" ? { emails: [value] } : { phones: [value] }),
      companies: companyRows.map((c) => ({
        id: String(c.id),
        name: String(c.name ?? ""),
        domain: (c.domain as string | null) ?? null,
        website: (c.website as string | null) ?? null,
        email: (c.email as string | null) ?? null,
        phone: (c.phone as string | null) ?? null,
        sources: provenanceList(c.enrichment),
      })),
      contacts: contactRows.map((c) => {
        const company = (Array.isArray(c.company) ? c.company[0] : c.company) as { name?: string } | null;
        return {
          id: String(c.id),
          name: (c.full_name as string | null) ?? null,
          role: (c.role as string | null) ?? null,
          email: (c.email as string | null) ?? null,
          phone: (c.phone as string | null) ?? null,
          company: company?.name ?? null,
          source: (c.data_source as string | null) ?? null,
          sourceUrl: (c.source_url as string | null) ?? null,
        };
      }),
      leads: ((leads ?? []) as Record<string, unknown>[]).map((l) => ({
        id: String(l.id),
        company: String(l.company_name ?? ""),
        person: (l.person_name as string | null) ?? null,
        status: String(l.status),
        sourceKind: String(l.source_kind),
        sourceUrl: (l.source_url as string | null) ?? null,
        foundAt: String(l.created_at),
        hidden: Boolean(l.is_dnc),
      })),
    };
  }

  async erase(kind: DncKind, value: string, me: CurrentMember): Promise<EraseResult> {
    if (me.role === "sdr") throw new RepoError("Only managers and admins can erase personal data.");
    const matches = await this.findMatches([{ kind, value }], this.writer);
    const contactIds = [...matches.contactIds];
    const leadIds = await this.leadIdsFor(matches, this.writer, false);

    // 1. Block first, so nothing collected in the meantime brings it back.
    const { data: blocked } = await this.db
      .from("dnc_list")
      .upsert({ kind, value, reason: "Asked for their data to be erased", added_by: me.id }, { onConflict: "kind,value", ignoreDuplicates: true })
      .select("id");
    await this.hide(leadIds.length ? await this.leadIdsFor(matches, this.writer, true) : [], me.id, "Personal data erased on request");

    // 2. Remove the person's details from leads, then the contacts themselves.
    let leadsCleared = 0;
    for (let i = 0; i < leadIds.length; i += 100) {
      const batch = leadIds.slice(i, i + 100);
      let q = this.writer.from("leads").update({ person_name: null, person_role: null, primary_contact_id: null }).in("id", batch);
      if (kind !== "domain") q = q.in("primary_contact_id", contactIds.length ? contactIds : ["00000000-0000-0000-0000-000000000000"]);
      const { data } = await q.select("id");
      leadsCleared += data?.length ?? 0;
      if (data?.length) await this.writer.from("lead_events").insert(data.map((r) => ({ lead_id: r.id, actor_id: me.id, type: "personal_data_erased", payload: { kind } })));
    }
    let contactsRemoved = 0;
    for (let i = 0; i < contactIds.length; i += 100) {
      const { data, error } = await this.writer.from("contacts").delete().in("id", contactIds.slice(i, i + 100)).select("id");
      if (error) throw new RepoError(friendlyDbError(error, "Couldn't remove the contact details."));
      contactsRemoved += data?.length ?? 0;
    }

    // 3. A company's published email or phone that matches is cleared too (the company itself stays).
    let companiesCleared = 0;
    const companyIds = [...matches.companyIds];
    if (kind !== "domain" && companyIds.length) {
      const field = kind === "email" ? "email" : "phone";
      const { data: rows } = await this.writer.from("companies").select("id, email, phone, whatsapp").in("id", companyIds);
      for (const row of rows ?? []) {
        const patch: Record<string, null> = {};
        if (field === "email" && typeof row.email === "string" && row.email.toLowerCase() === value) patch.email = null;
        if (field === "phone") {
          if (normalizeDncPhone(String(row.phone ?? "")) === value) patch.phone = null;
          if (normalizeDncPhone(String(row.whatsapp ?? "")) === value) patch.whatsapp = null;
        }
        if (!Object.keys(patch).length) continue;
        const { error } = await this.writer.from("companies").update(patch).eq("id", row.id);
        if (!error) companiesCleared += 1;
      }
    }
    log.info("compliance.erased", { by: me.id, kind, contactsRemoved, leadsCleared, companiesCleared });
    return { contactsRemoved, leadsCleared, companiesCleared, blocked: blocked?.length ?? 0 };
  }

  async optOut(email: string): Promise<{ hidden: number; already: boolean }> {
    const db = this.writer;
    const { data, error } = await db
      .from("dnc_list")
      .upsert({ kind: "email", value: email, reason: "Opted out with the link in our email", added_by: null }, { onConflict: "kind,value", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`Couldn't record the opt-out: ${error.message}`);
    const matches = await this.findMatches([{ kind: "email", value: email }], db);
    const hidden = await this.hide(await this.leadIdsFor(matches, db, true), null, "Opted out with the link in our email");
    log.info("compliance.opt_out", { hidden, already: !data?.length });
    return { hidden, already: !data?.length };
  }
}
