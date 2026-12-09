import { z } from "zod";
import { linkedinProfileUrl } from "@/lib/enrich/people";
import { leadStatusSchema } from "@/lib/leads/types";
import { outcomeSchema, outreachActionSchema, platformSchema } from "./constants";

/** Every server action returns this; `data` carries ids the UI needs next. */
export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form";
}

/** Lead/contact ids are UUIDs live and "demo-…" strings in demo mode. */
export const idSchema = z.string().trim().min(1, "Missing id").max(64).regex(/^[A-Za-z0-9-]+$/, "Invalid id");

const optionalText = (max: number, message?: string) =>
  z
    .string()
    .trim()
    .max(max, message ?? `Keep it under ${max} characters`)
    .optional()
    .transform((v) => (v ? v : undefined));

/** "2026-12-09", "2026-12-09T10:30" (datetime-local) or a full ISO time. */
const sentAtSchema = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00` : v);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Pick a valid date" });
      return z.NEVER;
    }
    if (date.getTime() > Date.now() + 3_600_000) {
      ctx.addIssue({ code: "custom", message: "The sent date can't be in the future" });
      return z.NEVER;
    }
    if (date.getTime() < Date.now() - 365 * 86_400_000) {
      ctx.addIssue({ code: "custom", message: "The sent date is more than a year ago" });
      return z.NEVER;
    }
    return date.toISOString();
  });

/** null/undefined = the team's follow-up schedule, 0 = no reminder, N = remind me in N days. */
const followUpDaysSchema = z.coerce.number().int().min(0).max(365).nullable().optional();

export const linkedinUrlSchema = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    const profile = linkedinProfileUrl(withScheme);
    if (profile) return profile;
    try {
      const url = new URL(withScheme);
      const host = url.hostname.toLowerCase();
      if ((host === "linkedin.com" || host.endsWith(".linkedin.com")) && /^\/company\//i.test(url.pathname)) {
        return `https://www.linkedin.com${url.pathname.replace(/\/+$/, "")}`;
      }
    } catch {
      /* fall through */
    }
    ctx.addIssue({ code: "custom", message: "Paste a LinkedIn profile link like linkedin.com/in/name" });
    return z.NEVER;
  });

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    if (!z.email().safeParse(v).success) {
      ctx.addIssue({ code: "custom", message: "Enter a valid email" });
      return z.NEVER;
    }
    return v;
  });

const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    if (v.replace(/\D/g, "").length < 7) {
      ctx.addIssue({ code: "custom", message: "Enter the full number with country code" });
      return z.NEVER;
    }
    return v;
  });

const websiteSchema = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    try {
      const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
      if (!url.hostname.includes(".")) throw new Error("no dot");
      return `https://${url.hostname.toLowerCase()}`;
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a website like acme.com" });
      return z.NEVER;
    }
  });

export const logOutreachSchema = z.object({
  leadId: idSchema,
  platform: platformSchema,
  action: outreachActionSchema.default("message"),
  message: optionalText(8000),
  subject: optionalText(300),
  contactId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  recipientName: optionalText(120),
  recipientRole: optionalText(120),
  sentAt: sentAtSchema,
  followUpDays: followUpDaysSchema,
  templateId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  aiScore: z.coerce.number().int().min(0).max(100).nullable().optional(),
  outside: z.boolean().optional(),
});
export type LogOutreachInput = z.input<typeof logOutreachSchema>;
export type LogOutreachData = z.output<typeof logOutreachSchema>;

export const recordResponseSchema = z.object({
  leadId: idSchema,
  outcome: outcomeSchema,
  platform: platformSchema.optional(),
  note: optionalText(2000),
  followUpDays: z.coerce.number().int().min(0).max(365).optional(),
  optOut: z.boolean().optional(),
});
export type RecordResponseInput = z.input<typeof recordResponseSchema>;

export const outsideOutreachSchema = z.object({
  personName: z.string().trim().min(2, "Enter the person's name").max(120),
  personRole: optionalText(120),
  isDecisionMaker: z.boolean().optional(),
  companyName: z.string().trim().min(1, "Enter their company").max(160),
  companyWebsite: websiteSchema,
  linkedinUrl: linkedinUrlSchema,
  email: emailSchema,
  phone: phoneSchema,
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v && /^[A-Z]{2}$/.test(v) ? v : undefined)),
  city: optionalText(80),
  icpId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  platform: platformSchema.default("linkedin"),
  action: outreachActionSchema.default("message"),
  message: optionalText(8000),
  subject: optionalText(300),
  sentAt: sentAtSchema,
  note: optionalText(1000),
  followUpDays: followUpDaysSchema,
  templateId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  aiScore: z.coerce.number().int().min(0).max(100).nullable().optional(),
});
export type OutsideOutreachInput = z.input<typeof outsideOutreachSchema>;
export type OutsideOutreachData = z.output<typeof outsideOutreachSchema>;

