import { describe, expect, it } from "vitest";
import { DEFAULT_LEAD_QUERY, PRESET_VIEWS, dayRange, isFiltered, leadQueryToSearch, parseLeadQuery } from "./lead-query";

describe("lead table query", () => {
  it("round-trips through the URL", () => {
    const query = parseLeadQuery(
      new URLSearchParams("q=dental&tier=hot&status=new,contacted&owner=me&has=email,phone&outcome=positive&followUp=due&country=ae&sort=score&page=2"),
    );
    expect(query).toMatchObject({
      q: "dental",
      tier: "hot",
      status: ["new", "contacted"],
      owner: "me",
      has: ["email", "phone"],
      outcome: "positive",
      followUp: "due",
      country: "AE",
      sort: "score",
      page: 2,
    });
    expect(parseLeadQuery(new URLSearchParams(leadQueryToSearch(query)))).toEqual(query);
  });

  it("drops unknown or unsafe values", () => {
    const query = parseLeadQuery({ status: "new,hacked", owner: "x'; drop", tier: "boiling", page: "-3", from: "yesterday", icp: "a b" });
    expect(query.status).toEqual(["new"]);
    expect(query.owner).toBe("all");
    expect(query.tier).toBeNull();
    expect(query.page).toBe(1);
    expect(query.from).toBeNull();
    expect(query.icp).toBeNull();
  });

  it("leaves defaults out of the URL and knows when the table is filtered", () => {
    expect(leadQueryToSearch(DEFAULT_LEAD_QUERY)).toBe("");
    expect(isFiltered(DEFAULT_LEAD_QUERY)).toBe(false);
    expect(isFiltered({ ...DEFAULT_LEAD_QUERY, sort: "score" })).toBe(false);
    expect(isFiltered({ ...DEFAULT_LEAD_QUERY, origin: "outreach" })).toBe(true);
  });

  it("has a preset for people pitched outside the portal", () => {
    expect(PRESET_VIEWS.find((v) => v.query.origin === "outreach")).toBeTruthy();
  });

  it("turns a date range into an inclusive UTC window", () => {
    expect(dayRange("2026-12-01", "2026-12-02")).toEqual({ gte: "2026-12-01T00:00:00.000Z", lt: "2026-12-03T00:00:00.000Z" });
  });
});
