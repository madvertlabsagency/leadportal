import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SCORING } from "@/lib/leads/scoring";
import { createFakeDb } from "./__fixtures__/fake-db";
import { enrichCompany, type HttpLike } from "./enrich-company";
import { DEFAULT_ENRICHMENT_SETTINGS } from "./settings";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const { saveEnrichment } = await import("./run");

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
const PAGES: Record<string, string> = {
  "https://acmerealty.ae/": fixture("home.html"),
  "https://acmerealty.ae/contact": fixture("contact.html"),
  "https://acmerealty.ae/our-team": fixture("team.html"),
};
const http: HttpLike = {
  async get(url) {
    const html = PAGES[url];
    if (!html) throw new Error("not found");
    return { url, status: 200, headers: new Headers({ "content-type": "text/html" }), text: html };
  },
};

const NOW = new Date().toISOString();

async function acmeResult() {
  return enrichCompany(
    { id: "c1", name: "Acme Realty LLC", domain: null, website: null, country: "AE", city: "Dubai" },
    { sourceUrl: null },
    { http, hostResolves: async (h) => h === "acmerealty.ae", mx: async () => "valid", settings: DEFAULT_ENRICHMENT_SETTINGS, timeLeft: () => 60_000 },
  );
}

const company = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  name: "Acme Realty LLC",
  domain: null,
  website: null,
  country: "AE",
  city: "Dubai",
  address: null,
  email: null,
  phone: null,
  whatsapp: null,
  linkedin_url: null,
  x_url: null,
  instagram_url: null,
  facebook_url: null,
  description: null,
  enrichment: { name: { source: "public post", url: "https://reddit.com/x" }, _job: { attempts: 1, locked_until: NOW } },
  enriched_at: null,
  updated_at: NOW,
  leads: [],
  ...over,
});

const lead = (over: Record<string, unknown>) => ({
  company_id: "c1",
  intent_score: 80,
  signal_posted_at: NOW,
  country: "AE",
  icp_id: "icp-re",
  primary_contact_id: null,
  person_name: null,
  person_role: null,
  company_name: "Acme Realty LLC",
  source_url: "https://reddit.com/r/dubai/1",
  score_breakdown: {},
  lead_score: 44,
  score_tier: "cold",
  channels: [],
  is_dnc: false,
  ...over,
});

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
  return createFakeDb({
    companies: [company()],
    contacts: [{ id: "p-omar", company_id: "c1", full_name: "Omar Khalid", role: null, is_decision_maker: false, email: null, email_status: "unknown", linkedin_url: null, linkedin_confidence: null }],
    leads: [lead({ id: "l-nobody" }), lead({ id: "l-omar", primary_contact_id: "p-omar", person_name: "Omar Khalid" })],
    icps: [{ id: "icp-re", countries: ["AE"] }],
    dnc_list: [],
    ...extra,
  });
}

