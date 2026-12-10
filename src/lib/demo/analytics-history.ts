import type { AnalyticsLeadRow, AnalyticsMessageRow, AnalyticsStatusEvent } from "@/lib/analytics/compute";
import type { LeadStatus } from "@/lib/leads/types";
import type { Outcome, Platform } from "@/lib/outreach/constants";
import { createRng, DEMO_ICPS } from "./generator";

/**
 * Demo mode only: 90 days of made-up history so the Analytics charts have something to show.
 * Deterministic (fixed seed) and clearly labelled "sample data" on the page. Never used live.
 */
export type DemoHistory = { leads: AnalyticsLeadRow[]; messages: AnalyticsMessageRow[]; statusEvents: AnalyticsStatusEvent[] };

const DAY = 86_400_000;
const HOUR = 3_600_000;

const SOURCES: [string, number][] = [
  ["ai_search", 0.3],
  ["google_alerts", 0.2],
  ["ats", 0.18],
  ["manual", 0.12],
  ["reddit", 0.08],
  ["rss", 0.07],
  ["ai_jobs", 0.05],
];
const PLATFORMS: [Platform, number][] = [
  ["linkedin", 0.5],
  ["email", 0.25],
  ["whatsapp", 0.17],
  ["phone", 0.08],
];
// Reply odds differ by channel so the chart has a story (WhatsApp and calls answer more).
const REPLY_ODDS: Partial<Record<Platform, number>> = { linkedin: 0.22, email: 0.12, whatsapp: 0.38, phone: 0.3 };

function weighted<T>(rng: () => number, items: [T, number][]): T {
  let r = rng();
  for (const [item, w] of items) {
    if ((r -= w) <= 0) return item;
  }
  return items[items.length - 1][0];
}

export function buildDemoHistory(now: number, reps: string[]): DemoHistory {
  const rng = createRng(90);
  const leads: AnalyticsLeadRow[] = [];
  const messages: AnalyticsMessageRow[] = [];
  const statusEvents: AnalyticsStatusEvent[] = [];
  // Start a day back so these never overlap the live sample leads of the last few hours.
  for (let d = 90; d >= 1; d--) {
    const dayStart = now - d * DAY;
    const weekday = new Date(dayStart).getUTCDay();
    const base = weekday === 5 || weekday === 6 ? 2 : 5; // quieter weekends
    const count = Math.max(0, Math.round(base + (rng() - 0.3) * 5 + (90 - d) / 30));
    for (let i = 0; i < count; i++) {
      const createdAt = dayStart + rng() * DAY * 0.9;
      const icp = DEMO_ICPS[Math.floor(rng() * DEMO_ICPS.length)];
      const sourceKind = weighted(rng, SOURCES);
      const score = Math.max(18, Math.min(97, Math.round(62 + (rng() + rng() + rng() - 1.5) * 34)));
      const id = `hist-${d}-${i}`;
      let status: LeadStatus = "new";
      let outcome: Outcome | null = null;
      let outcomePlatform: Platform | null = null;
      let lastPlatform: Platform | null = null;
      let firstTouchAt: string | null = null;
      let ownerId: string | null = null;
      const contactOdds = score >= 75 ? 0.85 : score >= 50 ? 0.6 : 0.25;
      if (rng() < contactOdds && createdAt < now - 2 * HOUR) {
        ownerId = reps[Math.floor(rng() * reps.length)];
        const delayHours = score >= 75 ? rng() * rng() * 30 : rng() * rng() * 120;
        const touch = Math.min(createdAt + delayHours * HOUR, now - HOUR);
        firstTouchAt = new Date(touch).toISOString();
        status = "contacted";
        statusEvents.push({ leadId: id, toValue: "contacted" });
        const platform = weighted(rng, PLATFORMS);
        lastPlatform = platform;
        const steps = 1 + Math.floor(rng() * 3);
        for (let s = 0; s < steps; s++) {
          const sentAt = touch + s * (3 + rng() * 2) * DAY;
          if (sentAt > now) break;
          messages.push({
            leadId: id,
            sentBy: ownerId,
            platform: s === 0 ? platform : rng() < 0.7 ? platform : weighted(rng, PLATFORMS),
            sentAt: new Date(sentAt).toISOString(),
            lead: { status, outcome: null, outcomePlatform: null, lastOutreachPlatform: platform, icpId: icp.id, isSample: true },
          });
        }
        if (rng() < (REPLY_ODDS[platform] ?? 0.2) * (score >= 75 ? 1.4 : 1)) {
          outcomePlatform = platform;
          const r = rng();
          if (r < 0.35) {
            outcome = "positive";
            status = "replied";
            if (rng() < 0.55) {
              outcome = "meeting";
              status = "meeting_booked";
              statusEvents.push({ leadId: id, toValue: "meeting_booked" });
              if (rng() < 0.55) {
                status = "proposal";
                statusEvents.push({ leadId: id, toValue: "proposal" });
                if (rng() < 0.45) {
                  status = "won";
                  statusEvents.push({ leadId: id, toValue: "won" });
                }
              }
            }
          } else if (r < 0.55) {
            outcome = "later";
            status = "replied";
          } else if (r < 0.9) {
            outcome = "not_interested";
            status = "lost";
          } else {
            outcome = "do_not_continue";
            status = "not_a_fit";
          }
          statusEvents.push({ leadId: id, toValue: "replied" });
        } else if (createdAt < now - 12 * DAY && rng() < 0.6) {
          outcome = "no_response";
          status = "lost";
        }
      } else if (rng() < 0.15) {
        status = "not_a_fit";
      }
      leads.push({
        id,
        createdAt: new Date(createdAt).toISOString(),
        sourceKind,
        icpId: icp.id,
        leadScore: score,
        scoreTier: score >= 75 ? "hot" : score >= 50 ? "warm" : "cold",
        status,
        ownerId,
        firstTouchAt,
        outcome,
        outcomePlatform,
        lastOutreachPlatform: lastPlatform,
        isSample: true,
      });
      // Messages carry the lead's final state.
      for (const m of messages) {
        if (m.leadId === id) m.lead = { status, outcome, outcomePlatform, lastOutreachPlatform: lastPlatform, icpId: icp.id, isSample: true };
      }
    }
  }
  return { leads, messages, statusEvents };
}