export const moveLeadSchema = z.object({ leadId: idSchema, status: leadStatusSchema });
export const noteSchema = z.object({
  leadId: idSchema,
  text: z.string().trim().min(1, "Write a note first").max(4000, "Keep notes under 4,000 characters"),
});
export const assignSchema = z.object({ leadId: idSchema, ownerId: idSchema.nullable() });
export const bulkSchema = z.object({
  leadIds: z.array(idSchema).min(1, "Select at least one lead").max(200, "Select up to 200 leads at a time"),
  ownerId: idSchema.nullable().optional(),
  status: leadStatusSchema.optional(),
});
export const lockSchema = z.object({ leadId: idSchema, minutes: z.coerce.number().int().min(0).max(1440) });

export const addPersonSchema = z.object({
  leadId: idSchema,
  name: z.string().trim().min(2, "Enter their name").max(120),
  role: optionalText(120),
  isDecisionMaker: z.boolean().optional(),
  email: emailSchema,
  phone: phoneSchema,
  linkedinUrl: linkedinUrlSchema,
  makePrimary: z.boolean().optional(),
});
export type AddPersonInput = z.input<typeof addPersonSchema>;

export const TASK_KINDS = ["follow_up", "call", "email", "linkedin", "whatsapp", "research", "other"] as const;
export const taskKindSchema = z.enum(TASK_KINDS);
export type TaskKind = z.infer<typeof taskKindSchema>;

export const createTaskSchema = z.object({
  leadId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  title: z.string().trim().min(1, "Give the task a title").max(200),
  kind: taskKindSchema.default("other"),
  dueAt: z
    .string()
    .trim()
    .min(1, "Pick a due date")
    .transform((v, ctx) => {
      const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T09:00:00` : v);
      if (Number.isNaN(date.getTime())) {
        ctx.addIssue({ code: "custom", message: "Pick a valid due date" });
        return z.NEVER;
      }
      return date.toISOString();
    }),
  notes: optionalText(2000),
  assigneeId: idSchema.optional().or(z.literal("").transform(() => undefined)),
});
export type CreateTaskInput = z.input<typeof createTaskSchema>;

export const updateTaskSchema = z.object({
  id: idSchema,
  status: z.enum(["open", "done", "skipped"]).optional(),
  snoozeDays: z.coerce.number().int().min(1).max(60).optional(),
});

export const templateSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1, "Name the template").max(120),
  platform: platformSchema,
  step: z.coerce.number().int().min(1).max(10).default(1),
  icpId: idSchema.nullable().optional().or(z.literal("").transform(() => null)),
  subject: optionalText(300),
  body: z.string().trim().min(10, "Write the message (at least a sentence)").max(5000),
});
export type TemplateInput = z.input<typeof templateSchema>;

export const TONES = ["friendly", "professional", "direct", "casual"] as const;
export const toneSchema = z.enum(TONES);
export type Tone = z.infer<typeof toneSchema>;
export const TONE_LABELS: Record<Tone, string> = {
  friendly: "Friendly",
  professional: "Professional",
  direct: "Short & direct",
  casual: "Casual",
};

export const DRAFT_CHANNELS = [
  "linkedin_note",
  "linkedin_followup_1",
  "linkedin_followup_2",
  "linkedin_followup_3",
  "email",
  "email_followup_1",
  "email_followup_2",
  "whatsapp",
  "call_opener",
] as const;
export const draftChannelSchema = z.enum(DRAFT_CHANNELS);
export type DraftChannel = z.infer<typeof draftChannelSchema>;

export const DRAFT_CHANNEL_INFO: Record<DraftChannel, { label: string; platform: "linkedin" | "email" | "whatsapp" | "phone"; step: number; maxChars?: number }> = {
  linkedin_note: { label: "LinkedIn connection note", platform: "linkedin", step: 1, maxChars: 300 },
  linkedin_followup_1: { label: "LinkedIn follow-up 1", platform: "linkedin", step: 2 },
  linkedin_followup_2: { label: "LinkedIn follow-up 2", platform: "linkedin", step: 3 },
  linkedin_followup_3: { label: "LinkedIn follow-up 3", platform: "linkedin", step: 4 },
  email: { label: "Cold email", platform: "email", step: 1 },
  email_followup_1: { label: "Email follow-up 1", platform: "email", step: 2 },
  email_followup_2: { label: "Email follow-up 2", platform: "email", step: 3 },
  whatsapp: { label: "WhatsApp message", platform: "whatsapp", step: 1, maxChars: 700 },
  call_opener: { label: "Call opener script", platform: "phone", step: 1 },
};

export const generateDraftsSchema = z.object({ leadId: idSchema, tone: toneSchema.default("friendly") });
export const saveDraftSchema = z.object({
  id: idSchema,
  subject: optionalText(300),
  body: z.string().trim().min(1, "The draft is empty").max(8000),
});

export const reviewMessageSchema = z.object({
  message: z.string().trim().min(10, "Paste a message to check (at least a sentence)").max(5000),
  subject: optionalText(300),
  platform: platformSchema,
  step: z.coerce.number().int().min(1).max(10).default(1),
  leadId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  icpId: idSchema.optional().or(z.literal("").transform(() => undefined)),
  templateId: idSchema.optional().or(z.literal("").transform(() => undefined)),
});
export type ReviewMessageInput = z.input<typeof reviewMessageSchema>;

export const savedViewSchema = z.object({
  name: z.string().trim().min(1, "Name the view").max(60),
  query: z.string().max(1000),
});
