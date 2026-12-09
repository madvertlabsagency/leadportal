import { describe, expect, it } from "vitest";
import {
  cleanPersonName,
  companyEmailPattern,
  decisionMakerRank,
  detectEmailPattern,
  guessEmail,
  linkedinProfileUrl,
  matchLinkedinProfile,
  mergePeople,
  nameParts,
} from "./people";
import { verifySearchAnswer, buildSearchPrompt } from "./search";
import { candidateDomains, companyNameWords, looksParked, siteMatchesCompany, sourceLooksLikeOwnSite } from "./website";

describe("decision makers", () => {
  it("ranks owners and founders first, then CEOs, then marketing heads", () => {
    expect(decisionMakerRank("Co-Founder")).toBe(1);
    expect(decisionMakerRank("Managing Director")).toBe(2);
    expect(decisionMakerRank("Head of Marketing")).toBe(3);
    expect(decisionMakerRank("Sales Director")).toBe(4);
    expect(decisionMakerRank("Partner")).toBe(5);
    expect(decisionMakerRank("Executive Assistant to the CEO")).toBeNull();
    expect(decisionMakerRank("Property Consultant")).toBeNull();
  });

  it("keeps the best role per person, decision makers only, at most three", () => {
    const merged = mergePeople([
      { name: "Sara Haddad", role: "Director", sourceUrl: "a", via: "page" },
      { name: "Sara Haddad", role: "Founder & CEO", sourceUrl: "b", via: "ai" },
      { name: "Lina Park", role: "Consultant", sourceUrl: "a", via: "page" },
      { name: "Omar Khalid", role: "Head of Marketing", sourceUrl: "a", via: "page" },
    ]);
    expect(merged.map((p) => [p.name, p.role, p.sourceUrl])).toEqual([
      ["Sara Haddad", "Founder & CEO", "b"],
      ["Omar Khalid", "Head of Marketing", "a"],
    ]);
  });
});

describe("names", () => {
  it("accepts real names and rejects headings", () => {
    expect(cleanPersonName("Dr. Sara Haddad")).toBe("Sara Haddad");
    expect(cleanPersonName("AHMED AL MANSOORI")).toBe("Ahmed Al Mansoori");
    expect(cleanPersonName("Mohammed bin Rashid")).toBe("Mohammed bin Rashid");
    expect(cleanPersonName("José Núñez")).toBe("José Núñez");
    for (const heading of ["Our Team", "Contact Us", "Acme Realty LLC", "Read More", "Dubai Marina", "Sara", "jane smith", "Founder & CEO"]) {
      expect(cleanPersonName(heading)).toBeNull();
    }
  });

  it("splits Latin names and never transliterates others", () => {
    expect(nameParts("José Núñez")).toEqual({ first: "jose", last: "nunez" });
    expect(nameParts("Ahmed Al Mansoori")).toEqual({ first: "ahmed", last: "mansoori" });
    expect(nameParts("محمد علي")).toBeNull();
  });
});

describe("LinkedIn", () => {
  it("only accepts /in/ profile links", () => {
    expect(linkedinProfileUrl("https://uk.linkedin.com/in/jane-smith-1a2b/?trk=x")).toBe("https://www.linkedin.com/in/jane-smith-1a2b");
    expect(linkedinProfileUrl("https://www.linkedin.com/company/acme")).toBeNull();
    expect(linkedinProfileUrl("https://notlinkedin.com/in/jane")).toBeNull();
  });

  it("matches a published profile to the right person, never guessing between several", () => {
    const profiles = [
      { url: "https://www.linkedin.com/in/sara-haddad-12345", text: "" },
      { url: "https://www.linkedin.com/in/okhalid", text: "LinkedIn" },
      { url: "https://www.linkedin.com/in/xyz123", text: "Lina Park on LinkedIn" },
    ];
    expect(matchLinkedinProfile("Sara Haddad", profiles)).toBe("https://www.linkedin.com/in/sara-haddad-12345");
    expect(matchLinkedinProfile("Omar Khalid", profiles)).toBe("https://www.linkedin.com/in/okhalid");
    expect(matchLinkedinProfile("Lina Park", profiles)).toBe("https://www.linkedin.com/in/xyz123");
    expect(matchLinkedinProfile("John Smith", profiles)).toBeNull();
    expect(
      matchLinkedinProfile("Sara Haddad", [...profiles, { url: "https://www.linkedin.com/in/sarahaddad", text: "" }]),
    ).toBeNull();
  });
});

describe("email patterns", () => {
  it("learns the company's pattern from an address it published", () => {
    expect(detectEmailPattern("sara.haddad@acme.ae", "Sara Haddad")).toBe("first.last");
    expect(detectEmailPattern("shaddad@acme.ae", "Sara Haddad")).toBe("flast");
    expect(detectEmailPattern("sara@acme.ae", "Sara Haddad")).toBe("first");
    expect(detectEmailPattern("info@acme.ae", "Sara Haddad")).toBeNull();
    expect(companyEmailPattern([{ email: "sara.haddad@acme.ae", name: "Sara Haddad" }])).toEqual({ pattern: "first.last", learnt: true });
    expect(companyEmailPattern([])).toEqual({ pattern: "first", learnt: false });
  });

  it("builds one guess, Latin names only", () => {
    expect(guessEmail("Omar Khalid", "acme.ae", "first.last")).toBe("omar.khalid@acme.ae");
    expect(guessEmail("José Núñez", "acme.es", "flast")).toBe("jnunez@acme.es");
    expect(guessEmail("محمد علي", "acme.ae", "first")).toBeNull();
  });
});

