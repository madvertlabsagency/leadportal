"use server";

import { refresh } from "next/cache";
import { getCurrentMember, type CurrentMember } from "@/lib/auth";
import { domainOf } from "@/lib/pipeline/classification-parse";
import { buildContactChannels, countReachableChannels } from "@/lib/leads/channels";
import { scoreLead } from "@/lib/leads/scoring";
import { log } from "@/lib/log";
import {
  OutreachAiError,
  generateDraftsWithAi,
  outreachAiStatus,
  recordAiUsage,
  reviewMessageWithAi,
} from "@/lib/outreach/ai";
import { OUTCOME_INFO, PLATFORM_LABELS, stepLabel } from "@/lib/outreach/constants";
import { rulesDrafts } from "@/lib/outreach/drafts-rules";
import { RepoError } from "@/lib/outreach/repo";
import { fillTemplate, reviewWithRules } from "@/lib/outreach/review-rules";
import {
  addPersonSchema,
  assignSchema,
  bulkSchema,
  createTaskSchema,
  firstIssue,
  generateDraftsSchema,
  idSchema,
  lockSchema,
  logOutreachSchema,
  moveLeadSchema,
  noteSchema,
  outsideOutreachSchema,
  recordResponseSchema,
  reviewMessageSchema,
  saveDraftSchema,
  savedViewSchema,
  templateSchema,
  updateTaskSchema,
  type ActionResult,
  type AddPersonInput,
  type CreateTaskInput,
  type LogOutreachInput,
  type OutsideOutreachInput,
  type RecordResponseInput,
  type ReviewMessageInput,
  type TemplateInput,
} from "@/lib/outreach/schemas";
import { getOutreachRepo } from "@/lib/outreach/server";
import { syncLeadsToSheets } from "@/lib/sheets/sync";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { isDemoMode } from "@/lib/env";
import type { DraftItem, MessageReview } from "@/lib/outreach/types";
import { STATUS_LABELS } from "@/lib/leads/format";
import type { LeadStatus } from "@/lib/leads/types";

const NOT_SIGNED_IN: ActionResult<never> = { ok: false, error: "Your session ended. Sign in again." };

async function me(): Promise<CurrentMember | null> {
  return getCurrentMember();
}

/** Runs a write, turning permission/lock/DNC errors into a message and logging the rest. */
async function run<T>(event: string, fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof RepoError) return { ok: false, error: error.message };
    log.error(event, { message: (error as Error).message });
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

function followUpText(nextFollowUpAt: string | null): string {
  if (!nextFollowUpAt) return "No reminder set.";
  const date = new Date(nextFollowUpAt);
  return `Follow-up reminder: ${date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}.`;
}

// ---------------------------------------------------------------------------
// Outreach + responses
// ---------------------------------------------------------------------------
export async function logOutreach(input: LogOutreachInput): Promise<ActionResult<{ step: number; nextFollowUpAt: string | null }>> {
  const parsed = logOutreachSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("outreach.log_failed", async () => {
    const repo = await getOutreachRepo();
    const result = await repo.recordOutreach(parsed.data, member);
    log.info("outreach.logged", { by: member.id, lead: parsed.data.leadId, platform: parsed.data.platform, step: result.step });
    refresh();
    return {
      ok: true,
      message: `${stepLabel(result.step)} on ${PLATFORM_LABELS[parsed.data.platform]} logged. ${followUpText(result.nextFollowUpAt)}`,
      data: { step: result.step, nextFollowUpAt: result.nextFollowUpAt },
    };
  });
}

export async function recordResponse(input: RecordResponseInput): Promise<ActionResult<{ status: LeadStatus }>> {
  const parsed = recordResponseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("outreach.response_failed", async () => {
    const repo = await getOutreachRepo();
    const result = await repo.recordResponse(parsed.data, member);
    log.info("outreach.response", { by: member.id, lead: parsed.data.leadId, outcome: parsed.data.outcome, opt_out: parsed.data.optOut ?? false });
    refresh();
    const info = OUTCOME_INFO[parsed.data.outcome];
    return {
      ok: true,
      message: parsed.data.optOut
        ? "Saved. They're on the Do-Not-Contact list and hidden from the team."
        : `Saved as “${info.label}”. Lead is now ${STATUS_LABELS[result.status]}. ${result.nextFollowUpAt ? followUpText(result.nextFollowUpAt) : "Follow-ups stopped."}`,
      data: { status: result.status },
    };
  });
}

export async function moveLead(input: { leadId: string; status: string }): Promise<ActionResult> {
  const parsed = moveLeadSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.move_failed", async () => {
    const repo = await getOutreachRepo();
    await repo.moveLead(parsed.data.leadId, parsed.data.status, member);
    refresh();
    return { ok: true, message: `Moved to ${STATUS_LABELS[parsed.data.status]}.` };
  });
}

