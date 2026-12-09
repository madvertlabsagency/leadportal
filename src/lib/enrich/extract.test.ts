import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  brandLabel,
  extractPageFacts,
  peopleFromLines,
  pickFollowUpPages,
  profileNearName,
  rankEmails,
  socialProfile,
  toInternational,
  whatsappNumber,
} from "./extract";
import { jsonLdNodes, pageLinks, visibleLines } from "./html";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
const home = extractPageFacts({ url: "https://acmerealty.ae/", html: fixture("home.html") }, "acmerealty.ae", "AE");
const team = extractPageFacts({ url: "https://acmerealty.ae/our-team", html: fixture("team.html") }, "acmerealty.ae", "AE");
const contact = extractPageFacts({ url: "https://acmerealty.ae/contact", html: fixture("contact.html") }, "acmerealty.ae", "AE");

describe("html readers", () => {
  it("keeps visible text only, one line per block", () => {
    const lines = visibleLines(fixture("home.html"));
    expect(lines).toContain("Find your next home in Dubai");
    expect(lines.join(" ")).not.toContain("tracking");
    expect(lines.join(" ")).not.toContain("logo@2x");
  });

  it("resolves links and skips anchors and javascript:", () => {
    const links = pageLinks(fixture("home.html"), "https://acmerealty.ae/");
    expect(links.map((l) => l.url)).toContain("https://acmerealty.ae/our-team");
    expect(links.some((l) => l.url.startsWith("javascript:") || l.url.endsWith("#top"))).toBe(false);
    expect(links.find((l) => l.url.startsWith("https://wa.me"))?.text).toBe("WhatsApp");
  });

  it("reads JSON-LD and ignores broken blocks", () => {
    expect(jsonLdNodes(fixture("home.html"))[0]?.name).toBe("Acme Realty");
    expect(jsonLdNodes('<script type="application/ld+json">{not json</script>')).toEqual([]);
  });
});

describe("contact details", () => {
  it("finds the business email, phone, WhatsApp and address", () => {
    expect(home.emails).toEqual(["info@acmerealty.ae"]);
    expect(home.whatsapp).toEqual(["+971501234567"]);
    expect(home.phones).toContain("+97141234567");
    expect(home.address).toBe("Office 1203, Marina Plaza, Dubai, AE");
    expect(home.country).toBe("AE");
    expect(contact.emails).toEqual(["sales@acmerealty.ae"]);
    expect(contact.phones).toEqual(["+971501234567", "+97141234567"]);
    expect(contact.address).toBe("Office 1203, Marina Plaza, Dubai Marina, Dubai, UAE");
  });

  it("drops scripts, web designers' addresses, image names and placeholders", () => {
    expect(rankEmails(["hello@webagency.com", "logo@2x.png", "name@example.com", "noreply@acme.ae", "fake@tracking.com"], "acme.ae")).toEqual([]);
    expect(rankEmails(["owner.acme@gmail.com", "sara@acme.ae", "info@acme.ae", "hello@acme.com"], "acme.ae")).toEqual([
      "info@acme.ae",
      "hello@acme.com",
      "sara@acme.ae",
      "owner.acme@gmail.com",
    ]);
    expect(brandLabel("www.acme-realty.co.uk")).toBe("acme-realty");
  });

  it("turns local numbers into international ones when the country is known", () => {
    expect(toInternational("050 123 4567", "AE")).toBe("+971501234567");
    expect(toInternational("00971 4 123 4567", null)).toBe("+97141234567");
    expect(toInternational("(555) 010-2233", "US")).toBe("+15550102233");
    expect(toInternational("020 7123 4567", "GB")).toBe("+442071234567");
    expect(toInternational("4412 3456", "QA")).toBe("+97444123456");
    expect(toInternational("12345", "AE")).toBeNull();
    expect(toInternational("0501234567", null)).toBe("0501234567");
  });

  it("reads WhatsApp links but not group invites", () => {
    expect(whatsappNumber("https://api.whatsapp.com/send?phone=971501234567&text=hi")).toBe("+971501234567");
    expect(whatsappNumber("whatsapp://send?phone=+447700900123")).toBe("+447700900123");
    expect(whatsappNumber("https://chat.whatsapp.com/AbCdEf")).toBeNull();
  });
});

describe("social links (kept as links, never fetched)", () => {
  it("finds the company's profiles and skips share/intent links", () => {
    expect(home.socials).toEqual({
      linkedin: "https://www.linkedin.com/company/acme-realty-dubai",
      x: "https://x.com/acmerealty",
      instagram: "https://www.instagram.com/acmerealty",
      facebook: "https://www.facebook.com/acmerealtydubai",
    });
  });

  it("normalises profile URLs", () => {
    expect(socialProfile("https://ae.linkedin.com/company/acme/about/")).toEqual({ kind: "linkedin", url: "https://www.linkedin.com/company/acme" });
    expect(socialProfile("https://m.facebook.com/profile.php?id=1234")).toEqual({ kind: "facebook", url: "https://www.facebook.com/profile.php?id=1234" });
    expect(socialProfile("https://www.instagram.com/p/Cx123/")).toBeNull();
    expect(socialProfile("https://twitter.com/share?url=x")).toBeNull();
    expect(socialProfile("https://fb.com/acme")).toEqual({ kind: "facebook", url: "https://www.facebook.com/acme" });
    expect(socialProfile("https://www.linkedin.com/in/someone")).toBeNull();
  });
});

describe("decision makers", () => {
  it("reads team cards and schema.org founders, skipping staff and testimonials", () => {
    expect(home.people).toEqual([{ name: "Sara Haddad", role: "Founder", sourceUrl: "https://acmerealty.ae/", via: "json-ld" }]);
    expect(team.people.map((p) => [p.name, p.role])).toEqual([
      ["Sara Haddad", "Founder & CEO"],
      ["Omar Khalid", "Head of Marketing"],
    ]);
  });

  it("understands the common ways a page names its leaders", () => {
    const people = peopleFromLines(
      [
        "Jane Smith, Founder",
        "Managing Director: Ahmed Al Mansoori",
        "Acme was founded in 2012 by Maria Lopez Garcia.",
        "Meet our Founder",
        "Tom Baker",
        "Read more",
        "Head of Sales",
        "Contact Us",
        "Executive Assistant to the CEO",
        "Priya Nair",
      ],
      "https://x.test/about",
    );
    expect(people.map((p) => [p.name, p.role])).toEqual([
      ["Jane Smith", "Founder"],
      ["Ahmed Al Mansoori", "Managing Director"],
      ["Maria Lopez Garcia", "Founder"],
      ["Tom Baker", "Founder"],
    ]);
  });

  it("pairs a person with the LinkedIn icon on their own card", () => {
    expect(profileNearName("Sara Haddad", team)).toBe("https://www.linkedin.com/in/sara-haddad-12345");
    expect(profileNearName("Omar Khalid", team)).toBe("https://www.linkedin.com/in/okhalid");
  });
});

describe("pages to read next", () => {
  it("prefers contact, then team, then about, and skips blog posts", () => {
    expect(pickFollowUpPages(home.links, "https://acmerealty.ae/", 4)).toEqual([
      "https://acmerealty.ae/contact",
      "https://acmerealty.ae/our-team",
      "https://acmerealty.ae/about-us",
    ]);
  });
});