describe("website discovery", () => {
  it("guesses domains from the name and the country's usual TLDs", () => {
    expect(companyNameWords("Acme Realty L.L.C.")).toEqual(["acme", "realty"]);
    expect(candidateDomains("Acme Realty LLC", "AE")).toEqual(["acmerealty.ae", "acme-realty.ae", "acmerealty.com", "acme-realty.com"]);
    expect(candidateDomains("Bright Homes Group", "GB")).toEqual([
      "brighthomesgroup.co.uk",
      "bright-homes-group.co.uk",
      "brighthomes.co.uk",
      "brighthomesgroup.uk",
      "bright-homes-group.uk",
      "brighthomes.uk",
    ]);
    expect(candidateDomains("Sunny Solar", null)).toEqual(["sunnysolar.com", "sunny-solar.com"]);
  });

  it("accepts a homepage only when it names the company", () => {
    const page = { host: "acmerealty.ae", title: "Acme Realty | Dubai", siteName: null, orgNames: [], text: "Welcome" };
    expect(siteMatchesCompany("Acme Realty LLC", page).match).toBe(true);
    expect(siteMatchesCompany("Acme Realty LLC", { ...page, title: "Home" }).match).toBe(false);
    expect(siteMatchesCompany("Acme Realty LLC", { ...page, title: "Home", text: "Acme Realty is a brokerage in Dubai" }).match).toBe(true);
    expect(siteMatchesCompany("Acme Realty LLC", { ...page, host: "other.com", title: "Home", text: "about Acme Realty" }).match).toBe(false);
    expect(siteMatchesCompany("Acme Realty LLC", { ...page, host: "other.com", title: "Home", text: "about Acme Realty" }, { relaxed: true }).match).toBe(true);
    expect(siteMatchesCompany("Acme Realty", { ...page, text: "This domain is for sale! Buy this domain today." }).match).toBe(false);
    expect(looksParked("Welcome to nginx!", "")).toBe(true);
  });

  it("uses the lead's own page as the website only when its domain is the company", () => {
    expect(sourceLooksLikeOwnSite("https://www.acmerealty.ae/blog/hiring", "Acme Realty")).toBe("https://www.acmerealty.ae");
    expect(sourceLooksLikeOwnSite("https://gulfnews.com/business/acme-realty-expands", "Acme Realty")).toBeNull();
    expect(sourceLooksLikeOwnSite("https://www.reddit.com/r/dubai/comments/1", "Reddit Realty")).toBeNull();
    expect(sourceLooksLikeOwnSite("https://ae.indeed.com/viewjob?jk=1", "Indeed")).toBeNull();
  });
});

describe("web search fallback", () => {
  const blocks = (json: string, citedText = "Sara Haddad, founder of Acme Realty, said…") => [
    {
      type: "results" as const,
      results: [
        { url: "https://www.acmerealty.ae/", title: "Acme Realty – Dubai", pageAge: null },
        { url: "https://gulfnews.com/business/acme", title: "Acme Realty grows", pageAge: null },
        { url: "https://www.yelp.com/biz/acme", title: "Acme on Yelp", pageAge: null },
      ],
    },
    {
      type: "text" as const,
      text: `- Founder named in Gulf News.\n${json}`,
      citations: [{ url: "https://gulfnews.com/business/acme", title: "Acme Realty grows", citedText }],
    },
  ];

  it("keeps a website and people only when the search results back them up", () => {
    const answer = verifySearchAnswer(
      blocks(
        '{"website": "https://acmerealty.ae", "people": [{"name": "Sara Haddad", "role": "Founder", "source_url": "https://gulfnews.com/business/acme"}, {"name": "Made Up", "role": "CEO", "source_url": "https://gulfnews.com/business/acme"}, {"name": "Omar Khalid", "role": "CEO", "source_url": "https://example.org/x"}]}',
      ),
    );
    expect(answer.website).toBe("https://acmerealty.ae");
    expect(answer.people).toEqual([{ name: "Sara Haddad", role: "Founder", sourceUrl: "https://gulfnews.com/business/acme", via: "search" }]);
  });

  it("rejects directories, sites outside the results and broken answers", () => {
    expect(verifySearchAnswer(blocks('{"website": "https://www.yelp.com/biz/acme", "people": []}')).website).toBeNull();
    expect(verifySearchAnswer(blocks('{"website": "https://acme-made-up.com", "people": []}')).website).toBeNull();
    expect(verifySearchAnswer(blocks("no json here"))).toEqual({ website: null, people: [] });
  });

  it("asks only for what is missing", () => {
    const prompt = buildSearchPrompt({ companyName: "Acme Realty", country: "AE", city: "Dubai", website: "https://acmerealty.ae", need: { website: false, people: true } });
    expect(prompt).toContain('Company: "Acme Realty" (Dubai, AE)');
    expect(prompt).toContain("who owns or runs it");
    expect(prompt).not.toContain("official website");
  });
});
