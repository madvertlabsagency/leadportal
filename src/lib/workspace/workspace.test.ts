import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING } from "@/lib/leads/scoring";
import { DEFAULT_DAILY_LIMITS } from "@/lib/outreach/constants";
import { detectDncKind, matchesDnc, normalizeDncPhone, normalizeDomain, normalizeEmail, parseDncInput } from "./dnc";
import { icpColumns, icpInputSchema, mapIcpRow, parseList, slugify, uniqueSlug } from "./icps";
import { keyStatuses } from "./keys";
import { optOutKey, optOutLine, optOutUrl, signOptOut, verifyOptOut } from "./opt-out";
import { MODEL_CHOICES, aiSettingsInputSchema, outreachRulesSchema, previewScores, scoringInputSchema, summariseSpend } from "./rules";
import { provenanceList } from "./sources";

describe("ICP helpers", () => {
  it("turns a textarea into a clean, de-duplicated list", () => {
    expect(parseList("solar installer\nSolar Installer, roofing ;  solar   panels \n\n")).toEqual(["solar installer", "roofing", "solar panels"]);
    expect(parseList(["a", "b", "c"], 2)).toEqual(["a", "b"]);
    expect(parseList("x".repeat(100))[0]).toHaveLength(80);
  });

  it("makes slugs that fit the database check", () => {
    expect(slugify("Dental clinics — UK")).toBe("dental-clinics-uk");
    expect(slugify("Café Owners (Dubai)")).toBe("cafe-owners-dubai");
    expect(slugify("!!!")).toBe("icp");
    expect(slugify("a".repeat(100))).toHaveLength(60);
    expect(uniqueSlug("Dental UK", ["dental-uk", "dental-uk-2"])).toBe("dental-uk-3");
    expect(uniqueSlug("Dental UK", [])).toBe("dental-uk");
  });

  const valid = {
    id: null,
    name: "Dental clinics UK",
    geography: "United Kingdom",
    countries: "gb, ie",
    cities: "London\nManchester",
    industryKeywords: "dental clinic\ndentist",
    intentKeywords: "looking for marketing agency",
    negativeKeywords: "",
    description: "",
    color: "#0ea5a4",
    isActive: true,
  };

  it("accepts a good ICP and uppercases country codes", () => {
    const parsed = icpInputSchema.parse(valid);
    expect(parsed.countries).toEqual(["GB", "IE"]);
    expect(parsed.industryKeywords).toEqual(["dental clinic", "dentist"]);
    expect(icpColumns(parsed)).toMatchObject({ industry_keywords: ["dental clinic", "dentist"], description: null, is_active: true });
  });

  it("explains what's wrong with a bad ICP", () => {
    const issues = (input: object) => icpInputSchema.safeParse({ ...valid, ...input }).error?.issues.map((i) => i.message) ?? [];
    expect(issues({ countries: "United Kingdom" })).toContain("Use two-letter country codes, e.g. AE, US, GB");
    expect(issues({ intentKeywords: " , " })).toContain("Add at least 1 intent keyword");
    expect(issues({ name: "x" })).toContain("Give the ICP a name (2–80 characters)");
    expect(issues({ color: "teal" })).toContain("Pick a colour");
  });

  it("maps database rows and rejects broken ones", () => {
    const icp = mapIcpRow({ id: "1", slug: "dental", name: "Dental", countries: null, industry_keywords: ["a"], color: 5, is_active: false, sort_order: 2 }, 7);
    expect(icp).toMatchObject({ countries: [], industryKeywords: ["a"], color: "#0f6bff", isActive: false, leads30d: 7 });
    expect(mapIcpRow({ name: "no id" })).toBeNull();
  });
});