export async function addOutsideOutreach(input: OutsideOutreachInput): Promise<ActionResult<{ leadId: string; createdLead: boolean }>> {
  const parsed = outsideOutreachSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  const d = parsed.data;
  return run("outreach.outside_failed", async () => {
    // A starting score for a lead the team chose itself: no public signal, so intent is neutral (50).
    const channels = buildContactChannels({
      company: { website: d.companyWebsite ?? null },
      contact: {
        email: d.email ?? null,
        email_status: d.email ? "provided" : null,
        phone: d.phone ?? null,
        linkedin_url: d.linkedinUrl ?? null,
        linkedin_confidence: d.linkedinUrl ? "exact" : null,
      },
      personName: d.personName,
      companyName: d.companyName,
    });
    const breakdown = scoreLead({
      intentScore: 50,
      postedAt: new Date(),
      country: d.country ?? null,
      icpCountries: [],
      reachableChannels: countReachableChannels(channels),
    });
    const found = Object.entries(channels)
      .filter(([key, value]) => value !== null && key !== "post")
      .map(([key]) => key);
    const repo = await getOutreachRepo();
    const result = await repo.addOutsideOutreach(
      {
        ...d,
        companyDomain: domainOf(d.companyWebsite ?? null),
        leadScore: breakdown.score,
        scoreTier: breakdown.tier,
        scoreBreakdown: { ...breakdown, origin: "outreach" },
        channels: found,
      },
      member,
    );
    log.info("outreach.outside_logged", { by: member.id, lead: result.leadId, created: result.createdLead, platform: d.platform });
    refresh();
    return {
      ok: true,
      message: result.createdLead
        ? `${d.personName} (${d.companyName}) added and outreach logged. ${followUpText(result.nextFollowUpAt)}`
        : `${d.companyName} was already in the portal: outreach added to its lead. ${followUpText(result.nextFollowUpAt)}`,
      data: { leadId: result.leadId, createdLead: result.createdLead ?? false },
    };
  });
}

// ---------------------------------------------------------------------------
// Lead housekeeping
// ---------------------------------------------------------------------------
export async function addNote(input: { leadId: string; text: string }): Promise<ActionResult> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.note_failed", async () => {
    await (await getOutreachRepo()).addNote(parsed.data.leadId, parsed.data.text, member);
    refresh();
    return { ok: true, message: "Note added." };
  });
}

export async function assignLead(input: { leadId: string; ownerId: string | null }): Promise<ActionResult> {
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.assign_failed", async () => {
    const repo = await getOutreachRepo();
    const n = await repo.assign([parsed.data.leadId], parsed.data.ownerId, member);
    refresh();
    if (n === 0) return { ok: false, error: "Couldn't change the owner. The lead may belong to someone else." };
    const team = await repo.team();
    const name = team.find((m) => m.id === parsed.data.ownerId)?.name;
    return { ok: true, message: parsed.data.ownerId ? `Assigned to ${parsed.data.ownerId === member.id ? "you" : (name ?? "them")}.` : "Lead released." };
  });
}

export async function bulkUpdateLeads(input: { leadIds: string[]; ownerId?: string | null; status?: string }): Promise<ActionResult> {
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.bulk_failed", async () => {
    const repo = await getOutreachRepo();
    const { leadIds, ownerId, status } = parsed.data;
    let changed = 0;
    if (ownerId !== undefined) changed = await repo.assign(leadIds, ownerId, member);
    if (status) changed = await repo.bulkStatus(leadIds, status, member);
    refresh();
    return { ok: true, message: `Updated ${changed} of ${leadIds.length} lead${leadIds.length === 1 ? "" : "s"}.` };
  });
}

export async function lockLead(input: { leadId: string; minutes: number }): Promise<ActionResult> {
  const parsed = lockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.lock_failed", async () => {
    const until = await (await getOutreachRepo()).lock(parsed.data.leadId, parsed.data.minutes, member);
    refresh();
    return {
      ok: true,
      message: until
        ? `Locked for you until ${new Date(until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}. Nobody else can work it until then.`
        : "Lock released.",
    };
  });
}

export async function addPerson(input: AddPersonInput): Promise<ActionResult> {
  const parsed = addPersonSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.add_person_failed", async () => {
    await (await getOutreachRepo()).addPerson(parsed.data, member);
    refresh();
    return { ok: true, message: `${parsed.data.name} added.` };
  });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------
export async function createTask(input: CreateTaskInput): Promise<ActionResult> {
  const parsed = createTaskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("tasks.create_failed", async () => {
    await (await getOutreachRepo()).createTask(parsed.data, member);
    refresh();
    return { ok: true, message: "Task added." };
  });
}

