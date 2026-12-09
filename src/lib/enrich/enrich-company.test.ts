import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PoliteHttp } from "@/connectors/http";
import { enrichCompany, type CompanySearch, type EnrichDeps, type HttpLike } from "./enrich-company";
import { DEFAULT_ENRICHMENT_SETTINGS, type EnrichmentSettings } from "./settings";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const { createPeopleAi } = await import("./ai-people");

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");

type FakePage = { status?: number; html?: string; type?: string; finalUrl?: string };

const ACME_SITE: Record<string, FakePage> = {
  "https://acmerealty.ae/": { html: fixture("home.html") },
  "https://acmerealty.ae/contact": { html: fixture("contact.html") },
  "https://acmerealty.ae/our-team": { html: fixture("team.html") },
  "https://acmerealty.ae/about-us": { status: 404, html: "Not found" },
};

function fakeHttp(pages: Record<string, FakePage>) {
  const calls: string[] = [];
  const http: HttpLike = {
    async get(url) {
      calls.push(url);
      const page = pages[url];
      if (!page) throw new Error("connect ECONNREFUSED");
      return {
        url: page.finalUrl ?? url,
        status: page.status ?? 200,
        headers: new Headers({ "content-type": page.type ?? "text/html; charset=utf-8" }),
        text: page.html ?? "",
      };
    },
  };
  return { http, calls };
}

function deps(over: Partial<Omit<EnrichDeps, "settings">> & { settings?: Partial<EnrichmentSettings> } = {}): EnrichDeps {
  return {
    http: fakeHttp(ACME_SITE).http,
    hostResolves: async (host) => host === "acmerealty.ae",
    mx: async () => "valid",
    peopleAi: null,
    search: null,
    timeLeft: () => 60_000,
    ...over,
    settings: { ...DEFAULT_ENRICHMENT_SETTINGS, ...over.settings },
  };
}

const ACME = { id: "c1", name: "Acme Realty LLC", domain: null, website: null, country: "AE", city: "Dubai" };
const SOCIAL = /linkedin\.com|facebook\.com|instagram\.com|(^|\/\/|\.)x\.com|twitter\.com|wa\.me/;

