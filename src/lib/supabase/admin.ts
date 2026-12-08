import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isDemoMode, requireSupabaseConfig } from "@/lib/env";

function secretKey(): string | undefined {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || undefined;
}

/** True when the server can create users and reset passwords (secret key is set). */
export function hasAdminCredentials(): boolean {
  return !isDemoMode && Boolean(secretKey());
}

/**
 * Service-role client for trusted server jobs (collectors, AI pipeline, cron routes, team admin).
 * BYPASSES Row Level Security — never import this into client code or expose it to users,
 * and always check the caller's role before using it.
 */
export function createSupabaseAdminClient(): SupabaseClient {
  const { url } = requireSupabaseConfig();
  const secret = secretKey();
  if (!secret) throw new Error("SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not set");
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
