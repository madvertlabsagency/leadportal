/**
 * Small, dependency-free helpers for Supabase configuration values, so common copy-paste
 * mistakes in environment variables are corrected or caught instead of failing silently.
 */

/** "https://x.supabase.co/rest/v1/" → "https://x.supabase.co" (the clients add the paths). */
export function normalizeSupabaseUrl(url: string): string {
  return url
    .trim()
    .replace(/\/(rest|auth|realtime|storage)\/v1\/?$/i, "")
    .replace(/\/+$/, "");
}

/** True for keys that are meant for browsers (publishable / legacy anon), i.e. NOT a secret key. */
export function isPublicKey(key: string): boolean {
  const k = key.trim();
  if (k.startsWith("sb_publishable_")) return true;
  const parts = k.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown };
    return payload.role === "anon";
  } catch {
    return false;
  }
}
