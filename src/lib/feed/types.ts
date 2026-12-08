import type { FeedLead, ScoreTier } from "@/lib/leads/types";

export type FeedFilter = {
  icpId: string | "all";
  tier: ScoreTier | "all";
  query: string;
};

export const DEFAULT_FILTER: FeedFilter = { icpId: "all", tier: "all", query: "" };

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline";

/** Lightweight point used for the 24-hour stats strip. */
export type StatPoint = { id: string; createdAt: string; score: number; tier: ScoreTier; contactable: boolean };

export type FeedHandlers = {
  onInsert: (lead: FeedLead) => void;
  onUpdate: (lead: FeedLead) => void;
  onRemove: (id: string) => void;
  onConnection: (state: ConnectionState) => void;
};

/** Where the feed gets its data: Supabase (live) or the in-browser simulator (demo). */
export interface FeedSource {
  readonly mode: "live" | "demo";
  fetchPage(filter: FeedFilter, before?: string): Promise<FeedLead[]>;
  subscribe(handlers: FeedHandlers): () => void;
}
