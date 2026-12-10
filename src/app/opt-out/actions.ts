"use server";

import { optOutKeyFor } from "@/lib/compliance/keys";
import { isDemoMode } from "@/lib/env";
import { log } from "@/lib/log";
import { verifyOptOut } from "@/lib/workspace/opt-out";
import { getPublicWorkspaceRepo } from "@/lib/workspace/server";

export type OptOutResult = { ok: true } | { ok: false; error: string };

const FALLBACK = "We couldn't record this right now. Please reply to our email with “unsubscribe” and we'll remove you by hand.";

/** Called from the public opt-out page. The signed token is the only input that is trusted. */
export async function confirmOptOut(token: string): Promise<OptOutResult> {
  const key = optOutKeyFor(isDemoMode ? "demo" : "live");
  const email = key ? verifyOptOut(String(token ?? "").slice(0, 600), key) : null;
  if (!email) return { ok: false, error: "This link isn't valid any more. Please reply to our email with “unsubscribe” instead." };
  const repo = getPublicWorkspaceRepo();
  if (!repo) return { ok: false, error: FALLBACK };
  try {
    await repo.optOut(email);
    return { ok: true };
  } catch (error) {
    log.error("compliance.opt_out_failed", { error: (error as Error).message });
    return { ok: false, error: FALLBACK };
  }
}
