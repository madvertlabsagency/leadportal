"use client";

import { createRng, generateSampleLead, sampleToFeedLead } from "@/lib/demo/generator";
import { FEED_PAGE_SIZE } from "@/lib/leads/feed-query";
import type { FeedLead } from "@/lib/leads/types";
import { matchesFilter } from "./filter";
import type { FeedFilter, FeedHandlers, FeedSource } from "./types";

/**
 * Demo mode: keeps sample leads in memory and "discovers" a new one every few seconds,
 * exercising exactly the same UI paths as Supabase Realtime.
 */
export class DemoFeedSource implements FeedSource {
  readonly mode = "demo" as const;
  private leads: FeedLead[];
  private rng = createRng(Date.now() % 100_000);
  private counter = 0;

  constructor(
    initial: FeedLead[],
    private readonly intervalMs: { first: number; min: number; max: number } = { first: 3500, min: 9000, max: 16000 },
  ) {
    this.leads = initial.slice();
  }

  async fetchPage(filter: FeedFilter, before?: string): Promise<FeedLead[]> {
    return this.leads
      .filter((l) => matchesFilter(l, filter) && (!before || l.createdAt < before))
      .slice(0, FEED_PAGE_SIZE);
  }

  subscribe(handlers: FeedHandlers): () => void {
    let timer: ReturnType<typeof setTimeout>;
    const connect = setTimeout(() => handlers.onConnection("live"), 400);

    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        const now = new Date();
        const bundle = generateSampleLead(this.rng, { now, maxAgeHours: 2 });
        const lead = sampleToFeedLead(bundle, `demo-live-${now.getTime()}-${this.counter++}`, now.toISOString());
        this.leads = [lead, ...this.leads];
        handlers.onInsert(lead);
        const { min, max } = this.intervalMs;
        schedule(min + this.rng() * (max - min));
      }, delay);
    };
    schedule(this.intervalMs.first);

    return () => {
      clearTimeout(timer);
      clearTimeout(connect);
    };
  }
}
