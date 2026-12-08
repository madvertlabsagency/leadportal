import { z } from "zod";
import { normalizeSupabaseUrl } from "./supabase/keys";

/**
 * Public (browser-safe) configuration. NEXT_PUBLIC_* values are inlined at build time,
 * so each one must be referenced literally here.
 *
 * Demo mode: when Supabase is not configured (or NEXT_PUBLIC_DEMO_MODE=true) the portal
 * runs on generated sample data with simulated realtime, so the UI can be previewed
 * and end-to-end tested without any accounts.
 */
const publicEnvSchema = z.object({
  supabaseUrl: z.url().optional(),
  supabaseKey: z.string().min(20).optional(),
  forceDemo: z.boolean(),
});

const parsed = publicEnvSchema.safeParse({
  // Tolerates a pasted ".../rest/v1/" suffix or trailing slash.
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ? normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL) : undefined,
  supabaseKey:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
  forceDemo: process.env.NEXT_PUBLIC_DEMO_MODE === "true",
});

if (!parsed.success) {
  // Fail loudly with a readable message instead of a cryptic runtime error later.
  throw new Error(`Invalid public environment variables:\n${z.prettifyError(parsed.error)}`);
}

export const publicEnv = parsed.data;

export const isDemoMode = publicEnv.forceDemo || !publicEnv.supabaseUrl || !publicEnv.supabaseKey;

export function requireSupabaseConfig(): { url: string; key: string } {
  if (!publicEnv.supabaseUrl || !publicEnv.supabaseKey) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see README).",
    );
  }
  return { url: publicEnv.supabaseUrl, key: publicEnv.supabaseKey };
}
