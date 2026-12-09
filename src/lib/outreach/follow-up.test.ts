import { describe, expect, it } from "vitest";
import { dueLabel, isLastCheck, nextFollowUpDue, statusAfterOutcome } from "./follow-up";

const DAY = 86_400_000;
const first = new Date("2026-12-01T10:00:00Z");
const at = (days: number) => new Date(first.getTime() + days * DAY);

describe("follow-up schedule (day 3 and day 7)", () => {
  const days = [3, 7];

  it("reminds 3 days after the first message", () => {
    expect(nextFollowUpDue(first, first, 1, days)).toEqual(at(3));
  });

  it("reminds on day 7 after follow-up 1, but never sooner than the usual gap", () => {
    expect(nextFollowUpDue(first, at(3), 2, days)).toEqual(at(7));
    // Follow-up 1 sent late (day 6): next reminder is 4 days later, not tomorrow.
    expect(nextFollowUpDue(first, at(6), 2, days)).toEqual(at(10));
  });

  it("adds one last check after the final follow-up, then stops", () => {
    expect(nextFollowUpDue(first, at(7), 3, days)).toEqual(at(11));
    expect(isLastCheck(3, days)).toBe(true);
    expect(nextFollowUpDue(first, at(11), 4, days)).toBeNull();
  });

  it("supports a single-step schedule and none at all", () => {
    expect(nextFollowUpDue(first, first, 1, [2])).toEqual(at(2));
    expect(nextFollowUpDue(first, at(2), 2, [2])).toEqual(at(4));
    expect(nextFollowUpDue(first, first, 1, [])).toBeNull();
  });
});

describe("statusAfterOutcome", () => {
  it("moves good news forward only", () => {
    expect(statusAfterOutcome("contacted", "positive")).toBe("replied");
    expect(statusAfterOutcome("proposal", "positive")).toBe("proposal");
    expect(statusAfterOutcome("contacted", "meeting")).toBe("meeting_booked");
    expect(statusAfterOutcome("won", "not_interested")).toBe("won");
  });

  it("closes the lead for no / stop / no response", () => {
    expect(statusAfterOutcome("contacted", "not_interested")).toBe("lost");
    expect(statusAfterOutcome("replied", "do_not_continue")).toBe("not_a_fit");
    expect(statusAfterOutcome("contacted", "no_response")).toBe("lost");
  });

  it("sends wrong-person leads back to research", () => {
    expect(statusAfterOutcome("contacted", "wrong_contact")).toBe("researching");
    expect(statusAfterOutcome("proposal", "wrong_contact")).toBe("proposal");
  });
});

describe("dueLabel", () => {
  const now = new Date(2026, 11, 9, 12, 0);
  it("describes due dates in plain words", () => {
    expect(dueLabel(new Date(2026, 11, 9, 9, 0), now)).toMatchObject({ text: "due now", overdue: true, today: true });
    expect(dueLabel(new Date(2026, 11, 9, 18, 0), now)).toMatchObject({ text: "today", overdue: false });
    expect(dueLabel(new Date(2026, 11, 10, 9, 0), now).text).toBe("tomorrow");
    expect(dueLabel(new Date(2026, 11, 7, 9, 0), now)).toMatchObject({ text: "2 days overdue", overdue: true });
    expect(dueLabel(new Date(2026, 11, 12, 9, 0), now).text).toBe("in 3 days");
  });
});
