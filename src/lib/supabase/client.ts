"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseConfig } from "@/lib/env";

let browserClient: SupabaseClient | undefined;

/** Browser client: uses the publishable key + the signed-in user's session (RLS applies). */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (!browserClient) {
    const { url, key } = requireSupabaseConfig();
    browserClient = createBrowserClient(url, key);
  }
  return browserClient;
}