export async function updateTask(input: { id: string; status?: string; snoozeDays?: number }): Promise<ActionResult> {
  const parsed = updateTaskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("tasks.update_failed", async () => {
    await (await getOutreachRepo()).updateTask(parsed.data, member);
    refresh();
    const message = parsed.data.snoozeDays
      ? `Snoozed for ${parsed.data.snoozeDays} day${parsed.data.snoozeDays === 1 ? "" : "s"}.`
      : parsed.data.status === "done"
        ? "Done. Nice work!"
        : parsed.data.status === "skipped"
          ? "Skipped."
          : "Task re-opened.";
    return { ok: true, message };
  });
}

// ---------------------------------------------------------------------------
// Templates, message checks and drafts
// ---------------------------------------------------------------------------
export async function saveTemplate(input: TemplateInput): Promise<ActionResult<{ id: string }>> {
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("templates.save_failed", async () => {
    const id = await (await getOutreachRepo()).saveTemplate({ ...parsed.data, icpId: parsed.data.icpId ?? null }, member);
    refresh();
    return { ok: true, message: parsed.data.id ? "Template updated." : "Template saved.", data: { id } };
  });
}

export async function deleteTemplate(input: { id: string }): Promise<ActionResult> {
  const parsed = idSchema.safeParse(input.id);
  if (!parsed.success) return { ok: false, error: "Invalid template" };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("templates.delete_failed", async () => {
    await (await getOutreachRepo()).deleteTemplate(parsed.data, member);
    refresh();
    return { ok: true, message: "Template deleted." };
  });
}

/**
 * Scores a message or template 0–100 against the business it is for. AI (draft model) when
 * available and within budget, otherwise the built-in rules. Saves the result on a template.
 */
export async function reviewMessage(input: ReviewMessageInput): Promise<ActionResult<MessageReview>> {
  const parsed = reviewMessageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  const d = parsed.data;
  return run("outreach.review_failed", async () => {
    const repo = await getOutreachRepo();
    const [brief, icps] = await Promise.all([d.leadId ? repo.leadBrief(d.leadId) : Promise.resolve(null), repo.icps()]);
    const icpId = d.icpId ?? brief?.icpId ?? null;
    const icp = icps.find((i) => i.id === icpId) ?? null;
    const isTemplate = Boolean(d.templateId) || (!d.leadId && /\{\s*\w+\s*\}/.test(d.message));
    const ctx = {
      platform: d.platform,
      step: d.step,
      subject: d.subject ?? null,
      companyName: brief?.companyName ?? null,
      personName: brief?.personName ?? null,
      icpName: icp?.name ?? brief?.icpName ?? null,
      signal: [brief?.summary, brief?.evidenceQuote].filter(Boolean).join(" ") || null,
    };

    let review: MessageReview = reviewWithRules(d.message, ctx);
    const status = await outreachAiStatus();
    let note = status.available ? null : status.reason;
    if (status.available) {
      try {
        const ai = await reviewMessageWithAi({
          message: d.message,
          ctx,
          brief,
          icp: icp ? { name: icp.name, description: brief?.icpDescription ?? null } : null,
          status,
          isTemplate,
        });
        review = ai.review;
        await recordAiUsage(ai.usage, member.id);
      } catch (error) {
        if (error instanceof OutreachAiError) {
          if (error.usage) await recordAiUsage(error.usage, member.id);
          note = error.message;
        } else {
          throw error;
        }
      }
    }
    if (d.templateId) {
      await repo.saveTemplateReview(d.templateId, review, member);
      refresh();
    }
    log.info("outreach.reviewed", { by: member.id, mode: review.mode, score: review.score, template: d.templateId ?? null });
    return { ok: true, message: note ?? undefined, data: review };
  });
}

export async function generateDrafts(input: { leadId: string; tone?: string }): Promise<ActionResult<{ mode: "ai" | "rules" }>> {
  const parsed = generateDraftsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("outreach.drafts_failed", async () => {
    const repo = await getOutreachRepo();
    const brief = await repo.leadBrief(parsed.data.leadId);
    if (!brief) return { ok: false, error: "Lead not found." };
    const status = await outreachAiStatus();
    let note: string | null = status.available ? null : status.reason;
    let drafts = rulesDrafts(
      {
        personName: brief.personName,
        companyName: brief.companyName,
        icpName: brief.icpName,
        intentType: brief.intentType,
        summary: brief.summary,
        city: brief.city,
        brandName: status.brandName,
      },
      parsed.data.tone,
    );
    let model: string | null = null;
    if (status.available) {
      try {
        const ai = await generateDraftsWithAi({ brief, tone: parsed.data.tone, status });
        drafts = ai.drafts;
        model = status.model;
        await recordAiUsage(ai.usage, member.id);
      } catch (error) {
        if (error instanceof OutreachAiError) {
          if (error.usage) await recordAiUsage(error.usage, member.id);
          note = error.message;
        } else {
          throw error;
        }
      }
    }
    await repo.saveDrafts(brief.id, drafts, parsed.data.tone, model, member);
    log.info("outreach.drafts_generated", { by: member.id, lead: brief.id, mode: model ? "ai" : "rules" });
    refresh();
    return {
      ok: true,
      message: note ?? (model ? "Fresh AI drafts ready. Edit anything before you send." : "Drafts ready."),
      data: { mode: model ? "ai" : "rules" },
    };
  });
}

