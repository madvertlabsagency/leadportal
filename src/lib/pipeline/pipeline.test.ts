import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING } from "@/lib/leads/scoring";
import { TEST_ICPS } from "./__fixtures__/icps";
import { appearsIn, normalizeWebsite, parseClassification, type AiClassification } from "./classification-parse";
import { limitWords, pickEvidence, rulesClassification } from "./classify-rules";
import { decide } from "./decide";
import { toCountryCode } from "./geo";
import { canonicalUrl, contentHash, normalizeText, urlHash } from "./normalize";
import { prefilter } from "./prefilter";
import { chooseAiMode, DEFAULT_AI_SETTINGS, parseAiSettings } from "./settings";
import { hammingDistance, SIMHASH_MAX_DISTANCE, simhash64, simhashString } from "./simhash";

const NOW = new Date("2026-12-08T12:00:00Z");

describe("dedupe: canonical URLs", () => {
  it("drops tracking params, fragments, www and trailing slashes, and sorts the query", () => {
    expect(canonicalUrl("https://www.Example.com/Post/12/?utm_source=x&b=2&a=1&fbclid=abc#comments")).toBe(
      "https://example.com/Post/12?a=1&b=2",
    );
    expect(canonicalUrl("http://example.com:80/a//b/")).toBe("https://example.com/a/b");
  });
  it("treats Reddit mirrors and Google Alerts redirects as the same page", () => {
    expect(canonicalUrl("https://old.reddit.com/r/solar/comments/a1/x/")).toBe(canonicalUrl("https://www.reddit.com/r/solar/comments/a1/x"));
    expect(urlHash("https://www.google.com/url?rct=j&sa=t&url=https://blog.example.ae/post&ct=ga")).toBe(
      urlHash("https://blog.example.ae/post?utm_campaign=alert"),
    );
  });
  it("keeps genuinely different pages apart", () => {
    expect(urlHash("https://example.com/post/1")).not.toBe(urlHash("https://example.com/post/2"));
    expect(urlHash("https://example.com/?p=1")).not.toBe(urlHash("https://example.com/?p=2"));
  });
});

describe("dedupe: text hashes", () => {
  const post =
    "We are a residential solar installer in Austin, Texas. Our cost per lead from aggregators is over $180 and the leads are shared. Looking for an agency to run Facebook ads for us.";

  it("normalises case, punctuation, URLs and whitespace (any script)", () => {
    expect(normalizeText("Hello,   WORLD!! https://x.com/a", null, "مرحبا")).toBe("hello world مرحبا");
    expect(contentHash("Need leads!", post)).toBe(contentHash("need leads", post.toUpperCase().replace(/\./g, "!")));
    expect(contentHash("Hiring!", null)).toBeNull(); // too short to trust
  });

  it("SimHash puts near-duplicates within a few bits and different posts far apart", () => {
    const original = simhash64("Need a Meta ads agency", post)!;
    const repost = simhash64("Need a Meta ads agency!!", `${post} Thanks in advance.`)!;
    const edited = simhash64("Need a Meta ads agency", post.replace("over $180", "around $175"))!;
    const different = simhash64(
      "Hiring a performance marketer",
      "Off-plan brokerage in Dubai Marina is hiring a performance marketer to run Meta ads for buyer leads. Send your CV.",
    )!;
    const sameTopic = simhash64(
      "Any recommendations?",
      "Solar installer in Phoenix looking for an agency to run Facebook ads. Our leads are shared and cost too much per lead, around $150.",
    )!;
    expect(hammingDistance(original, repost)).toBeLessThanOrEqual(SIMHASH_MAX_DISTANCE);
    expect(hammingDistance(original, edited)).toBeLessThanOrEqual(SIMHASH_MAX_DISTANCE);
    expect(hammingDistance(original, sameTopic)).toBeGreaterThan(SIMHASH_MAX_DISTANCE + 4);
    expect(hammingDistance(original, different)).toBeGreaterThan(SIMHASH_MAX_DISTANCE + 8);
  });

  it("returns signed 64-bit decimal strings that Postgres bigint accepts", () => {
    const s = simhashString("one two three four five six seven eight nine ten")!;
    expect(s).toMatch(/^-?\d+$/);
    const n = BigInt(s);
    expect(n >= -(BigInt(2) ** BigInt(63)) && n < BigInt(2) ** BigInt(63)).toBe(true);
    expect(simhash64("too short")).toBeNull();
  });
});

