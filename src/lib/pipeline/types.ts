import type { IntentType, Urgency } from "@/lib/leads/types";

/** The ICP fields the pipeline needs (all editable in the database, never hard-coded). */
export type IcpRule = {
  id: string;
  slug: string;
  name: string;
  geography: string;
  description: string | null;
  countries: string[];
  cities: string[];
  industry_keywords: string[];
  intent_keywords: string[];
  negative_keywords: string[];
  is_active: boolean;
};

/** A raw_signals row as the processor sees it. */
export type SignalRow = {
  id: string;
  source_kind: string;
  url: string;
  title: string | null;
  body: string | null;
  author: string | null;
  author_url: string | null;
  posted_at: string | null;
  attempts: number;
  raw: Record<string, unknown>;
  captured_by: string | null;
};

export const POSTER_TYPES = [
  "business_owner",
  "employee_or_hiring_manager",
  "agency_or_vendor",
  "job_seeker",
  "consumer",
  "unknown",
] as const;
export type PosterType = (typeof POSTER_TYPES)[number];

/** One classification, whichever engine produced it (AI or rules), after validation. */
export type Classification = {
  engine: "ai" | "rules";
  model: string | null;
  isRelevant: boolean;
  posterType: PosterType;
  icpSlug: string | null;
  intentType: IntentType;
  intentScore: number;
  urgency: Urgency;
  companyName: string | null;
  companyWebsite: string | null;
  personName: string | null;
  personRole: string | null;
  country: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  summary: string;
  evidenceQuote: string | null;
  reasoning: string;
};
