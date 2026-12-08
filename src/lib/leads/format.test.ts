import { describe, expect, it } from "vitest";
import { countryFlag, countryName, initials, timeAgo } from "./format";

describe("format helpers", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  it("timeAgo", () => {
    expect(timeAgo("2026-12-08T11:59:40Z", now)).toBe("just now");
    expect(timeAgo("2026-12-08T11:55:00Z", now)).toBe("5m ago");
    expect(timeAgo("2026-12-08T09:00:00Z", now)).toBe("3h ago");
    expect(timeAgo("2026-12-06T12:00:00Z", now)).toBe("2d ago");
    expect(timeAgo("2026-11-20T12:00:00Z", now)).toBe("Nov 20");
    expect(timeAgo("2025-11-20T12:00:00Z", now)).toBe("Nov 20, 2025");
    expect(timeAgo("not a date", now)).toBe("");
  });
  it("countryFlag / countryName", () => {
    expect(countryFlag("US")).toBe("🇺🇸");
    expect(countryFlag("ae")).toBe("🇦🇪");
    expect(countryFlag("USA")).toBe("");
    expect(countryFlag(null)).toBe("");
    expect(countryName("AE")).toBe("United Arab Emirates");
  });
  it("initials", () => {
    expect(initials("Omar Al Mansoori")).toBe("OM");
    expect(initials("Acme")).toBe("A");
    expect(initials("")).toBe("?");
  });
});
