import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhone } from "@/lib/leads/channels";
import { log } from "@/lib/log";

/** True when a domain, email (or its domain) or phone is on the Do-Not-Contact list. */
export async function isDoNotContact(
  db: SupabaseClient,
  input: { domains?: (string | null | undefined)[]; emails?: (string | null | undefined)[]; phones?: (string | null | undefined)[] },
): Promise<boolean> {
  const checks = new Set<string>();
  const quote = (v: string) => `"${v.replace(/["\\]/g, "")}"`;
  for (const domain of input.domains ?? []) if (domain) checks.add(`and(kind.eq.domain,value.eq.${quote(domain.toLowerCase())})`);
  for (const email of input.emails ?? []) {
    if (!email) continue;
    checks.add(`and(kind.eq.email,value.eq.${quote(email.toLowerCase())})`);
    const domain = email.split("@")[1];
    if (domain) checks.add(`and(kind.eq.domain,value.eq.${quote(domain.toLowerCase())})`);
  }
  for (const phone of input.phones ?? []) {
    const digits = normalizePhone(phone)?.replace(/\D/g, "");
    if (digits) checks.add(`and(kind.eq.phone,value.eq.${quote(digits)})`);
  }
  if (checks.size === 0) return false;
  const { data, error } = await db.from("dnc_list").select("id").or([...checks].join(",")).limit(1);
  if (error) {
    log.warn("pipeline.dnc_check_failed", { error: error.message });
    return false;
  }
  return (data ?? []).length > 0;
}