describe("prefilter (free keyword screen)", () => {
  it("passes a solar installer asking for an agency and picks the right ICP", () => {
    const r = prefilter({
      title: "Looking for an agency to run Facebook ads for our solar company",
      body: "We install residential solar in Phoenix, Arizona. Our cost per lead is too high. Need help ASAP.",
      icps: TEST_ICPS,
    });
    expect(r.pass).toBe(true);
    expect(r.best?.icp.slug).toBe("solar-usa");
    expect(r.rules.intentType).toBe("looking_for_agency");
    expect(r.rules.urgency).toBe("high");
    expect(r.rules.intentScore).toBeGreaterThanOrEqual(70);
    expect(r.places.map((p) => p.country)).toContain("US");
  });

  it("rejects posts with no target industry", () => {
    const r = prefilter({ title: "Looking for an agency for my bakery", body: "Need someone to run our ads.", icps: TEST_ICPS });
    expect(r.pass).toBe(false);
    expect(r.reason).toBe("Not about a target industry");
  });

  it("rejects industry chatter without intent", () => {
    const r = prefilter({ title: "Solar panels efficiency in winter", body: "Interesting data on photovoltaic output.", icps: TEST_ICPS });
    expect(r.pass).toBe(false);
    expect(r.reason).toBe("No buying or hiring intent");
  });

  it("rejects sellers and consumers", () => {
    const seller = prefilter({
      title: "[For Hire] Facebook ads expert for solar companies",
      body: "Our agency generates solar leads. DM me.",
      icps: TEST_ICPS,
    });
    expect(seller.pass).toBe(false);
    expect(seller.reason).toMatch(/seller/);
  });

  it("uses an ICP hint from the feed to break ties", () => {
    const r = prefilter({
      title: "Brokerage hiring a performance marketer",
      body: "Dubai team needs someone for Meta ads.",
      icps: TEST_ICPS,
      icpHint: "real-estate-uae",
    });
    expect(r.best?.icp.slug).toBe("real-estate-uae");
    expect(r.pass).toBe(true);
    expect(r.rules.intentType).toBe("hiring_marketer");
  });

  it("does not match keywords inside other words", () => {
    const r = prefilter({ title: "Broker-free solarium design", body: "nothing to see", icps: TEST_ICPS });
    expect(r.best?.industry ?? []).not.toContain("solar");
  });
});

describe("rules classification", () => {
  it("builds a complete classification with a verbatim evidence quote", () => {
    const signal = {
      title: "Bad leads from portals",
      body: "We are a real estate brokerage in Dubai. Property Finder leads are too expensive and portal leads are low quality. Who do you use for Meta ads?",
    };
    const pre = prefilter({ ...signal, icps: TEST_ICPS });
    const c = rulesClassification(signal, pre);
    expect(c.engine).toBe("rules");
    expect(c.isRelevant).toBe(true);
    expect(c.icpSlug).toBe("real-estate-uae");
    expect(c.intentType).toBe("complaining_about_leads");
    expect(c.country).toBe("AE");
    expect(c.city).toBe("Dubai");
    expect(c.evidenceQuote && appearsIn(c.evidenceQuote, `${signal.title}\n${signal.body}`)).toBe(true);
  });

  it("limits quotes to 25 words", () => {
    const long = Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ");
    expect(limitWords(long).split(" ")).toHaveLength(25);
    expect(pickEvidence("Title here", "First sentence. We need more leads now. Last.", ["need more leads"])).toBe("We need more leads now.");
  });
});

