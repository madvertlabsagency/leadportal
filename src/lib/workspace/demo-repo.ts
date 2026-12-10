import "server-only";

import type { CurrentMember } from "@/lib/auth";
import { DEMO_ICPS } from "@/lib/demo/generator";
import { DEMO_TEAM, demoDb, type DemoDb, type DemoRow } from "@/lib/demo/outreach-store";
import { RepoError } from "@/lib/outreach/repo";
import { STARTER_ICPS } from "@/lib/setup/starter-data";
import { matchesDnc, normalizeDncPhone, normalizeDomain, type DncEntry, type DncKind } from "./dnc";
import { icpColumns, mapIcpRow, uniqueSlug, type IcpData, type IcpRecord } from "./icps";
import type { DataLookup, EraseResult, HiddenLead, WorkspaceRepo } from "./repo";
import type { AiSpendRow } from "./rules";
import { provenanceList } from "./sources";

const STARTER_FOR: Record<string, string> = { "solar-usa": "solar", "interior-design-uae": "interior-design", "real-estate-uae": "real-estate" };
const NAMES = new Map(DEMO_TEAM.map((m) => [m.id, m.name]));

/** Demo mode's Settings + Compliance data, on the same in-memory store as the other demo pages. */
export class DemoWorkspaceRepo implements WorkspaceRepo {
  readonly mode = "demo" as const;
  constructor(private readonly db: DemoDb = demoDb()) {}

  private icpRows(): DemoRow[] {
    this.db.icpRows ??= DEMO_ICPS.map((icp, i) => {
      const starter = STARTER_ICPS.find((s) => s.slug === STARTER_FOR[icp.slug]);
      return {
        id: icp.id,
        slug: icp.slug,
        name: icp.name,
        geography: starter?.geography ?? icp.countries.join(", "),
        countries: icp.countries,
        cities: starter?.cities ?? [],
        industry_keywords: starter?.industry_keywords ?? [],
        intent_keywords: starter?.intent_keywords ?? [],
        negative_keywords: starter?.negative_keywords ?? [],
        description: starter?.description ?? "",
        color: icp.color,
        is_active: true,
        sort_order: i + 1,
      };
    });
    return this.db.icpRows;
  }

