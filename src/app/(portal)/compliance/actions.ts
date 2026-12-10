"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { getCurrentMember, type CurrentMember } from "@/lib/auth";
import { optOutKeyFor } from "@/lib/compliance/keys";
import { log } from "@/lib/log";
import { appUrl } from "@/lib/notify/config";
import { RepoError } from "@/lib/outreach/repo";
import { firstIssue, type ActionResult } from "@/lib/outreach/schemas";
import { DNC_KINDS, normalizeDncValue, normalizeEmail, parseDncInput, SHARED_EMAIL_DOMAINS, detectDncKind, type DncKind } from "@/lib/workspace/dnc";
import { optOutLine, optOutUrl } from "@/lib/workspace/opt-out";
import type { DataLookup, EraseResult } from "@/lib/workspace/repo";
import { getWorkspaceRepo } from "@/lib/workspace/server";

const NOT_SIGNED_IN: ActionResult<never> = { ok: false, error: "Your session ended. Sign in again." };
const plural = (n: number, word: string) => `${n} ${n === 1 ? word : word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`}`;

async function guarded<T>(label: string, member: CurrentMember, run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof RepoError) return { ok: false, error: error.message };
    log.error(`compliance.${label}_failed`, { by: member.id, error: (error as Error).message });
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const addSchema = z.object({
  text: z.string().max(50_000, "Paste up to 500 entries at a time"),
  reason: z.string().trim().max(200, "Keep the reason under 200 characters").default(""),
});

export async function addDncEntries(input: { text: string; reason?: string }): Promise<ActionResult<{ added: number; hidden: number; invalid: string[] }>> {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  const { entries, invalid } = parseDncInput(parsed.data.text);
  const shared = entries.find((e) => e.kind === "domain" && SHARED_EMAIL_DOMAINS.has(e.value));
  if (shared) return { ok: false, error: `${shared.value} is shared by millions of people. Add their full email address instead.` };
  if (!entries.length) {
    return { ok: false, error: invalid.length ? `Couldn't read “${invalid[0]}”. Use an email, a website or a phone number with its country code.` : "Add an email, a website or a phone number." };
  }
  return guarded("dnc_add", member, async () => {
    const repo = await getWorkspaceRepo();
    const { added, hidden } = await repo.addDnc(entries, parsed.data.reason || null, member);
    refresh();
    const parts = [added ? `Added ${plural(added, "entry")}` : "Already on the list"];
    if (hidden) parts.push(`${plural(hidden, "lead")} hidden`);
    if (invalid.length) parts.push(`${invalid.length} skipped (not an email, website or phone)`);
    return { ok: true, message: `${parts.join(" · ")}.`, data: { added, hidden, invalid } };
  });
}

export async function removeDncEntry(id: string): Promise<ActionResult> {
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Only managers and admins can remove entries. Ask a manager." };
  return guarded("dnc_remove", member, async () => {
    const repo = await getWorkspaceRepo();
    const { removed, unhidden } = await repo.removeDnc(z.string().min(1).max(100).parse(id), member);
    refresh();
    if (!removed) return { ok: false, error: "That entry was already removed. Refresh the page." };
    return { ok: true, message: unhidden ? `Removed ${removed.value}. ${plural(unhidden, "lead")} visible again.` : `Removed ${removed.value}.` };
  });
}

function parseQuery(query: string): { kind: DncKind; value: string } | null {
  const kind = detectDncKind(query);
  const value = kind ? normalizeDncValue(kind, query) : null;
  return kind && value ? { kind, value } : null;
}

export async function lookupPersonalData(query: string): Promise<ActionResult<DataLookup>> {
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Only managers and admins handle data requests." };
  const target = parseQuery(String(query ?? "").slice(0, 300));
  if (!target) return { ok: false, error: "Enter an email address, a website or a phone number with its country code." };
  if (target.kind === "domain" && SHARED_EMAIL_DOMAINS.has(target.value)) return { ok: false, error: `Search for the full email address, not ${target.value}.` };
  return guarded("lookup", member, async () => {
    const repo = await getWorkspaceRepo();
    return { ok: true, data: await repo.lookup(target.kind, target.value, member) };
  });
}

const eraseSchema = z.object({ kind: z.enum(DNC_KINDS), value: z.string().min(3).max(300) });

export async function erasePersonalData(input: { kind: DncKind; value: string }): Promise<ActionResult<EraseResult>> {
  const parsed = eraseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Only managers and admins can erase personal data." };
  const value = normalizeDncValue(parsed.data.kind, parsed.data.value);
  if (!value) return { ok: false, error: "That doesn't look like a valid email, website or phone number." };
  if (parsed.data.kind === "domain" && SHARED_EMAIL_DOMAINS.has(value)) return { ok: false, error: `Erase the full email address, not ${value}.` };
  return guarded("erase", member, async () => {
    const repo = await getWorkspaceRepo();
    const result = await repo.erase(parsed.data.kind, value, member);
    refresh();
    return {
      ok: true,
      message: `Done: ${plural(result.contactsRemoved, "contact")} deleted, ${plural(result.leadsCleared, "lead")} cleared, and ${value} is blocked from coming back.`,
      data: result,
    };
  });
}

async function portalAddress(): Promise<string> {
  const configured = appUrl();
  if (configured) return configured;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function makeOptOutLink(email: string): Promise<ActionResult<{ url: string; line: string; email: string }>> {
  const member = await getCurrentMember();
  if (!member) return NOT_SIGNED_IN;
  const normalized = normalizeEmail(String(email ?? "").slice(0, 300));
  if (!normalized) return { ok: false, error: "Enter the email address you're writing to." };
  const repo = await getWorkspaceRepo();
  const key = optOutKeyFor(repo.mode);
  if (!key) return { ok: false, error: "Add SUPABASE_SECRET_KEY (or OPT_OUT_SECRET) in Vercel to make opt-out links." };
  const base = await portalAddress();
  if (!base) return { ok: false, error: "Add APP_URL in Vercel so opt-out links point to your portal." };
  const url = optOutUrl(base, normalized, key)!;
  return { ok: true, data: { url, line: optOutLine(url), email: normalized } };
}