describe("saveEnrichment", () => {
  it("fills the company, adds decision makers and re-scores its leads", async () => {
    const { db, tables } = seed();
    const saved = await saveEnrichment(db, company() as never, await acmeResult(), { scoring: DEFAULT_SCORING });
    expect(saved).toEqual({ leadsUpdated: 2, companyId: "c1" });

    const c = tables.companies[0];
    expect(c).toMatchObject({
      domain: "acmerealty.ae",
      website: "https://acmerealty.ae",
      email: "info@acmerealty.ae",
      phone: "+971501234567",
      whatsapp: "+971501234567",
      linkedin_url: "https://www.linkedin.com/company/acme-realty-dubai",
    });
    expect(c.enriched_at).toBeTruthy();
    const enrichment = c.enrichment as Record<string, unknown>;
    expect(enrichment._job).toBeUndefined();
    expect(enrichment.name).toEqual({ source: "public post", url: "https://reddit.com/x" });
    expect(enrichment.email).toMatchObject({ source: "company website", url: "https://acmerealty.ae/" });
    expect(enrichment).toMatchObject({ status: "enriched", website_via: "guess", people_found: 2 });

    const sara = tables.contacts.find((p) => p.full_name === "Sara Haddad");
    expect(sara).toMatchObject({
      company_id: "c1",
      is_decision_maker: true,
      email: "sara.haddad@acmerealty.ae",
      email_status: "public",
      linkedin_confidence: "exact",
      data_source: "company website (/)",
    });
    // The poster already on file is completed, not duplicated.
    expect(tables.contacts.filter((p) => p.full_name === "Omar Khalid")).toHaveLength(1);
    expect(tables.contacts.find((p) => p.id === "p-omar")).toMatchObject({
      role: "Head of Marketing",
      is_decision_maker: true,
      email: "omar.khalid@acmerealty.ae",
      email_status: "mx_valid",
      linkedin_url: "https://www.linkedin.com/in/okhalid",
    });

    const nobody = tables.leads.find((l) => l.id === "l-nobody")!;
    expect(nobody).toMatchObject({ primary_contact_id: sara!.id, person_name: "Sara Haddad", person_role: "Founder", score_tier: "hot" });
    expect(nobody.lead_score).toBeGreaterThanOrEqual(75);
    expect(nobody.channels).toEqual(["linkedin", "email", "phone", "whatsapp", "website", "x", "instagram", "facebook"]);
    expect(nobody.score_breakdown).toMatchObject({ contactability: 1, enriched: true });

    const omar = tables.leads.find((l) => l.id === "l-omar")!;
    expect(omar.primary_contact_id).toBe("p-omar");
    expect(omar.lead_score).toBeGreaterThan(44);
  });

  it("gives a later lead of an enriched company its best decision maker", async () => {
    const { db, tables } = seed();
    await saveEnrichment(db, company() as never, await acmeResult(), { scoring: DEFAULT_SCORING });
    tables.leads.push(lead({ id: "l-later", lead_score: 44 }));
    const { rescoreCompanyLeads } = await import("./rescore");
    expect(await rescoreCompanyLeads(db, "c1", { scoring: DEFAULT_SCORING, leadIds: ["l-later"] })).toBe(1);
    const sara = tables.contacts.find((p) => p.full_name === "Sara Haddad")!;
    expect(tables.leads.find((l) => l.id === "l-later")).toMatchObject({ primary_contact_id: sara.id, person_name: "Sara Haddad", score_tier: "hot" });
  });

  it("never overwrites what a person already entered", async () => {
    const { db, tables } = seed({ companies: [company({ phone: "+97140000000", website: "https://acme.example" })] });
    await saveEnrichment(db, company({ phone: "+97140000000", website: "https://acme.example" }) as never, await acmeResult(), { scoring: DEFAULT_SCORING });
    expect(tables.companies[0]).toMatchObject({ phone: "+97140000000", website: "https://acme.example", email: "info@acmerealty.ae" });
  });

  it("merges into the company that already owns the website", async () => {
    const { db, tables } = seed({
      companies: [company(), company({ id: "c-old", name: "ACME Realty", domain: "acmerealty.ae", website: "https://acmerealty.ae", enrichment: {}, enriched_at: NOW })],
    });
    const saved = await saveEnrichment(db, company() as never, await acmeResult(), { scoring: DEFAULT_SCORING });
    expect(saved.companyId).toBe("c-old");
    expect(tables.leads.every((l) => l.company_id === "c-old")).toBe(true);
    expect(tables.contacts.every((p) => p.company_id === "c-old")).toBe(true);
    expect(tables.companies.find((c) => c.id === "c1")?.enrichment).toMatchObject({ status: "merged", merged_into: "c-old" });
  });

  it("hides the leads when a found detail is on the Do-Not-Contact list", async () => {
    const { db, tables } = seed({ dnc_list: [{ id: "d1", kind: "domain", value: "acmerealty.ae" }] });
    await saveEnrichment(db, company() as never, await acmeResult(), { scoring: DEFAULT_SCORING });
    expect(tables.leads.every((l) => l.is_dnc === true)).toBe(true);
  });

  it("records a company with no website so it isn't retried every run", async () => {
    const { db, tables } = seed();
    const result = await enrichCompany(
      { id: "c1", name: "Acme Realty LLC", domain: null, website: null, country: "AE", city: "Dubai" },
      { sourceUrl: null },
      { http, hostResolves: async () => false, mx: async () => "valid", settings: DEFAULT_ENRICHMENT_SETTINGS, timeLeft: () => 60_000 },
    );
    await saveEnrichment(db, company() as never, result, { scoring: DEFAULT_SCORING });
    expect(tables.companies[0].enriched_at).toBeTruthy();
    expect(tables.companies[0].enrichment).toMatchObject({ status: "no_website" });
    // Leads are still re-scored (nothing new: the LinkedIn search link isn't counted as reachable).
    expect(tables.leads.find((l) => l.id === "l-nobody")?.score_breakdown).toMatchObject({ enriched: true });
  });
});