  async listIcps(): Promise<IcpRecord[]> {
    const since = Date.now() - 30 * 86_400_000;
    return this.icpRows()
      .map((row) => mapIcpRow(row, this.db.leads.filter((l) => l.icp_id === row.id && Date.parse(String(l.created_at)) >= since).length))
      .filter((r): r is IcpRecord => r !== null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async saveIcp(data: IcpData, me: CurrentMember): Promise<IcpRecord> {
    if (me.role === "sdr") throw new RepoError("Only managers and admins can edit ICPs.");
    const rows = this.icpRows();
    const columns = icpColumns(data);
    let row: DemoRow | undefined;
    if (data.id) {
      row = rows.find((r) => r.id === data.id);
      if (!row) throw new RepoError("That ICP no longer exists. Refresh the page.");
      Object.assign(row, columns);
    } else {
      row = {
        id: `demo-icp-${this.db.seq++}`,
        slug: uniqueSlug(data.name, rows.map((r) => String(r.slug))),
        sort_order: rows.reduce((n, r) => Math.max(n, Number(r.sort_order) || 0), 0) + 1,
        ...columns,
      };
      rows.push(row);
    }
    return mapIcpRow(row, 0)!;
  }

  async aiSpendRows(): Promise<AiSpendRow[]> {
    // A believable month for a small team, so the meter has something to show.
    const day = new Date().getUTCDate();
    const scale = (n: number) => Math.round(n * day * 100) / 100;
    return [
      { model: "claude-haiku-5-5", purpose: "classify", calls: Math.round(140 * day), costUsd: scale(0.06) },
      { model: "claude-haiku-5-5", purpose: "enrich", calls: Math.round(9 * day), costUsd: scale(0.12) },
      { model: "claude-sonnet-5-5", purpose: "draft", calls: Math.round(3 * day), costUsd: scale(0.09) },
    ];
  }

  // ------------------------------------------------------------------ Do-Not-Contact

  private ensureDncIds() {
    for (const entry of this.db.dnc) {
      entry.id ??= `demo-dnc-${this.db.seq++}`;
      entry.created_at ??= new Date().toISOString();
    }
  }

  async listDnc(): Promise<DncEntry[]> {
    this.ensureDncIds();
    return [...this.db.dnc]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map((e) => ({
        id: e.id!,
        kind: e.kind as DncKind,
        value: e.value,
        reason: e.reason ?? null,
        addedBy: e.added_by ? (NAMES.get(e.added_by) ?? "A teammate") : null,
        createdAt: e.created_at ?? null,
      }));
  }

  /** Targets (domain, emails, phones) for one lead, from its company and that company's people. */
  private target(lead: DemoRow) {
    const company = this.db.companies.find((c) => c.id === lead.company_id);
    const people = this.db.contacts.filter((c) => c.company_id === lead.company_id || c.id === lead.primary_contact_id);
    return {
      domain: (company?.domain as string | null) ?? normalizeDomain(String(company?.website ?? "")),
      emails: [company?.email as string | null, ...people.map((p) => p.email as string | null)],
      phones: [company?.phone as string | null, company?.whatsapp as string | null, ...people.flatMap((p) => [p.phone as string | null, p.whatsapp as string | null])],
    };
  }

  private event(leadId: string, actorId: string | null, type: string, payload: Record<string, unknown>) {
    this.db.events.push({ id: `ev-${this.db.seq++}`, lead_id: leadId, actor_id: actorId, type, from_value: null, to_value: null, payload, created_at: new Date().toISOString() });
  }

  private hideMatching(entries: { kind: string; value: string }[], actorId: string | null, why: string): number {
    let hidden = 0;
    for (const lead of this.db.leads) {
      if (lead.is_dnc || !matchesDnc(entries, this.target(lead))) continue;
      lead.is_dnc = true;
      hidden += 1;
      this.event(lead.id, actorId, "dnc_hidden", { reason: why });
    }
    return hidden;
  }

  async addDnc(entries: { kind: DncKind; value: string }[], reason: string | null, me: CurrentMember): Promise<{ added: number; hidden: number }> {
    let added = 0;
    for (const e of entries) {
      if (this.db.dnc.some((d) => d.kind === e.kind && d.value === e.value)) continue;
      this.db.dnc.push({ ...e, id: `demo-dnc-${this.db.seq++}`, reason, added_by: me.id, created_at: new Date().toISOString() });
      added += 1;
    }
    return { added, hidden: this.hideMatching(entries, me.id, reason ?? "Added to the Do-Not-Contact list") };
  }

  async removeDnc(id: string, me: CurrentMember): Promise<{ removed: DncEntry | null; unhidden: number }> {
    if (me.role === "sdr") throw new RepoError("Only managers and admins can remove entries. Ask a manager.");
    this.ensureDncIds();
    const index = this.db.dnc.findIndex((d) => d.id === id);
    if (index < 0) return { removed: null, unhidden: 0 };
    const [entry] = this.db.dnc.splice(index, 1);
    let unhidden = 0;
    for (const lead of this.db.leads) {
      if (!lead.is_dnc) continue;
      const target = this.target(lead);
      if (!matchesDnc([entry], target) || matchesDnc(this.db.dnc, target)) continue;
      lead.is_dnc = false;
      unhidden += 1;
      this.event(lead.id, me.id, "dnc_unhidden", { entry: `${entry.kind}:${entry.value}` });
    }
    return {
      removed: { id: entry.id!, kind: entry.kind as DncKind, value: entry.value, reason: entry.reason ?? null, addedBy: null, createdAt: entry.created_at ?? null },
      unhidden,
    };
  }

  async hiddenLeads(me: CurrentMember): Promise<HiddenLead[]> {
    if (me.role === "sdr") return [];
    return this.db.leads
      .filter((l) => l.is_dnc)
      .map((l) => ({
        id: l.id,
        company: String(l.company_name ?? "Unknown company"),
        person: (l.person_name as string | null) ?? null,
        score: Number(l.lead_score) || 0,
        domain: this.target(l).domain ?? null,
        updatedAt: (l.last_activity_at as string | null) ?? (l.created_at as string | null) ?? null,
      }));
  }

  private matched(kind: DncKind, value: string) {
    const entry = [{ kind, value }];
    const companies = this.db.companies.filter((c) =>
      matchesDnc(entry, { domain: (c.domain as string | null) ?? normalizeDomain(String(c.website ?? "")), emails: [c.email as string | null], phones: [c.phone as string | null, c.whatsapp as string | null] }),
    );
    const contacts = this.db.contacts.filter((p) => matchesDnc(entry, { emails: [p.email as string | null], phones: [p.phone as string | null, p.whatsapp as string | null] }));
    const companyIds = new Set([...companies.map((c) => c.id), ...contacts.map((p) => p.company_id as string).filter(Boolean)]);
    const contactIds = new Set(contacts.map((p) => p.id));
    const leads = this.db.leads.filter((l) => companyIds.has(l.company_id as string) || contactIds.has(l.primary_contact_id as string));
    return { companies: this.db.companies.filter((c) => companyIds.has(c.id)), contacts, contactIds, leads };
  }

  async lookup(kind: DncKind, value: string): Promise<DataLookup> {
    const m = this.matched(kind, value);
    const companyName = (id: unknown) => (this.db.companies.find((c) => c.id === id)?.name as string | undefined) ?? null;
    return {
      query: value,
      kind,
      value,
      onDnc: matchesDnc(this.db.dnc, kind === "domain" ? { domain: value } : kind === "email" ? { emails: [value] } : { phones: [value] }),
      companies: m.companies.map((c) => ({
        id: c.id,
        name: String(c.name),
        domain: (c.domain as string | null) ?? null,
        website: (c.website as string | null) ?? null,
        email: (c.email as string | null) ?? null,
        phone: (c.phone as string | null) ?? null,
        sources: provenanceList(c.enrichment),
      })),
      contacts: m.contacts.map((p) => ({
        id: p.id,
        name: (p.full_name as string | null) ?? null,
        role: (p.role as string | null) ?? null,
        email: (p.email as string | null) ?? null,
        phone: (p.phone as string | null) ?? null,
        company: companyName(p.company_id),
        source: (p.data_source as string | null) ?? null,
        sourceUrl: (p.source_url as string | null) ?? null,
      })),
      leads: m.leads.map((l) => ({
        id: l.id,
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
    const m = this.matched(kind, value);
    const blocked = (await this.addDnc([{ kind, value }], "Asked for their data to be erased", me)).added;
    let leadsCleared = 0;
    for (const lead of m.leads) {
      if (kind !== "domain" && !m.contactIds.has(lead.primary_contact_id as string)) continue;
      lead.person_name = null;
      lead.person_role = null;
      lead.primary_contact_id = null;
      leadsCleared += 1;
      this.event(lead.id, me.id, "personal_data_erased", { kind });
    }
    const before = this.db.contacts.length;
    this.db.contacts = this.db.contacts.filter((p) => !m.contactIds.has(p.id));
    let companiesCleared = 0;
    if (kind !== "domain") {
      for (const c of m.companies) {
        let changed = false;
        if (kind === "email" && String(c.email ?? "").toLowerCase() === value) {
          c.email = null;
          changed = true;
        }
        if (kind === "phone") {
          if (normalizeDncPhone(String(c.phone ?? "")) === value) {
            c.phone = null;
            changed = true;
          }
          if (normalizeDncPhone(String(c.whatsapp ?? "")) === value) {
            c.whatsapp = null;
            changed = true;
          }
        }
        if (changed) companiesCleared += 1;
      }
    }
    return { contactsRemoved: before - this.db.contacts.length, leadsCleared, companiesCleared, blocked };
  }

  async optOut(email: string): Promise<{ hidden: number; already: boolean }> {
    const already = this.db.dnc.some((d) => d.kind === "email" && d.value === email);
    if (!already) this.db.dnc.push({ kind: "email", value: email, id: `demo-dnc-${this.db.seq++}`, reason: "Opted out with the link in our email", added_by: null, created_at: new Date().toISOString() });
    return { hidden: this.hideMatching([{ kind: "email", value: email }], null, "Opted out with the link in our email"), already };
  }
}
