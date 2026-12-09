import type { IntentType, LeadStatus, ScoreTier, Urgency } from "./types";

export const INTENT_LABELS: Record<IntentType, string> = {
  looking_for_agency: "Looking for an agency",
  hiring_marketer: "Hiring a marketer",
  complaining_about_leads: "Unhappy with leads",
  asking_recommendation: "Asking for recommendations",
  other: "Other intent",
};

export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  researching: "Researching",
  contacted: "Contacted",
  connected: "Connected",
  replied: "Replied",
  meeting_booked: "Meeting booked",
  proposal: "Proposal",
  won: "Won",
  lost: "Lost",
  not_a_fit: "Not a fit",
};

export const TIER_LABELS: Record<ScoreTier, string> = { hot: "Hot", warm: "Warm", cold: "Cold" };
export const URGENCY_LABELS: Record<Urgency, string> = { high: "High urgency", medium: "Medium urgency", low: "Low urgency" };

export const SOURCE_LABELS: Record<string, string> = {
  reddit: "Reddit",
  google_alerts: "Google Alerts",
  rss: "RSS feed",
  ats: "Job board",
  hackernews: "Hacker News",
  x: "X",
  manual: "Manual capture",
  ai_search: "AI web search",
  ai_jobs: "Job ad (AI search)",
  outreach: "Your outreach",
};

export function sourceLabel(kind: string): string {
  return SOURCE_LABELS[kind] ?? kind.replace(/_/g, " ");
}

/** "US" → 🇺🇸 (regional-indicator symbols). Returns "" for anything that isn't ISO-2. */
export function countryFlag(code: string | null | undefined): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return "";
  const base = 0x1f1e6 - "A".charCodeAt(0);
  return String.fromCodePoint(...code.toUpperCase().split("").map((c) => base + c.charCodeAt(0)));
}

const regionNames = typeof Intl !== "undefined" && "DisplayNames" in Intl
  ? new Intl.DisplayNames(["en"], { type: "region" })
  : null;

export function countryName(code: string | null | undefined): string {
  if (!code) return "";
  try {
    return regionNames?.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

/** Compact relative time: "just now", "4m ago", "3h ago", "2d ago", then a short date. */
export function timeAgo(iso: string | Date, now: Date = new Date()): string {
  const then = typeof iso === "string" ? new Date(iso) : iso;
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);
  if (Number.isNaN(seconds)) return "";
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return then.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(then.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