describe("enrichCompany", () => {
  it("finds the website from the name, reads contact/team pages and builds the contact card", async () => {
    const { http, calls } = fakeHttp(ACME_SITE);
    const result = await enrichCompany(ACME, { sourceUrl: "https://www.reddit.com/r/dubai/comments/abc" }, deps({ http }));

    expect(result.status).toBe("enriched");
    expect(result.websiteVia).toBe("guess");
    expect(result.website).toBe("https://acmerealty.ae");
    expect(result.domain).toBe("acmerealty.ae");
    expect(result.pagesRead).toEqual(["https://acmerealty.ae/", "https://acmerealty.ae/contact", "https://acmerealty.ae/our-team"]);
    expect(result.notes).toContain("/about-us: HTTP 404");

    const values = Object.fromEntries(Object.entries(result.fields).map(([k, v]) => [k, v.value]));
    expect(values).toEqual({
      email: "info@acmerealty.ae",
      phone: "+971501234567",
      whatsapp: "+971501234567",
      address: "Office 1203, Marina Plaza, Dubai Marina, Dubai, UAE",
      country: "AE",
      city: "Dubai",
      linkedin_url: "https://www.linkedin.com/company/acme-realty-dubai",
      x_url: "https://x.com/acmerealty",
      instagram_url: "https://www.instagram.com/acmerealty",
      facebook_url: "https://www.facebook.com/acmerealtydubai",
      description: "Acme Realty helps families buy and rent luxury homes in Dubai Marina and Downtown.",
    });
    expect(result.fields.phone?.url).toBe("https://acmerealty.ae/contact");
    expect(result.fields.email?.source).toBe("company website");

    expect(result.emailPattern).toEqual({ pattern: "first.last", learnt: true });
    expect(result.people).toEqual([
      {
        name: "Sara Haddad",
        role: "Founder",
        rank: 1,
        email: "sara.haddad@acmerealty.ae",
        emailStatus: "public",
        linkedinUrl: "https://www.linkedin.com/in/sara-haddad-12345",
        linkedinConfidence: "exact",
        sourceUrl: "https://acmerealty.ae/",
        dataSource: "company website (/)",
      },
      {
        name: "Omar Khalid",
        role: "Head of Marketing",
        rank: 3,
        email: "omar.khalid@acmerealty.ae",
        emailStatus: "mx_valid",
        linkedinUrl: "https://www.linkedin.com/in/okhalid",
        linkedinConfidence: "exact",
        sourceUrl: "https://acmerealty.ae/our-team",
        dataSource: "company website (/our-team)",
      },
    ]);

    // Links to social profiles are stored, never requested; guessed domains that don't resolve aren't either.
    expect(calls.some((u) => SOCIAL.test(u))).toBe(false);
    expect(calls.some((u) => u.includes("acme-realty"))).toBe(false);
  });

  it("labels guesses honestly: unverified without MX, none when the domain takes no mail or guessing is off", async () => {
    const unknown = await enrichCompany(ACME, { sourceUrl: null }, deps({ mx: async () => "unknown" }));
    expect(unknown.people[1]).toMatchObject({ email: "omar.khalid@acmerealty.ae", emailStatus: "guessed" });

    const noMail = await enrichCompany(ACME, { sourceUrl: null }, deps({ mx: async () => "none" }));
    expect(noMail.people[1]).toMatchObject({ email: null, emailStatus: null });

    const off = await enrichCompany(ACME, { sourceUrl: null }, deps({ settings: { guess_emails: false } }));
    expect(off.people[1]).toMatchObject({ email: null, emailStatus: null });
    // A published address is always kept.
    expect(off.people[0]).toMatchObject({ email: "sara.haddad@acmerealty.ae", emailStatus: "public" });
  });

  it("falls back to a LinkedIn people search when no profile is published", async () => {
    const team = fixture("team.html").replace(/https:\/\/[a-z.]*linkedin\.com\/in\/[^"]+/g, "https://acmerealty.ae/");
    const { http } = fakeHttp({ ...ACME_SITE, "https://acmerealty.ae/our-team": { html: team } });
    const result = await enrichCompany(ACME, { sourceUrl: null }, deps({ http }));
    expect(result.people[1]).toMatchObject({
      linkedinConfidence: "search",
      linkedinUrl: "https://www.linkedin.com/search/results/people/?keywords=Omar%20Khalid%20Acme%20Realty%20LLC",
    });
  });

  it("uses a known website as-is and reports it unreachable when it can't be read", async () => {
    const known = await enrichCompany({ ...ACME, domain: "acmerealty.ae" }, { sourceUrl: null }, deps({ hostResolves: async () => false }));
    expect(known.websiteVia).toBe("known");
    expect(known.status).toBe("enriched");

    const down = await enrichCompany({ ...ACME, website: "https://down.example" }, { sourceUrl: null }, deps());
    expect(down.status).toBe("unreachable");
    expect(down.people).toEqual([]);
  });

  it("uses the lead's own page when its domain is the company", async () => {
    const result = await enrichCompany(ACME, { sourceUrl: "https://acmerealty.ae/blog/we-are-hiring" }, deps({ hostResolves: async () => false }));
    expect(result.websiteVia).toBe("source");
  });

  it("asks web search only when the free steps fail, and checks the site it names", async () => {
    const search = vi.fn<CompanySearch>(async () => ({
      website: "https://zeta-studio.com",
      people: [{ name: "Nadia Rahman", role: "Founder", sourceUrl: "https://news.example/zeta", via: "search" }],
      searches: 2,
    }));
    const { http } = fakeHttp({
      "https://zeta-studio.com/": { html: "<title>Home</title><h1>Zeta Interiors</h1><p>Interior design studio in Abu Dhabi</p>" },
    });
    const result = await enrichCompany(
      { ...ACME, name: "Zeta Interiors", country: "AE" },
      { sourceUrl: null },
      deps({ http, hostResolves: async () => false, search }),
    );
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0].need).toEqual({ website: true, people: true });
    expect(result).toMatchObject({ status: "enriched", websiteVia: "search", website: "https://zeta-studio.com", searches: 2 });
    expect(result.people[0]).toMatchObject({ name: "Nadia Rahman", dataSource: "public press (found by web search)", email: "nadia@zeta-studio.com", emailStatus: "mx_valid" });

    // A site that doesn't mention the company is refused even if search named it.
    const wrong = await enrichCompany(
      { ...ACME, name: "Omega Builders" },
      { sourceUrl: null },
      deps({ http, hostResolves: async () => false, search }),
    );
    expect(wrong.status).toBe("no_website");
    expect(wrong.notes).toContain("zeta-studio.com: the page doesn't name the company");
  });

  it("doesn't search when the free steps found the site and its leaders", async () => {
    const search = vi.fn<CompanySearch>();
    await enrichCompany(ACME, { sourceUrl: null }, deps({ search }));
    expect(search).not.toHaveBeenCalled();
  });

  it("returns no_website when nothing is found and search is off", async () => {
    const result = await enrichCompany(ACME, { sourceUrl: null }, deps({ hostResolves: async () => false }));
    expect(result).toMatchObject({ status: "no_website", website: null, people: [], fields: {} });
    expect(result.notes).toContain("no website found");
  });
});