export async function saveDraft(input: { id: string; subject?: string; body: string }): Promise<ActionResult<Pick<DraftItem, "id">>> {
  const parsed = saveDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("outreach.draft_save_failed", async () => {
    await (await getOutreachRepo()).updateDraft(parsed.data.id, parsed.data.subject ?? null, parsed.data.body, member);
    refresh();
    return { ok: true, message: "Draft saved.", data: { id: parsed.data.id } };
  });
}

/** Fills a template for a lead (placeholders → their name, company, problem). */
export async function fillTemplateForLead(input: { leadId: string; templateId: string }): Promise<ActionResult<{ subject: string | null; body: string }>> {
  const leadId = idSchema.safeParse(input.leadId);
  const templateId = idSchema.safeParse(input.templateId);
  if (!leadId.success || !templateId.success) return { ok: false, error: "Invalid request" };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("templates.fill_failed", async () => {
    const repo = await getOutreachRepo();
    const [brief, templates] = await Promise.all([repo.leadBrief(leadId.data), repo.templates(member)]);
    const template = templates.find((t) => t.id === templateId.data);
    if (!template) return { ok: false, error: "Template not found." };
    const facts = {
      personName: brief?.personName,
      companyName: brief?.companyName,
      problem: brief?.summary,
      city: brief?.city,
      role: brief?.personRole,
    };
    return {
      ok: true,
      data: { subject: template.subject ? fillTemplate(template.subject, facts) : null, body: fillTemplate(template.body, facts) },
    };
  });
}

// ---------------------------------------------------------------------------
// Saved views (Leads table)
// ---------------------------------------------------------------------------
export async function saveView(input: { name: string; query: string }): Promise<ActionResult> {
  const parsed = savedViewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.view_save_failed", async () => {
    const repo = await getOutreachRepo();
    const prefs = await repo.preferences(member);
    const views = (prefs.savedViews ?? []).filter((v) => v.name.toLowerCase() !== parsed.data.name.toLowerCase());
    await repo.savePreferences({ savedViews: [{ name: parsed.data.name, query: parsed.data.query }, ...views].slice(0, 20) }, member);
    refresh();
    return { ok: true, message: `View “${parsed.data.name}” saved.` };
  });
}

export async function deleteView(input: { name: string }): Promise<ActionResult> {
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  return run("leads.view_delete_failed", async () => {
    const repo = await getOutreachRepo();
    const prefs = await repo.preferences(member);
    await repo.savePreferences({ savedViews: (prefs.savedViews ?? []).filter((v) => v.name !== input.name) }, member);
    refresh();
    return { ok: true, message: "View removed." };
  });
}

// ---------------------------------------------------------------------------
// Google Sheets mirror
// ---------------------------------------------------------------------------
export async function syncSheetsNow(): Promise<ActionResult<{ rows: number }>> {
  const member = await me();
  if (!member) return NOT_SIGNED_IN;
  if (member.role === "sdr") return { ok: false, error: "Ask an admin or manager to sync the sheet." };
  if (isDemoMode) return { ok: false, error: "Demo mode has no Google Sheet. Add the Google keys in Vercel to turn the mirror on." };
  if (!hasAdminCredentials()) return { ok: false, error: "The server key (SUPABASE_SECRET_KEY) is missing, so the sheet can't be filled." };
  return run("sheets.sync_now_failed", async () => {
    const result = await syncLeadsToSheets(createSupabaseAdminClient(), { trigger: `manual:${member.id}`, force: true });
    refresh();
    if (result.status === "not_configured") return { ok: false, error: result.problem ?? "Google Sheets isn't set up yet. See the README, section 11." };
    if (result.status === "error") return { ok: false, error: result.error };
    if (result.status === "skipped") return { ok: true, message: "The sheet was just synced." };
    return { ok: true, message: `Synced ${result.rows} lead${result.rows === 1 ? "" : "s"} to Google Sheets.`, data: { rows: result.rows } };
  });
}
