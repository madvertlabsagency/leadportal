import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { DemoOutreachRepo, DEMO_ME_ID } = await import("./outreach-store");
const { outsideOutreachSchema } = await import("@/lib/outreach/schemas");

const me = { id: DEMO_ME_ID, email: "demo@example.com", fullName: "Demo", role: "admin" as const, avatarUrl: null };
const DAY = 86_400_000;

function outside(extra: Record<string, unknown> = {}) {
  const data = outsideOutreachSchema.parse({
    personName: "Omar Saleh",
    personRole: "Founder",
    isDecisionMaker: true,
    companyName: "Saleh Smile Dental",
    companyWebsite: "salehsmile.example",
    platform: "linkedin",
    action: "connection_request",
    message: "Hi Omar, quick idea for new patient bookings.",
    ...extra,
  });
  return { ...data, companyDomain: "salehsmile.example", leadScore: 50, scoreTier: "warm" as const, scoreBreakdown: {}, channels: ["linkedin"] };
}

describe("demo outreach store", () => {
  beforeEach(() => {
    globalThis.__madvertDemoOutreach = undefined;
  });

  it("adds a lead for outreach done outside the portal and schedules the day-3 reminder", async () => {
    const repo = new DemoOutreachRepo();
    const before = Date.now();
    const result = repo.addOutsideOutreachSync(outside(), me);
    expect(result.step).toBe(1);
    const due = new Date(result.nextFollowUpAt!).getTime();
    expect(due - before).toBeGreaterThanOrEqual(3 * DAY - 1000);
    expect(due - before).toBeLessThanOrEqual(3 * DAY + 5000);

    const detail = await repo.leadDetail(result.leadId, me);
    expect(detail?.lead.status).toBe("contacted");
    expect(detail?.people[0]).toMatchObject({ name: "Omar Saleh", isDecisionMaker: true });
    expect(detail?.messages[0]).toMatchObject({ platform: "linkedin", loggedOutside: true });
    expect((await repo.tasks({ scope: "mine", includeDone: false }, me)).some((t) => t.leadId === result.leadId)).toBe(true);
  });

  it("re-uses the same company the second time and counts the follow-up", () => {
    const repo = new DemoOutreachRepo();
    const first = repo.addOutsideOutreachSync(outside(), me);
    const second = repo.addOutsideOutreachSync(outside({ platform: "email", action: "message" }), me);
    expect(second.leadId).toBe(first.leadId);
    expect(second.step).toBe(2);
  });

  it("closes the reminder when they reply and moves the lead forward", async () => {
    const repo = new DemoOutreachRepo();
    const { leadId } = repo.addOutsideOutreachSync(outside(), me);
    const result = repo.recordResponseSync({ leadId, outcome: "positive", platform: "linkedin", note: "Wants pricing" }, me);
    expect(result.status).toBe("replied");
    const tasks = await repo.tasks({ scope: "mine", includeDone: false }, me);
    expect(tasks.some((t) => t.leadId === leadId && t.status === "open")).toBe(false);
  });

  it("stops outreach after an opt-out", () => {
    const repo = new DemoOutreachRepo();
    const { leadId } = repo.addOutsideOutreachSync(outside(), me);
    repo.recordResponseSync({ leadId, outcome: "do_not_continue", optOut: true }, me);
    expect(() => repo.recordOutreachSync({ leadId, platform: "email" }, me)).toThrow(/not to be contacted/);
    expect(() => repo.addOutsideOutreachSync(outside(), me)).toThrow(/Do-Not-Contact/);
  });

  it("respects a custom follow-up gap and 'no reminder'", () => {
    const repo = new DemoOutreachRepo();
    const { leadId } = repo.addOutsideOutreachSync(outside({ followUpDays: 0 }), me);
    expect(repo.recordOutreachSync({ leadId, platform: "whatsapp", followUpDays: 0 }, me).nextFollowUpAt).toBeNull();
    const custom = repo.recordOutreachSync({ leadId, platform: "whatsapp", followUpDays: 5 }, me);
    expect(new Date(custom.nextFollowUpAt!).getTime() - Date.now()).toBeGreaterThan(4.9 * DAY);
  });
});