describe("AI classification parsing", () => {
  const title = "[Hiring] Media buyer for solar installer";
  const body =
    "SunWise Solar (sunwisesolar.com) installs residential solar in Arizona. We need a Meta ads media buyer ASAP. Contact Maria Lopez, Marketing Director: hiring@sunwisesolar.com or +1 (602) 555-0147.";
  const good: AiClassification = {
    is_relevant: true,
    icp_slug: "solar-usa",
    poster_type: "employee_or_hiring_manager",
    intent_type: "hiring_marketer",
    intent_score: 91.6,
    urgency: "high",
    company_name: "SunWise Solar",
    company_website: "sunwisesolar.com/about",
    person_name: "Maria Lopez",
    person_role: "Marketing Director",
    country: "United States",
    city: "Phoenix",
    public_business_email: "Hiring@SunWiseSolar.com",
    public_business_phone: "+16025550147",
    summary: "Arizona solar installer hiring a Meta ads media buyer urgently.",
    evidence_quote: "We need a Meta ads media buyer ASAP.",
    reasoning: "A solar installer is hiring for paid social right now.",
  };
  const ctx = { icps: TEST_ICPS, title, body, model: "claude-haiku-5-5" };

  it("normalises a good answer", () => {
    const r = parseClassification(good, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      engine: "ai",
      isRelevant: true,
      icpSlug: "solar-usa",
      intentScore: 92,
      companyWebsite: "https://sunwisesolar.com",
      country: "US",
      email: "hiring@sunwisesolar.com",
      phone: "+16025550147",
      personName: "Maria Lopez",
      evidenceQuote: "We need a Meta ads media buyer ASAP.",
    });
  });

  it("never keeps contact details that are not in the post, or personal mailboxes", () => {
    const r = parseClassification(
      { ...good, public_business_email: "maria.lopez@gmail.com", public_business_phone: "+1 415 555 0000" },
      { ...ctx, body: `${body} Personal: maria.lopez@gmail.com` },
    );
    expect(r.ok && r.value.email).toBeNull();
    expect(r.ok && r.value.phone).toBeNull();
    const invented = parseClassification({ ...good, public_business_email: "ceo@sunwisesolar.com" }, ctx);
    expect(invented.ok && invented.value.email).toBeNull();
  });

  it("drops paraphrased quotes, unknown ICPs, placeholder values and social links as websites", () => {
    const r = parseClassification(
      {
        ...good,
        evidence_quote: "They urgently want someone for Facebook ads",
        icp_slug: "plumbing-uk",
        company_name: "N/A",
        company_website: "https://www.facebook.com/sunwise",
        intent_score: 140,
      },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.evidenceQuote).toBeNull();
    expect(r.value.icpSlug).toBeNull();
    expect(r.value.isRelevant).toBe(false); // no ICP → not a lead
    expect(r.value.companyName).toBeNull();
    expect(r.value.companyWebsite).toBeNull();
    expect(r.value.intentScore).toBe(100);
  });

  it("marks sellers, job seekers and consumers as not relevant and hides their names", () => {
    const r = parseClassification({ ...good, poster_type: "agency_or_vendor", is_relevant: true }, ctx);
    expect(r.ok && r.value.isRelevant).toBe(false);
    expect(r.ok && r.value.personName).toBeNull();
  });

  it("rejects malformed answers with a readable error", () => {
    const r = parseClassification({ ...good, intent_type: "buying_stuff" }, ctx);
    expect(r.ok).toBe(false);
    expect(parseClassification(null, ctx).ok).toBe(false);
  });

  it("maps country names and cleans websites", () => {
    expect(toCountryCode("UAE")).toBe("AE");
    expect(toCountryCode("us")).toBe("US");
    expect(toCountryCode("Narnia")).toBeNull();
    expect(normalizeWebsite("www.gulfhomes.ae/contact")).toBe("https://www.gulfhomes.ae");
    expect(normalizeWebsite("linkedin.com/company/x")).toBeNull();
    expect(normalizeWebsite("not a url")).toBeNull();
  });
});

