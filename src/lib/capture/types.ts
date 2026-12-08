import type { ScoreTier } from "@/lib/leads/types";

export type CaptureStatus = "accepted" | "rejected" | "duplicate" | "pending" | "error";

/** What happened to one captured post, shown right under the form. */
export type CaptureOutcome = {
  signalId: string | null;
  status: CaptureStatus;
  /** True when the link was already in the portal before this capture. */
  alreadyCaptured: boolean;
  reason: string | null;
  summary: string | null;
  leadId: string | null;
  score: number | null;
  tier: ScoreTier | null;
  icpName: string | null;
  companyName: string | null;
  engine: "ai" | "rules" | null;
  /** Demo mode: checked with the keyword rules only, nothing saved. */
  preview: boolean;
  /** The viewer may press "Save as lead anyway". */
  canForce: boolean;
};

export type CaptureResult = { ok: true; outcome: CaptureOutcome } | { ok: false; error: string };

export type RecentCapture = {
  id: string;
  url: string;
  title: string | null;
  status: string;
  reason: string | null;
  createdAt: string;
  capturedBy: string | null;
  leadId: string | null;
  score: number | null;
  tier: ScoreTier | null;
};

export type CapturePrefill = { url: string; title: string; text: string };

export type CaptureData = {
  mode: "demo" | "live";
  renderedAt: number;
  /** The server can check captures right away (has the Supabase secret key). */
  canProcess: boolean;
  recent: RecentCapture[];
  icps: { slug: string; name: string }[];
  prefill: CapturePrefill;
};