describe("scoring, outreach and AI rules", () => {
  const scoring = { ...DEFAULT_SCORING, min_intent_score: 60 };

  it("accepts the defaults", () => {
    expect(scoringInputSchema.safeParse(scoring).success).toBe(true);
  });

  it("keeps Warm below Hot and factors between 0 and 1", () => {
    const warmAboveHot = scoringInputSchema.safeParse({ ...scoring, tiers: { hot: 70, warm: 80 } });
    expect(warmAboveHot.error?.issues[0]).toMatchObject({ message: "The Warm threshold must be below Hot", path: ["tiers", "warm"] });
    const badFactor = scoringInputSchema.safeParse({ ...scoring, min_freshness: 1.5 });
    expect(badFactor.error?.issues[0].message).toBe("Lowest freshness: use 0 to 1");
  });

  it("previews the three sample leads from hot to cold", () => {
    const [fresh, middle, old] = previewScores(DEFAULT_SCORING);
    expect(fresh.tier).toBe("hot");
    expect(fresh.score).toBeGreaterThan(middle.score);
    expect(middle.score).toBeGreaterThan(old.score);
    // A stricter Hot threshold changes the preview before anything is saved.
    expect(previewScores({ ...DEFAULT_SCORING, tiers: { hot: 99, warm: 98 } })[0].tier).not.toBe("hot");
  });

  it("sorts and de-duplicates follow-up days", () => {
    const parsed = outreachRulesSchema.parse({
      followUpDays: [7, 3, 7],
      dailyLimits: DEFAULT_DAILY_LIMITS,
      assignment: { mode: "round_robin", lock_minutes: 30 },
      brand: { name: "Madvert Labs", voice: "Friendly, direct and specific to what they posted." },
    });
    expect(parsed.followUpDays).toEqual([3, 7]);
    expect(parsed.brand.tagline).toBe("");
    const bad = outreachRulesSchema.safeParse({ followUpDays: [], dailyLimits: DEFAULT_DAILY_LIMITS, assignment: { mode: "manual", lock_minutes: 0 }, brand: { name: "M", voice: "short" } });
    expect(bad.error?.issues.map((i) => i.message)).toEqual(expect.arrayContaining(["Add at least one follow-up day", "Add your brand name", "Describe your brand voice in a sentence or two"]));
  });

  it("only offers models that have a price", () => {
    expect(MODEL_CHOICES.length).toBeGreaterThan(0);
    const ok = aiSettingsInputSchema.safeParse({ monthly_budget_usd: 20, rules_only_mode: false, classify_model: MODEL_CHOICES[0], draft_model: MODEL_CHOICES[0] });
    expect(ok.success).toBe(true);
    const bad = aiSettingsInputSchema.safeParse({ monthly_budget_usd: -1, rules_only_mode: false, classify_model: "gpt-x", draft_model: MODEL_CHOICES[0] });
    expect(bad.error?.issues.map((i) => i.message)).toEqual(["Budget: $0 to $10,000", "Pick a model from the list"]);
  });

  it("adds up AI spend and projects the month", () => {
    const rows = [
      { model: "a", purpose: "classify", calls: 100, costUsd: 1.5 },
      { model: "b", purpose: "draft", calls: 10, costUsd: 0.5 },
      { model: "a", purpose: "enrich", calls: 20, costUsd: 1 },
    ];
    // 16 June 00:00 UTC: exactly half of a 30-day month has passed.
    const s = summariseSpend(rows, 20, new Date("2026-06-16T00:00:00Z"));
    expect(s).toMatchObject({ spentUsd: 3, calls: 130, budgetUsd: 20, monthLabel: "June 2026" });
    expect(s.projectedUsd).toBeCloseTo(6);
    expect(s.byPurpose[0]).toMatchObject({ purpose: "classify", label: "Checking posts (is it a lead?)" });
    expect(s.byModel).toEqual([
      { model: "a", calls: 120, costUsd: 2.5 },
      { model: "b", calls: 10, costUsd: 0.5 },
    ]);
    // On the 1st there's too little data to project, so it shows the spend so far.
    expect(summariseSpend(rows, 20, new Date("2026-06-01T03:00:00Z")).projectedUsd).toBe(3);
  });
});

describe("API key status", () => {
  it("reports states without ever returning a value", () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_123",
      SUPABASE_SECRET_KEY: "sb_publishable_oops",
      ANTHROPIC_API_KEY: "not-a-real-key-value",
      CRON_SECRET: "short",
    };
    const list = keyStatuses(env);
    const by = Object.fromEntries(list.map((k) => [k.key, k]));
    expect(by.supabase.state).toBe("set");
    expect(by.supabase_secret).toMatchObject({ state: "problem", problem: "This is the publishable key. Use the sb_secret_… key." });
    expect(by.anthropic).toMatchObject({ state: "problem", problem: "ANTHROPIC_API_KEY should start with sk-ant-" });
    expect(by.cron.state).toBe("problem");
    expect(by.email.state).toBe("missing");
    const json = JSON.stringify(list);
    for (const value of Object.values(env)) expect(json).not.toContain(value);
  });
});