describe("decide", () => {
  const base = rulesClassification(
    { title: "Looking for an agency", body: "Solar installer in Texas needs an agency to run Facebook ads. Cost per lead is too high." },
    prefilter({
      title: "Looking for an agency",
      body: "Solar installer in Texas needs an agency to run Facebook ads. Cost per lead is too high.",
      icps: TEST_ICPS,
    }),
  );

  it("accepts a relevant signal and scores it with freshness and ICP fit", () => {
    const d = decide({
      classification: { ...base, intentScore: 88, country: "US", companyWebsite: "https://sunwise.com" },
      icps: TEST_ICPS,
      minIntentScore: 55,
      scoring: DEFAULT_SCORING,
      postedAt: new Date(NOW.getTime() - 3_600_000),
      sourceUrl: "https://forum.example.com/t/1",
      now: NOW,
    });
    expect(d.accept).toBe(true);
    if (!d.accept) return;
    expect(d.icp?.slug).toBe("solar-usa");
    expect(d.domain).toBe("sunwise.com");
    expect(d.channels).toContain("website");
    expect(d.breakdown.icp_fit).toBe(1);
    expect(d.breakdown.score).toBeGreaterThan(50);
  });

  it("rejects low intent and irrelevant posts, unless forced", () => {
    const low = decide({ classification: { ...base, intentScore: 40 }, icps: TEST_ICPS, minIntentScore: 55, scoring: DEFAULT_SCORING, postedAt: null, sourceUrl: "https://x.test" });
    expect(low).toEqual({ accept: false, reason: "Intent 40 is below the minimum 55" });
    const consumer = decide({
      classification: { ...base, isRelevant: false, posterType: "consumer", reasoning: "Homeowner wants panels." },
      icps: TEST_ICPS,
      minIntentScore: 55,
      scoring: DEFAULT_SCORING,
      postedAt: null,
      sourceUrl: "https://x.test",
    });
    expect(consumer.accept === false && consumer.reason).toBe("Consumer, not a business: Homeowner wants panels.");
    const forced = decide({ classification: { ...base, intentScore: 40 }, icps: TEST_ICPS, minIntentScore: 55, scoring: DEFAULT_SCORING, postedAt: null, sourceUrl: "https://x.test", force: true });
    expect(forced.accept).toBe(true);
  });

  it("penalises the wrong geography", () => {
    const d = decide({
      classification: { ...base, intentScore: 80, country: "GB" },
      icps: TEST_ICPS,
      minIntentScore: 55,
      scoring: DEFAULT_SCORING,
      postedAt: NOW,
      sourceUrl: "https://x.test",
      now: NOW,
    });
    expect(d.accept && d.breakdown.icp_fit).toBe(DEFAULT_SCORING.icp_fit.wrong_geo);
  });
});

describe("AI settings and budget", () => {
  it("fills defaults and repairs bad values", () => {
    expect(parseAiSettings(null)).toEqual(DEFAULT_AI_SETTINGS);
    expect(parseAiSettings({ monthly_budget_usd: -5, rules_only_mode: "yes", classify_model: "claude-haiku-5-5" })).toMatchObject({
      monthly_budget_usd: 25,
      rules_only_mode: false,
      classify_model: "claude-haiku-5-5",
    });
  });
  it("falls back to rules without a key, in rules-only mode, or over budget", () => {
    const s = { ...DEFAULT_AI_SETTINGS, monthly_budget_usd: 10 };
    expect(chooseAiMode({ hasKey: false, settings: s, monthSpendUsd: 0 })).toEqual({ mode: "rules", reason: "no_key" });
    expect(chooseAiMode({ hasKey: true, settings: { ...s, rules_only_mode: true }, monthSpendUsd: 0 }).reason).toBe("rules_only");
    expect(chooseAiMode({ hasKey: true, settings: s, monthSpendUsd: 9.9995 }).reason).toBe("budget");
    expect(chooseAiMode({ hasKey: true, settings: s, monthSpendUsd: 3 })).toEqual({ mode: "ai", reason: null });
  });
});
