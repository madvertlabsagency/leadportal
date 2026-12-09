"use client";

import { FEED_PAGE_SIZE, FEED_SELECT, mapFeedRow, mapFeedRows } from "@/lib/leads/feed-query";
import type { FeedLead } from "@/lib/leads/types";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { FeedFilter, FeedHandlers, FeedSource } from "./types";

/** Live data: PostgREST for pages, Supabase Realtime (postgres_changes, RLS-filtered) for new leads. */
export class SupabaseFeedSource implements FeedSource {
  readonly mode = "live" as const;
  private supabase = getSupabaseBrowserClient();

  async fetchPage(filter: FeedFilter, before?: string): Promise<FeedLead[]> {
    let query = this.supabase
      .from("leads")
      .select(FEED_SELECT)
      .eq("is_dnc", false)
      .neq("source_kind", "outreach")
      .order("created_at", { ascending: false })
      .limit(FEED_PAGE_SIZE);
    if (filter.icpId !== "all") query = query.eq("icp_id", filter.icpId);
    if (filter.tier !== "all") query = query.eq("score_tier", filter.tier);
    if (filter.query.trim()) query = query.textSearch("search", filter.query.trim(), { type: "websearch", config: "simple" });
    if (before) query = query.lt("created_at", before);

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return mapFeedRows(data ?? []);
  }

  private async fetchOne(id: string): Promise<FeedLead | null> {
    const { data, error } = await this.supabase
      .from("leads")
      .select(FEED_SELECT)
      .eq("id", id)
      .eq("is_dnc", false)
      .neq("source_kind", "outreach")
      .maybeSingle();
    if (error || !data) return null;
    try {
      return mapFeedRow(data);
    } catch {
      return null;
    }
  }

  subscribe(handlers: FeedHandlers): () => void {
    handlers.onConnection("connecting");
    const idOf = (row: unknown) => (row && typeof row === "object" && "id" in row ? String(row.id) : null);

    const channel = this.supabase
      .channel("live-feed")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "leads" }, async (payload) => {
        const id = idOf(payload.new);
        if (!id) return;
        // The realtime payload has only the leads row; fetch the joined card (ICP, company, contact).
        const lead = await this.fetchOne(id);
        if (lead) handlers.onInsert(lead);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "leads" }, async (payload) => {
        const id = idOf(payload.new);
        if (!id) return;
        const lead = await this.fetchOne(id);
        if (lead) handlers.onUpdate(lead);
        else handlers.onRemove(id); // became DNC or no longer visible
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "leads" }, (payload) => {
        const id = idOf(payload.old);
        if (id) handlers.onRemove(id);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") handlers.onConnection("live");
        else if (status === "CLOSED") handlers.onConnection("offline");
        else handlers.onConnection("reconnecting"); // CHANNEL_ERROR / TIMED_OUT: supabase-js retries
      });

    return () => {
      void this.supabase.removeChannel(channel);
    };
  }
}
