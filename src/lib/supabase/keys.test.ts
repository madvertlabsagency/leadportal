import { describe, expect, it } from "vitest";
import { isPublicKey, normalizeSupabaseUrl } from "./keys";

const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}.sig`;

describe("normalizeSupabaseUrl", () => {
  it.each([
    ["https://abcdefghijklmnopqrst.supabase.co", "https://abcdefghijklmnopqrst.supabase.co"],
    ["https://abcdefghijklmnopqrst.supabase.co/", "https://abcdefghijklmnopqrst.supabase.co"],
    ["https://abcdefghijklmnopqrst.supabase.co/rest/v1/", "https://abcdefghijklmnopqrst.supabase.co"],
    [" https://abcdefghijklmnopqrst.supabase.co/auth/v1 ", "https://abcdefghijklmnopqrst.supabase.co"],
  ])("%s", (input, expected) => expect(normalizeSupabaseUrl(input)).toBe(expected));
});

describe("isPublicKey", () => {
  it("recognises publishable and anon keys", () => {
    expect(isPublicKey("sb_publishable_abc123")).toBe(true);
    expect(isPublicKey(jwt({ role: "anon", iss: "supabase" }))).toBe(true);
  });
  it("does not flag secret or service-role keys", () => {
    expect(isPublicKey("sb_secret_abc123")).toBe(false);
    expect(isPublicKey(jwt({ role: "service_role", iss: "supabase" }))).toBe(false);
    expect(isPublicKey("not-a-key")).toBe(false);
  });
});
