import { describe, expect, it } from "vitest";
import { buildAssignmentState, parseAssignmentSettings, pickOwner } from "./assignment";

const members = [
  { id: "a", role: "sdr", is_active: true },
  { id: "b", role: "sdr", is_active: true },
  { id: "c", role: "sdr", is_active: false },
  { id: "m", role: "manager", is_active: true },
];

describe("lead assignment", () => {
  it("is manual by default and with bad settings", () => {
    expect(parseAssignmentSettings(undefined).mode).toBe("manual");
    expect(parseAssignmentSettings({ mode: "weird" }).mode).toBe("manual");
    const state = buildAssignmentState(parseAssignmentSettings({ mode: "manual" }), members, []);
    expect(pickOwner(state, null)).toBeNull();
  });

  it("round-robins to the active SDR with the fewest open leads", () => {
    const state = buildAssignmentState(parseAssignmentSettings({ mode: "round_robin" }), members, ["a", "a", "b"]);
    expect(state.pool).toEqual(["a", "b"]);
    expect(pickOwner(state, null)).toBe("b");
    expect(pickOwner(state, null)).toBe("a");
    const picks = Array.from({ length: 4 }, () => pickOwner(state, null));
    expect(picks.filter((p) => p === "a").length).toBe(2);
  });

  it("limits an ICP's leads to the reps listed for it", () => {
    const state = buildAssignmentState(parseAssignmentSettings({ mode: "round_robin", by_icp: { solar: ["b", "c"] } }), members, []);
    expect(pickOwner(state, "solar")).toBe("b");
    expect(pickOwner(state, "solar")).toBe("b"); // c is inactive
    expect(pickOwner(state, "other")).toBe("a");
  });

  it("falls back to every active member when there are no SDRs", () => {
    const state = buildAssignmentState(parseAssignmentSettings({ mode: "round_robin" }), [{ id: "m", role: "manager", is_active: true }], []);
    expect(pickOwner(state, null)).toBe("m");
  });
});
