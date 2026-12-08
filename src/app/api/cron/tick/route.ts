import { timingSafeEqual } from "node:crypto";
import { isDemoMode } from "@/lib/env";
import { log } from "@/lib/log";
import { runTick } from "@/lib/pipeline/tick";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";

/**
 * Called every few minutes by Supabase pg_cron (via pg_net) with `Authorization: Bearer <token>`.
 * The token lives in Supabase Vault and is checked by the database (verify_cron_token);
 * an optional CRON_SECRET env var is accepted too (e.g. for Vercel Cron or a manual curl).
 */
export const maxDuration = 60;

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S{32,512})$/i.exec(header.trim());
  return match ? match[1] : null;
}

function matchesEnvSecret(token: string): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function authorized(token: string | null): Promise<boolean> {
  if (!token) return false;
  if (matchesEnvSecret(token)) return true;
  const { data, error } = await createSupabaseAdminClient().rpc("verify_cron_token", { p_token: token });
  if (error) {
    log.error("cron.verify_failed", { error: error.message });
    return false;
  }
  return data === true;
}

async function handle(request: Request) {
  if (isDemoMode || !hasAdminCredentials()) {
    return Response.json({ ok: false, error: "Collection needs Supabase and SUPABASE_SECRET_KEY configured." }, { status: 503 });
  }
  if (!(await authorized(bearer(request)))) {
    log.warn("cron.unauthorized", { ua: request.headers.get("user-agent")?.slice(0, 80) ?? null });
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const trigger = request.headers.get("user-agent")?.startsWith("pg_net") ? "pg_cron" : "http";
    const summary = await runTick({ trigger, budgetMs: 50_000 });
    return Response.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error("cron.tick_failed", { error: message });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

export const POST = handle;
export const GET = handle;