describe("enrichCompany over the real polite HTTP client", () => {
  it("honours robots.txt, identifies itself and never requests social sites", async () => {
    const requested: { url: string; ua: string | null }[] = [];
    const site: Record<string, string> = {
      "https://acmerealty.ae/robots.txt": "User-agent: *\nDisallow: /our-team\n",
      "https://acmerealty.ae/": fixture("home.html"),
      "https://acmerealty.ae/contact": fixture("contact.html"),
      "https://acmerealty.ae/our-team": fixture("team.html"),
    };
    const fetchImpl = (async (input: string, init: RequestInit) => {
      requested.push({ url: input, ua: new Headers(init.headers).get("user-agent") });
      const body = site[input];
      return new Response(body ?? "not found", { status: body ? 200 : 404, headers: { "content-type": input.endsWith(".txt") ? "text/plain" : "text/html" } });
    }) as unknown as typeof fetch;
    const http = new PoliteHttp({ fetchImpl, sleep: async () => {}, minIntervalMs: 0, retries: 0 });

    const result = await enrichCompany(ACME, { sourceUrl: null }, deps({ http }));
    expect(result.pagesRead).toEqual(["https://acmerealty.ae/", "https://acmerealty.ae/contact"]);
    expect(result.notes.some((n) => n.includes("robots.txt does not allow"))).toBe(true);
    // Only the founder from the homepage's schema.org data: the disallowed team page was never read.
    expect(result.people.map((p) => p.name)).toEqual(["Sara Haddad"]);
    expect(requested.some((r) => r.url.includes("/our-team"))).toBe(false);
    expect(requested.some((r) => SOCIAL.test(r.url))).toBe(false);
    expect(requested.every((r) => r.ua?.startsWith("MadvertLabsLeadPortal/1.0"))).toBe(true);
  });
});

describe("AI team-page reader", () => {
  it("keeps only names the page really prints, in decision-making roles", async () => {
    const reply = {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            people: [
              { name: "Sara Haddad", role: "Founder & CEO", page: 1 },
              { name: "Invented Person", role: "CEO", page: 1 },
              { name: "Lina Park", role: "Property Consultant", page: 1 },
            ],
          }),
        },
      ],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1200, output_tokens: 60 },
    };
    const sent: { system: string; messages: { content: string }[] }[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const usage = vi.fn(async () => {});
    const read = createPeopleAi({ apiKey: "test-key", model: "claude-haiku-5-5", onUsage: usage, fetch: fetchImpl });

    const people = await read({
      companyName: "Acme Realty",
      pages: [{ url: "https://acmerealty.ae/our-team", text: "Meet the team\nSara Haddad\nFounder & CEO\nLina Park\nProperty Consultant" }],
    });
    expect(people).toEqual([{ name: "Sara Haddad", role: "Founder & CEO", sourceUrl: "https://acmerealty.ae/our-team", via: "ai" }]);
    expect(sent[0].system).toContain("never infer religion");
    expect(sent[0].messages[0].content).toContain('<page number="1" url="https://acmerealty.ae/our-team">');
    expect(usage).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 1200, outputTokens: 60 }));
  });
});
