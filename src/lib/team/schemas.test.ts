import { describe, expect, it } from "vitest";
import { addMemberSchema, generateTempPassword, passwordSchema, updateMemberSchema } from "./schemas";

describe("passwordSchema", () => {
  it("accepts 8+ characters with letters and a number", () => {
    expect(passwordSchema.safeParse("Harbor-Light-42").success).toBe(true);
  });
  it.each([
    ["short1", "at least 8"],
    ["onlyletters", "number"],
    ["12345678", "letters"],
    ["a1".repeat(40), "72"],
  ])("rejects %s", (value, hint) => {
    const result = passwordSchema.safeParse(value);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(hint);
  });
});

describe("generateTempPassword", () => {
  it("always produces a valid, readable password", () => {
    for (let i = 0; i < 200; i++) {
      const p = generateTempPassword();
      expect(p).toMatch(/^[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}$/);
      expect(p).not.toMatch(/[0O1lI]/);
      expect(passwordSchema.safeParse(p).success).toBe(true);
    }
  });
  it("is random", () => {
    expect(new Set(Array.from({ length: 50 }, () => generateTempPassword())).size).toBe(50);
  });
});

describe("addMemberSchema", () => {
  const base = { fullName: "  Sara Khan ", email: " Sara@Company.COM ", role: "sdr" as const };

  it("normalises the email and trims the name", () => {
    const parsed = addMemberSchema.parse({ ...base, method: "link" });
    expect(parsed.email).toBe("sara@company.com");
    expect(parsed.fullName).toBe("Sara Khan");
  });
  it("needs a valid password only when setting one", () => {
    expect(addMemberSchema.safeParse({ ...base, method: "link" }).success).toBe(true);
    const bad = addMemberSchema.safeParse({ ...base, method: "password", password: "short" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path).toEqual(["password"]);
    expect(addMemberSchema.safeParse({ ...base, method: "password", password: "Kp7w-Rt3m-Xa9q" }).success).toBe(true);
  });
  it("rejects unknown roles and bad emails", () => {
    expect(addMemberSchema.safeParse({ ...base, method: "link", role: "owner" }).success).toBe(false);
    expect(addMemberSchema.safeParse({ ...base, method: "link", email: "not-an-email" }).success).toBe(false);
  });
});

describe("updateMemberSchema", () => {
  const id = "00000000-0000-4000-8000-00000000000a";
  it("requires a change and a real member id", () => {
    expect(updateMemberSchema.safeParse({ id }).success).toBe(false);
    expect(updateMemberSchema.safeParse({ id: "x", role: "admin" }).success).toBe(false);
    expect(updateMemberSchema.safeParse({ id, isActive: false }).success).toBe(true);
  });
});
