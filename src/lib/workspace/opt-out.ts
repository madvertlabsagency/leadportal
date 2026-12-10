import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizeEmail } from "./dnc";

/**
 * Opt-out links for cold emails. The link carries the recipient's email and a signature, so
 * only the address we wrote to can be opted out with it, and nobody can forge links for others.
 * Signing key: OPT_OUT_SECRET, or one derived from the Supabase secret key.
 */

type Env = Record<string, string | undefined>;

export function optOutKey(env: Env = process.env): Buffer | null {
  const base = env.OPT_OUT_SECRET?.trim() || env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base) return null;
  return createHmac("sha256", base).update("madvert-opt-out-v1").digest();
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

function signature(email: string, key: Buffer): string {
  return createHmac("sha256", key).update(email).digest().subarray(0, 16).toString("base64url");
}

/** "<base64url(email)>.<signature>" or null when the email isn't valid. */
export function signOptOut(rawEmail: string, key: Buffer): string | null {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  return `${b64(email)}.${signature(email, key)}`;
}

/** The email a token was made for, or null if it was changed or made with another key. */
export function verifyOptOut(token: string, key: Buffer): string | null {
  const match = /^([A-Za-z0-9_-]{4,400})\.([A-Za-z0-9_-]{16,40})$/.exec(token.trim());
  if (!match) return null;
  let email: string | null;
  try {
    email = normalizeEmail(Buffer.from(match[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!email) return null;
  const expected = Buffer.from(signature(email, key));
  const given = Buffer.from(match[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? email : null;
}

export function optOutUrl(appUrl: string, email: string, key: Buffer): string | null {
  const token = signOptOut(email, key);
  return token ? `${appUrl.replace(/\/$/, "")}/opt-out/${token}` : null;
}

/** The line to paste at the end of a cold email. */
export function optOutLine(url: string): string {
  return `Not interested? One click and we won't email you again: ${url}`;
}
