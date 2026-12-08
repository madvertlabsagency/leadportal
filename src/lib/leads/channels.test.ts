import { describe, expect, it } from "vitest";
import { buildContactChannels, countReachableChannels, linkedinPeopleSearchUrl, normalizePhone, safeUrl } from "./channels";

describe("safeUrl", () => {
  it("adds https to bare domains and rejects dangerous schemes", () => {
    expect(safeUrl("acme.com")).toBe("https://acme.com/");
    expect(safeUrl("http://acme.com/x")).toBe("http://acme.com/x");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("mailto:a@b.c")).toBeNull();
    expect(safeUrl("  ")).toBeNull();
    expect(safeUrl(null)).toBeNull();
  });
});

describe("normalizePhone", () => {
  it("keeps a leading + and digits", () => {
    expect(normalizePhone("+1 (480) 555-0123")).toBe("+14805550123");
    expect(normalizePhone("04 555 1234")).toBe("045551234");
    expect(normalizePhone("12+34")).toBeNull();
    expect(normalizePhone("call us")).toBeNull();
  });
});

describe("buildContactChannels", () => {
  it("prefers the person's own channels over the company's", () => {
    const ch = buildContactChannels({
      company: { email: "hello@acme.com", phone: "+1 480 555 0100", website: "acme.com" },
      contact: { email: "mike@acme.com", email_status: "public" },
      personName: "Mike",
      companyName: "Acme",
    });
    expect(ch.email).toEqual({ value: "mike@acme.com", href: "mailto:mike@acme.com", note: "published on their site" });
    expect(ch.phone?.href).toBe("tel:+14805550100");
    expect(ch.website?.href).toBe("https://acme.com/");
  });

  it("labels guessed emails honestly", () => {
    const ch = buildContactChannels({ contact: { email: "jo@x.com", email_status: "guessed" } });
    expect(ch.email?.note).toMatch(/guessed/);
  });

  it("falls back to a LinkedIn people search, never a made-up profile", () => {
    const ch = buildContactChannels({ personName: "Priya Nair", companyName: "Studio Noor" });
    expect(ch.linkedin?.href).toBe(linkedinPeopleSearchUrl("Priya Nair", "Studio Noor"));
    expect(ch.linkedin?.note).toBe("LinkedIn search");
  });

  it("uses an exact profile when one was found", () => {
    const ch = buildContactChannels({
      contact: { linkedin_url: "https://www.linkedin.com/in/priya", linkedin_confidence: "exact" },
      personName: "Priya",
    });
    expect(ch.linkedin).toMatchObject({ href: "https://www.linkedin.com/in/priya", note: "exact profile" });
  });

  it("builds a wa.me link from the WhatsApp number", () => {
    const ch = buildContactChannels({ company: { whatsapp: "+971 50 555 1234" } });
    expect(ch.whatsapp?.href).toBe("https://wa.me/971505551234");
  });

  it("greys out everything that is missing", () => {
    const ch = buildContactChannels({});
    expect(Object.values(ch).every((v) => v === null)).toBe(true);
    expect(countReachableChannels(ch)).toBe(0);
  });

  it("does not count a LinkedIn search link as reachable", () => {
    const ch = buildContactChannels({ personName: "A B", company: { email: "a@b.co", website: "b.co" } });
    expect(countReachableChannels(ch)).toBe(2);
  });
});
