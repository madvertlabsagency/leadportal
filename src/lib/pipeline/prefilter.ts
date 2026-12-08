import type { IntentType, Urgency } from "@/lib/leads/types";
import { PLACE_COUNTRY } from "./geo";
import type { IcpRule } from "./types";

/**
 * Free, instant keyword screen that runs before any AI call:
 *  1. throws away obvious noise (no target industry, no intent, sellers/job seekers) so the AI budget
 *     is spent only on plausible leads;
 *  2. doubles as the "rules-only" classifier when AI is off or over budget.
 */

type StrongIntent = Exclude<IntentType, "other">;

/** Phrases that show buying/hiring intent regardless of ICP. Order = priority when several match. */
export const GENERIC_INTENT: Record<StrongIntent, string[]> = {
  looking_for_agency: [
    "looking for an agency", "looking for a marketing agency", "looking for marketing agency", "need an agency",
    "need a marketing agency", "hire an agency", "hire a marketing agency", "lead generation agency",
    "lead gen agency", "ads agency", "need someone to run", "someone to run our ads", "run our ads",
    "run our facebook ads", "manage our ads", "manage our facebook ads", "looking for a marketer",
    "outsource our marketing", "outsource marketing", "marketing partner", "looking for someone to manage",
  ],
  hiring_marketer: [
    "[hiring]", "we're hiring", "we are hiring", "now hiring", "job opening", "hiring a", "hiring for",
    "media buyer", "performance marketer", "performance marketing manager", "paid social", "paid media manager",
    "digital marketing manager", "digital marketing executive", "marketing manager", "ppc specialist",
    "facebook ads specialist", "meta ads specialist", "meta ads manager", "growth marketer",
    "social media marketing manager", "lead generation specialist",
  ],
  complaining_about_leads: [
    "bad leads", "terrible leads", "low quality leads", "poor quality leads", "leads are terrible",
    "leads are too expensive", "leads too expensive", "cost per lead", "cpl is", "not getting leads",
    "not getting enough leads", "no leads", "leads dried up", "shared leads", "ads not working",
    "ads aren't working", "ads are not working", "wasting money on ads", "burned money on ads",
    "portal leads", "lead quality",
  ],
  asking_recommendation: [
    "recommend", "recommendation", "any suggestions", "who do you use", "anyone used", "has anyone used",
    "best agency", "best way to get leads", "how do you get leads", "how to get more leads",
    "how to get more clients", "how do you get clients", "where do you get your leads", "advice on marketing",
  ],
};

/** Weaker topical words: on their own they are not intent, but they support it. */
export const MARKETING_TERMS = [
  "leads", "more leads", "need leads", "need more leads", "lead generation", "lead gen", "more clients",
  "need clients", "more customers", "appointments", "facebook ads", "meta ads", "instagram ads", "google ads",
  "ppc", "marketing", "advertising",
];

/** Sellers, job seekers and promoters: not buyers. */
export const SELLER_PHRASES = [
  "[for hire]", "for hire", "hire me", "open to work", "looking for work", "looking for a job", "available for work",
  "i will run your", "i can run your", "dm me", "we offer", "our agency", "my agency", "my services", "our services",
  "i'm a freelancer", "i am a freelancer", "freelancer here", "check out my portfolio", "book a call with us",
];

const URGENT = /\b(asap|urgent(ly)?|immediately|right away|this week|start (now|immediately|monday)|today|as soon as possible)\b/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word / whole-phrase, case-insensitive, Unicode-aware. */
function phraseRegex(phrase: string): RegExp {
  const p = phrase.trim().toLowerCase();
  const left = /^[\p{L}\p{N}]/u.test(p) ? "(?<![\\p{L}\\p{N}])" : "";
  const right = /[\p{L}\p{N}]$/u.test(p) ? "(?![\\p{L}\\p{N}])" : "";
  return new RegExp(`${left}${escape(p)}${right}`, "iu");
}

const regexCache = new Map<string, RegExp>();
function matches(text: string, phrases: readonly string[]): string[] {
  const hits: string[] = [];
  for (const phrase of phrases) {
    if (!phrase.trim()) continue;
    let re = regexCache.get(phrase);
    if (!re) {
      re = phraseRegex(phrase);
      if (regexCache.size > 5000) regexCache.clear();
      regexCache.set(phrase, re);
    }
    if (re.test(text)) hits.push(phrase);
  }
  return hits;
}

