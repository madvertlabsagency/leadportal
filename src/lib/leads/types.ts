import { z } from "zod";

export const LEAD_STATUSES = [
  "new",
  "researching",
  "contacted",
  "connected",
  "replied",
  "meeting_booked",
  "proposal",
  "won",
  "lost",
  "not_a_fit",
] as const;
export const leadStatusSchema = z.enum(LEAD_STATUSES);
export type LeadStatus = z.infer<typeof leadStatusSchema>;

export const INTENT_TYPES = [
  "looking_for_agency",
  "hiring_marketer",
  "complaining_about_leads",
  "asking_recommendation",
  "other",
] as const;
export const intentTypeSchema = z.enum(INTENT_TYPES);
export type IntentType = z.infer<typeof intentTypeSchema>;

export const urgencySchema = z.enum(["high", "medium", "low"]);
export type Urgency = z.infer<typeof urgencySchema>;

export const scoreTierSchema = z.enum(["hot", "warm", "cold"]);
export type ScoreTier = z.infer<typeof scoreTierSchema>;

export const SOURCE_KINDS = ["reddit", "google_alerts", "rss", "ats", "hackernews", "x", "manual"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const icpSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  color: z.string(),
});
export type IcpSummary = z.infer<typeof icpSummarySchema>;

/** Every channel the contact icon row can show, in display order. */
export const CHANNELS = [
  "linkedin",
  "email",
  "phone",
  "whatsapp",
  "website",
  "x",
  "instagram",
  "facebook",
  "post",
] as const;
export type Channel = (typeof CHANNELS)[number];

export type ChannelLink = {
  /** What gets copied to the clipboard (email address, phone number or URL). */
  value: string;
  /** Where clicking takes you (mailto:, tel:, https://wa.me/…, profile URL). */
  href: string;
  /** Provenance shown in the tooltip, e.g. "exact profile" vs "LinkedIn search". */
  note?: string;
};

export type ContactChannels = Record<Channel, ChannelLink | null>;

/** A lead as the Live Feed renders it. */
export type FeedLead = {
  id: string;
  createdAt: string;
  companyName: string | null;
  personName: string | null;
  personRole: string | null;
  country: string | null;
  city: string | null;
  icp: IcpSummary | null;
  intentType: IntentType;
  intentScore: number;
  urgency: Urgency;
  leadScore: number;
  scoreTier: ScoreTier;
  summary: string | null;
  evidenceQuote: string | null;
  sourceKind: string;
  sourceUrl: string | null;
  signalPostedAt: string | null;
  status: LeadStatus;
  ownerId: string | null;
  isSample: boolean;
  channels: ContactChannels;
  /** "pending" while the portal is still reading the company's website for contact details. */
  enrichment: "pending" | "done" | null;
};
