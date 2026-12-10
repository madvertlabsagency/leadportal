import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { DEMO_ME_ID, demoDb } = await import("@/lib/demo/outreach-store");
const { DemoWorkspaceRepo } = await import("./demo-repo");
const { icpInputSchema } = await import("./icps");

const admin = { id: DEMO_ME_ID, email: "demo@example.com", fullName: "Demo", role: "admin" as const, avatarUrl: null };
const sdr = { ...admin, id: "00000000-0000-4000-8000-00000000000b", role: "sdr" as const };

let repo: InstanceType<typeof DemoWorkspaceRepo>;
let db: ReturnType<typeof demoDb>;

beforeEach(() => {
  globalThis.__madvertDemoOutreach = undefined; // fresh sample data for every test
  db = demoDb();
  repo = new DemoWorkspaceRepo(db);
});

/** A sample company that has a person with an email, and its leads. */
function sampleCompany() {
  const person = db.contacts.find((p) => p.email && db.leads.some((l) => l.company_id === p.company_id && !l.is_dnc))!;
  const company = db.companies.find((c) => c.id === person.company_id)!;
  const leads = db.leads.filter((l) => l.company_id === company.id);
  return { person, company, domain: String(company.domain), leads };
}

describe("Do-Not-Contact list (demo)", () => {
  it("hides every lead of a blocked website, and shows them again when removed", async () => {
    const { domain, leads } = sampleCompany();
    const { added, hidden } = await repo.addDnc([{ kind: "domain", value: domain }], "Asked us to stop", admin);
    expect(added).toBe(1);
    expect(hidden).toBeGreaterThanOrEqual(leads.length);
    expect(leads.every((l) => l.is_dnc)).toBe(true);
    expect(db.events.some((e) => e.type === "dnc_hidden" && e.lead_id === leads[0].id)).toBe(true);

    const [entry] = await repo.listDnc();
    expect(entry).toMatchObject({ kind: "domain", value: domain, reason: "Asked us to stop", addedBy: "Demo Admin" });
    expect((await repo.hiddenLeads(admin)).length).toBe(hidden);
    expect(await repo.hiddenLeads(sdr)).toEqual([]);

    // Adding it twice changes nothing.
    expect(await repo.addDnc([{ kind: "domain", value: domain }], null, admin)).toEqual({ added: 0, hidden: 0 });

    await expect(repo.removeDnc(entry.id, sdr)).rejects.toThrow("Only managers and admins");
    const removed = await repo.removeDnc(entry.id, admin);
    expect(removed.unhidden).toBe(hidden);
    expect(leads.every((l) => !l.is_dnc)).toBe(true);
  });

  it("keeps a lead hidden while another entry still matches it", async () => {
    const { domain, person, leads } = sampleCompany();
    await repo.addDnc(
      [
        { kind: "domain", value: domain },
        { kind: "email", value: String(person.email).toLowerCase() },
      ],
      null,
      admin,
    );
    const domainEntry = (await repo.listDnc()).find((e) => e.kind === "domain")!;
    await repo.removeDnc(domainEntry.id, admin);
    expect(leads.some((l) => l.is_dnc)).toBe(true);
  });

  it("opts an email out from the link, once", async () => {
    const { person } = sampleCompany();
    const email = String(person.email).toLowerCase();
    const first = await repo.optOut(email);
    expect(first.already).toBe(false);
    expect(first.hidden).toBeGreaterThan(0);
    expect((await repo.listDnc())[0]).toMatchObject({ kind: "email", value: email, reason: "Opted out with the link in our email", addedBy: null });
    expect(await repo.optOut(email)).toEqual({ hidden: 0, already: true });
  });
});

describe("data requests (demo)", () => {
  it("finds what's stored about a person, with sources", async () => {
    const { person, company } = sampleCompany();
    const found = await repo.lookup("email", String(person.email).toLowerCase());
    expect(found.onDnc).toBe(false);
    expect(found.contacts.map((c) => c.id)).toContain(person.id);
    expect(found.contacts[0].company).toBe(company.name);
    expect(found.leads.length).toBeGreaterThan(0);
  });

  it("erases the person, keeps the company and blocks them", async () => {
    const { person, company } = sampleCompany();
    const email = String(person.email).toLowerCase();
    await expect(repo.erase("email", email, sdr)).rejects.toThrow("Only managers and admins");
    const result = await repo.erase("email", email, admin);
    expect(result.contactsRemoved).toBeGreaterThanOrEqual(1);
    expect(result.blocked).toBe(1);
    expect(db.contacts.some((p) => p.id === person.id)).toBe(false);
    expect(db.companies.some((c) => c.id === company.id)).toBe(true);
    for (const lead of db.leads.filter((l) => l.primary_contact_id === person.id)) expect(lead.person_name).toBeNull();

    const after = await repo.lookup("email", email);
    expect(after.onDnc).toBe(true);
    expect(after.contacts).toEqual([]);
  });
});

describe("ICPs (demo)", () => {
  it("lists the sample ICPs with keywords and saves a new one with a unique slug", async () => {
    const before = await repo.listIcps();
    expect(before.length).toBeGreaterThan(0);
    expect(before[0].industryKeywords.length).toBeGreaterThan(0);

    const data = icpInputSchema.parse({
      id: null,
      name: before[0].name,
      geography: "UK",
      countries: "GB",
      cities: "",
      industryKeywords: "dentist",
      intentKeywords: "need more patients",
      negativeKeywords: "",
      description: "",
      color: "#0ea5a4",
      isActive: true,
    });
    const saved = await repo.saveIcp(data, admin);
    expect(saved.slug).not.toBe(before[0].slug);
    expect(saved.slug.startsWith(before[0].slug)).toBe(true);
    expect((await repo.listIcps()).length).toBe(before.length + 1);
  });
});