export type IcpMatch = {
  icp: IcpRule;
  industry: string[];
  intent: string[];
  negative: string[];
  geo: string[];
  hinted: boolean;
  score: number;
};

export type PrefilterResult = {
  pass: boolean;
  reason: string | null;
  best: IcpMatch | null;
  genericIntent: Partial<Record<StrongIntent, string[]>>;
  marketing: string[];
  sellers: string[];
  places: { name: string; country: string; isCity: boolean }[];
  rules: { intentType: IntentType; intentScore: number; urgency: Urgency };
};

export function prefilter(input: {
  title: string | null;
  body: string | null;
  icps: IcpRule[];
  icpHint?: string | null;
}): PrefilterResult {
  const text = `${input.title ?? ""}\n${input.body ?? ""}`.toLowerCase();

  const genericIntent: Partial<Record<StrongIntent, string[]>> = {};
  for (const [type, phrases] of Object.entries(GENERIC_INTENT) as [StrongIntent, string[]][]) {
    const hits = matches(text, phrases);
    if (hits.length) genericIntent[type] = hits;
  }
  const marketing = matches(text, MARKETING_TERMS);
  const sellers = matches(text, SELLER_PHRASES);
  const places = PLACE_COUNTRY.filter((p) => matches(text, [p.name]).length > 0);

  const icpMatches: IcpMatch[] = input.icps
    .filter((icp) => icp.is_active)
    .map((icp) => {
      const industry = matches(text, icp.industry_keywords);
      const intent = matches(text, icp.intent_keywords);
      const negative = matches(text, icp.negative_keywords);
      const geo = [
        ...matches(text, icp.cities),
        ...places.filter((p) => icp.countries.includes(p.country)).map((p) => p.name),
      ];
      const hinted = Boolean(input.icpHint && input.icpHint === icp.slug);
      const score =
        Math.min(industry.length, 3) * 3 + Math.min(intent.length, 3) * 2 + Math.min(geo.length, 2) - negative.length * 3 + (hinted ? 4 : 0);
      return { icp, industry, intent, negative, geo, hinted, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = icpMatches.find((m) => m.industry.length > 0 || m.hinted) ?? null;
  const strongTypes = Object.keys(genericIntent) as StrongIntent[];
  const strongCount = strongTypes.reduce((n, t) => n + (genericIntent[t]?.length ?? 0), 0);
  const icpIntentCount = best?.intent.length ?? 0;
  const negativeCount = sellers.length + (best?.negative.length ?? 0);

  // ---- rules-only classification (also used as the AI fallback) ----
  const intentType: IntentType =
    strongTypes.length > 0
      ? (["looking_for_agency", "hiring_marketer", "complaining_about_leads", "asking_recommendation"] as const).find(
          (t) => genericIntent[t],
        )!
      : "other";
  const urgent = URGENT.test(text);
  const rawScore =
    30 +
    12 * Math.min(strongCount, 3) +
    6 * Math.min(icpIntentCount, 3) +
    3 * Math.min(marketing.length, 3) +
    (best?.industry.length ? 6 : 0) +
    (best?.geo.length ? 5 : 0) +
    (urgent ? 6 : 0) -
    20 * negativeCount;
  const intentScore = Math.max(0, Math.min(85, strongCount + icpIntentCount === 0 ? Math.min(rawScore, 40) : rawScore));
  const urgency: Urgency = urgent ? "high" : intentType === "asking_recommendation" || intentType === "other" ? "low" : "medium";

  let reason: string | null = null;
  if (!best) reason = "Not about a target industry";
  else if (strongCount + icpIntentCount === 0) reason = "No buying or hiring intent";
  else if (negativeCount > 0 && strongCount === 0) reason = "Looks like a seller, job seeker or consumer";

  return {
    pass: reason === null,
    reason,
    best,
    genericIntent,
    marketing,
    sellers,
    places,
    rules: { intentType, intentScore, urgency },
  };
}
