import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseConfig } from "@/lib/env";

/**
 * Service-role client for trusted server jobs (collectors, AI pipeline, cron routes).
 * BYPASSES Row Level Security — never import this into client code or expose it to users.
 */
export function createSupabaseAdminClient(): SupabaseClient {
  const { url } = requireSupabaseConfig();
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not set");
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