describe("Do-Not-Contact values", () => {
  it("normalizes websites, emails and phones", () => {
    expect(normalizeDomain("https://www.Example.com:8080/contact?x=1")).toBe("example.com");
    expect(normalizeDomain("owner@shop.example.ae")).toBe("shop.example.ae");
    expect(normalizeDomain("not a domain")).toBeNull();
    expect(normalizeEmail("mailto:Owner@Example.com")).toBe("owner@example.com");
    expect(normalizeEmail("owner@")).toBeNull();
    expect(normalizeDncPhone("+971 50 123 4567")).toBe("971501234567");
    expect(normalizeDncPhone("123")).toBeNull();
  });

  it("works out what was typed", () => {
    expect(detectDncKind("owner@example.com")).toBe("email");
    expect(detectDncKind("+1 (415) 555-0100")).toBe("phone");
    expect(detectDncKind("example.com")).toBe("domain");
    expect(detectDncKind("hello there")).toBeNull();
  });

  it("parses a pasted list, skipping duplicates and junk", () => {
    const { entries, invalid } = parseDncInput("a@example.com\nA@Example.com, www.shop.ae; +971 50 123 4567\nnonsense");
    expect(entries).toEqual([
      { kind: "email", value: "a@example.com" },
      { kind: "domain", value: "shop.ae" },
      { kind: "phone", value: "971501234567" },
    ]);
    expect(invalid).toEqual(["nonsense"]);
  });

  it("matches a company by domain (and subdomains), email or phone", () => {
    const list = [
      { kind: "domain", value: "blocked.com" },
      { kind: "email", value: "ceo@other.com" },
      { kind: "phone", value: "971501234567" },
    ];
    expect(matchesDnc(list, { domain: "https://shop.blocked.com" })).toBe(true);
    expect(matchesDnc(list, { emails: ["sales@blocked.com"] })).toBe(true);
    expect(matchesDnc(list, { emails: ["CEO@other.com"] })).toBe(true);
    expect(matchesDnc(list, { emails: ["sales@other.com"] })).toBe(false);
    expect(matchesDnc(list, { phones: ["+971 50 123 4567"] })).toBe(true);
    expect(matchesDnc(list, { domain: "notblocked.com", emails: [null], phones: [undefined] })).toBe(false);
  });
});

describe("opt-out links", () => {
  const key = optOutKey({ OPT_OUT_SECRET: "test-secret-value" })!;

  it("needs a secret to sign links", () => {
    expect(optOutKey({})).toBeNull();
    expect(optOutKey({ SUPABASE_SECRET_KEY: "sb_secret_x" })).not.toBeNull();
  });

  it("round-trips the email it was made for", () => {
    const token = signOptOut(" Owner@Example.com ", key)!;
    expect(verifyOptOut(token, key)).toBe("owner@example.com");
    expect(signOptOut("not-an-email", key)).toBeNull();
  });

  it("rejects changed, cut-short or foreign tokens", () => {
    const token = signOptOut("owner@example.com", key)!;
    const [, sig] = token.split(".");
    const forged = `${Buffer.from("victim@example.com").toString("base64url")}.${sig}`;
    expect(verifyOptOut(forged, key)).toBeNull();
    expect(verifyOptOut(token.slice(0, -3), key)).toBeNull();
    expect(verifyOptOut(token, optOutKey({ OPT_OUT_SECRET: "another" })!)).toBeNull();
    expect(verifyOptOut("garbage", key)).toBeNull();
  });

  it("builds the link and the line for the email", () => {
    const url = optOutUrl("https://portal.example/", "owner@example.com", key)!;
    expect(url).toMatch(/^https:\/\/portal\.example\/opt-out\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(optOutLine(url)).toContain(url);
  });
});

describe("data source record", () => {
  it("lists where each field came from", () => {
    expect(
      provenanceList({
        email: { source: "contact page", url: "https://acme.example/contact" },
        phone: { url: "https://acme.example" },
        linkedin_url: { source: "  " },
        _meta: { source: "x" },
        junk: "text",
      }),
    ).toEqual([
      { field: "email", source: "contact page", url: "https://acme.example/contact" },
      { field: "phone", source: "public web page", url: "https://acme.example" },
    ]);
    expect(provenanceList(null)).toEqual([]);
  });
});
