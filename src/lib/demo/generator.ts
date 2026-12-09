/**
 * Realistic but entirely FICTIONAL sample leads, used by:
 *  - demo mode (no Supabase configured) to preview the Live Feed, and
 *  - scripts/fake-leads.ts to test Supabase Realtime end-to-end.
 * Companies and people are invented; emails use the reserved `.example` TLD and US numbers
 * use the 555-01xx range reserved for fiction, so nothing points at a real business.
 */
import { buildContactChannels, countReachableChannels } from "@/lib/leads/channels";
import { mapFeedRow, type FeedRow } from "@/lib/leads/feed-query";
import { scoreLead } from "@/lib/leads/scoring";
import type { FeedLead, IcpSummary, IntentType, Urgency } from "@/lib/leads/types";

export type Rng = () => number;

/** Small, fast, seedable PRNG (mulberry32) so tests and screenshots are reproducible. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)];
const between = (rng: Rng, lo: number, hi: number) => Math.round(lo + rng() * (hi - lo));
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export type IcpSlug = "solar-usa" | "interior-design-uae" | "real-estate-uae";

/** Matches supabase/seed.sql. Demo mode uses these fixed ids. */
export const DEMO_ICPS: (IcpSummary & { countries: string[] })[] = [
  { id: "demo-icp-solar", slug: "solar-usa", name: "Solar — USA", color: "#e8a400", countries: ["US"] },
  { id: "demo-icp-interior", slug: "interior-design-uae", name: "Interior Design — UAE", color: "#8b5cf6", countries: ["AE"] },
  { id: "demo-icp-realestate", slug: "real-estate-uae", name: "Real Estate — UAE", color: "#0ea5a4", countries: ["AE"] },
];

type Template = {
  intent: IntentType;
  urgency: Urgency;
  intentRange: [number, number];
  sources: string[];
  quote: string; // ≤ 25 words. Placeholders: {city} {state}
  summary: string; // Placeholders: {company} {city}
};

type IcpProfile = {
  country: string;
  places: { city: string; state?: string }[];
  companyHeads: string[];
  companyTails: string[];
  industry: string;
  people: string[];
  roles: string[];
  phone: (rng: Rng) => string;
  templates: Template[];
};

const US_PEOPLE = ["Mike Alvarez", "Jessica Turner", "Ryan O'Connell", "Brandon Lee", "Ashley Moore", "Derek Hughes",
  "Tanya Brooks", "Kevin Nguyen", "Laura Simmons", "Marcus Reed", "Hannah Cole", "Chris Delgado"];
const UAE_PEOPLE = ["Omar Al Mansoori", "Priya Nair", "Fatima Haddad", "James Whitfield", "Rania Khoury", "Arjun Mehta",
  "Layla Saeed", "Daniel Brooks", "Noura Al Hashimi", "Sameer Qureshi", "Elena Petrova", "Khalid Rahman"];

const PROFILES: Record<IcpSlug, IcpProfile> = {
  "solar-usa": {
    country: "US",
    places: [
      { city: "Phoenix", state: "AZ" }, { city: "San Diego", state: "CA" }, { city: "Austin", state: "TX" },
      { city: "Tampa", state: "FL" }, { city: "Denver", state: "CO" }, { city: "Las Vegas", state: "NV" },
      { city: "Raleigh", state: "NC" }, { city: "Sacramento", state: "CA" },
    ],
    companyHeads: ["SunPeak", "BrightRay", "Helio Ridge", "Golden Hour", "Lumen Crest", "Solstice Bay", "Clearwater", "Radiant Mesa"],
    companyTails: ["Solar", "Energy", "Solar Co.", "Power", "Renewables"],
    industry: "Residential & commercial solar installation",
    people: US_PEOPLE,
    roles: ["Owner", "Founder & CEO", "VP of Sales", "Marketing Director", "Co-founder", "Head of Growth"],
    // NXX-555-0100…0199 is reserved for fictional use in North America.
    phone: (rng) => `+1 (${pick(rng, ["480", "619", "512", "813", "720", "702"])}) 555-01${between(rng, 10, 99)}`,
    templates: [
      { intent: "looking_for_agency", urgency: "high", intentRange: [84, 97], sources: ["reddit", "google_alerts", "manual"],
        quote: "We're a residential solar installer in {city} looking for an agency that can run Facebook ads and actually deliver booked appointments.",
        summary: "{company} wants an agency to run Meta ads that book solar appointments." },
      { intent: "complaining_about_leads", urgency: "high", intentRange: [72, 90], sources: ["reddit", "rss"],
        quote: "Paying $90+ per shared lead and half never pick up. There has to be a better way to get solar appointments.",
        summary: "{company} is unhappy with expensive shared leads and wants exclusive appointments." },
      { intent: "hiring_marketer", urgency: "medium", intentRange: [70, 86], sources: ["ats", "reddit"],
        quote: "Hiring: Meta Ads Manager / Media Buyer to scale our solar lead generation across {state}. Remote is fine.",
        summary: "{company} is hiring a Meta media buyer — a sign they would outsource paid social." },
      { intent: "asking_recommendation", urgency: "medium", intentRange: [68, 88], sources: ["reddit", "hackernews", "google_alerts"],
        quote: "Can anyone recommend a lead gen agency that specializes in solar? Our last one burned $12k in two months.",
        summary: "{company} is asking peers for a solar lead-generation agency after a bad experience." },
      { intent: "looking_for_agency", urgency: "medium", intentRange: [66, 82], sources: ["google_alerts", "rss"],
        quote: "Our {city} crew can handle 40 installs a month but we only close 15. Need a steady flow of homeowner leads.",
        summary: "{company} has install capacity to spare and needs more homeowner leads in {city}." },
    ],
  },
  "interior-design-uae": {
    country: "AE",
    places: [{ city: "Dubai" }, { city: "Dubai" }, { city: "Abu Dhabi" }, { city: "Sharjah" }],
    companyHeads: ["Studio Noor", "Atelier Dune", "Linea", "Marmo & Oak", "Sable", "Vela", "Qamar", "Alcove"],
    companyTails: ["Interiors", "Design Studio", "Fit-Out", "Interiors LLC"],
    industry: "Interior design & fit-out",
    people: UAE_PEOPLE,
    roles: ["Founder", "Managing Director", "Design Director", "Business Development Manager", "Co-founder"],
    phone: (rng) => `+971 4 555 ${between(rng, 1000, 9999)}`,
    templates: [
      { intent: "looking_for_agency", urgency: "high", intentRange: [80, 95], sources: ["manual", "google_alerts"],
        quote: "Our fit-out studio in {city} needs steady villa and office projects. Looking for someone to run Instagram and Meta ads for us.",
        summary: "{company} wants an agency to run Instagram & Meta ads for villa and office projects." },
      { intent: "complaining_about_leads", urgency: "medium", intentRange: [64, 80], sources: ["reddit", "manual"],
        quote: "Spent months boosting posts on Instagram and got likes, but no real interior design enquiries.",
        summary: "{company} gets engagement but no qualified enquiries from boosted posts." },
      { intent: "hiring_marketer", urgency: "medium", intentRange: [70, 84], sources: ["ats", "rss"],
        quote: "We're hiring a Performance Marketing Specialist (Meta & Google) for our interior design firm in {city}.",
        summary: "{company} is hiring a performance marketer — likely open to an agency instead." },
      { intent: "asking_recommendation", urgency: "medium", intentRange: [70, 88], sources: ["reddit", "manual"],
        quote: "Any recommendations for a marketing agency in Dubai that understands interior design and fit-out clients?",
        summary: "{company} is asking for a Dubai agency that understands interior design." },
    ],
  },
  "real-estate-uae": {
    country: "AE",
    places: [{ city: "Dubai" }, { city: "Dubai" }, { city: "Dubai" }, { city: "Abu Dhabi" }],
    companyHeads: ["Crescent Key", "Azure Bay", "Golden Sands", "Harbour Line", "Pinnacle Gate", "Al Noor", "Skyward", "Marina Crest"],
    companyTails: ["Properties", "Real Estate", "Realty", "Homes"],
    industry: "Real estate brokerage",
    people: UAE_PEOPLE,
    roles: ["CEO", "Founder", "Sales Director", "Head of Marketing", "Managing Partner", "Brokerage Owner"],
    phone: (rng) => `+971 4 555 ${between(rng, 1000, 9999)}`,
    templates: [
      { intent: "looking_for_agency", urgency: "high", intentRange: [84, 98], sources: ["manual", "google_alerts", "reddit"],
        quote: "Brokerage in {city} looking for an agency to generate off-plan buyer leads with Meta ads. Budget is ready.",
        summary: "{company} has budget ready for Meta ads that generate off-plan buyer leads." },
      { intent: "complaining_about_leads", urgency: "high", intentRange: [74, 90], sources: ["reddit", "rss"],
        quote: "Portal leads are getting too expensive and quality keeps dropping. Need investor leads for our off-plan launches.",
        summary: "{company} is frustrated with portal lead costs and wants investor leads." },
      { intent: "hiring_marketer", urgency: "medium", intentRange: [68, 85], sources: ["ats", "rss"],
        quote: "Hiring a Digital Marketing Manager with Meta ads experience for a growing {city} brokerage.",
        summary: "{company} is hiring a Meta-savvy marketing manager for its brokerage." },
      { intent: "asking_recommendation", urgency: "medium", intentRange: [72, 90], sources: ["reddit", "google_alerts"],
        quote: "Which agencies in Dubai are actually good at real estate lead generation? Need buyer leads for a new launch.",
        summary: "{company} is asking which Dubai agencies deliver real estate buyer leads." },
    ],
  },
};

export type SampleBundle = {
  icpSlug: IcpSlug;
  company: {
    name: string;
    domain: string;
    website: string;
    industry: string;
    country: string;
    city: string;
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    linkedin_url: string | null;
    instagram_url: string | null;
    facebook_url: string | null;
    x_url: string | null;
    enrichment: Record<string, string>;
    enriched_at: string;
  };
  contact: {
    full_name: string;
    role: string;
    is_decision_maker: boolean;
    email: string | null;
    email_status: "public" | "guessed" | "mx_valid" | "unknown";
    phone: string | null;
    whatsapp: string | null;
    linkedin_url: string | null;
    linkedin_confidence: "exact" | "search" | null;
    data_source: string;
  };
  lead: {
    company_name: string;
    person_name: string;
    person_role: string;
    country: string;
    city: string;
    intent_type: IntentType;
    intent_score: number;
    urgency: Urgency;
    lead_score: number;
    score_tier: "hot" | "warm" | "cold";
    score_breakdown: Record<string, unknown>;
    summary: string;
    evidence_quote: string;
    ai_reasoning: string;
    source_kind: string;
    source_url: string;
    signal_posted_at: string;
    channels: string[];
    tags: string[];
    is_sample: true;
  };
};

export function generateSampleLead(
  rng: Rng,
  options: { now?: Date; icpSlug?: IcpSlug; maxAgeHours?: number } = {},
): SampleBundle {
  const now = options.now ?? new Date();
  const icpSlug = options.icpSlug ?? pick(rng, ["solar-usa", "solar-usa", "interior-design-uae", "real-estate-uae"] as const);
  const p = PROFILES[icpSlug];
  const place = pick(rng, p.places);
  const companyName = `${pick(rng, p.companyHeads)} ${pick(rng, p.companyTails)}`;
  const domain = `${slugify(companyName)}.example`;
  const person = pick(rng, p.people);
  const role = pick(rng, p.roles);
  const firstName = person.split(" ")[0].toLowerCase().replace(/[^a-z]/g, "");
  const template = pick(rng, p.templates);
  const fill = (s: string) =>
    s.replaceAll("{city}", place.city).replaceAll("{state}", place.state ?? place.city).replaceAll("{company}", companyName);

  // Not every lead has every channel — the UI greys out the missing ones.
  const has = (probability: number) => rng() < probability;
  const companyPhone = has(0.8) ? p.phone(rng) : null;
  const personEmail = has(0.55) ? `${firstName}@${domain}` : null;
  const company: SampleBundle["company"] = {
    name: companyName,
    domain,
    website: `https://${domain}`,
    industry: p.industry,
    country: p.country,
    city: place.city,
    email: has(0.75) ? `hello@${domain}` : null,
    phone: companyPhone,
    whatsapp: p.country === "AE" ? (has(0.7) ? companyPhone : null) : has(0.15) ? companyPhone : null,
    linkedin_url: null,
    instagram_url: has(0.6) ? `https://example.com/instagram/${slugify(companyName)}` : null,
    facebook_url: has(0.5) ? `https://example.com/facebook/${slugify(companyName)}` : null,
    x_url: has(0.2) ? `https://example.com/x/${slugify(companyName)}` : null,
    enrichment: { website: "sample data", email: "sample data", phone: "sample data" },
    // Sample companies are never sent through enrichment (their .example domains don't exist).
    enriched_at: now.toISOString(),
  };
  const contact: SampleBundle["contact"] = {
    full_name: person,
    role,
    is_decision_maker: true,
    email: personEmail,
    email_status: personEmail ? pick(rng, ["public", "mx_valid"] as const) : "unknown",
    phone: null,
    whatsapp: null,
    linkedin_url: null,
    linkedin_confidence: "search",
    data_source: "sample data",
  };

  const channels = buildContactChannels({
    company,
    contact,
    personName: person,
    companyName,
    sourceUrl: "https://example.com",
  });
  const channelList = Object.entries(channels)
    .filter(([key, value]) => value !== null && key !== "post")
    .map(([key]) => key);

  const postedAt = new Date(now.getTime() - rng() * (options.maxAgeHours ?? 20) * 3_600_000);
  const intentScore = between(rng, template.intentRange[0], template.intentRange[1]);
  const breakdown = scoreLead({
    intentScore,
    postedAt,
    now,
    country: p.country,
    icpCountries: [p.country],
    reachableChannels: countReachableChannels(channels),
  });
  const sourceKind = pick(rng, template.sources);
  const signalId = Math.floor(rng() * 1e9).toString(36);

  return {
    icpSlug,
    company,
    contact,
    lead: {
      company_name: companyName,
      person_name: person,
      person_role: role,
      country: p.country,
      city: place.city,
      intent_type: template.intent,
      intent_score: intentScore,
      urgency: template.urgency,
      lead_score: breakdown.score,
      score_tier: breakdown.tier,
      score_breakdown: breakdown,
      summary: fill(template.summary),
      evidence_quote: fill(template.quote),
      ai_reasoning: "Sample lead generated for testing — not a real business.",
      source_kind: sourceKind,
      source_url: `https://example.com/sample/${sourceKind}/${signalId}`,
      signal_posted_at: postedAt.toISOString(),
      channels: channelList,
      tags: ["sample"],
      is_sample: true,
    },
  };
}

/** Turns a sample bundle into the joined row shape PostgREST returns, then maps it like a real lead. */
export function sampleToFeedLead(bundle: SampleBundle, id: string, createdAt: string): FeedLead {
  const icp = DEMO_ICPS.find((i) => i.slug === bundle.icpSlug) ?? null;
  const row: FeedRow = {
    id,
    created_at: createdAt,
    ...bundle.lead,
    owner_id: null,
    status: "new",
    icp: icp ? { id: icp.id, slug: icp.slug, name: icp.name, color: icp.color } : null,
    company: bundle.company,
    contact: bundle.contact,
  };
  return mapFeedRow(row);
}

/** A believable backlog for demo mode: newest first, spread over the last ~2 days. */
export function generateDemoBacklog(count: number, seed = 7, now = new Date()): FeedLead[] {
  const rng = createRng(seed);
  const leads: FeedLead[] = [];
  for (let i = 0; i < count; i++) {
    const createdAt = new Date(now.getTime() - (i * 47 + rng() * 40) * 60_000);
    const bundle = generateSampleLead(rng, { now: createdAt, maxAgeHours: 10 });
    leads.push(sampleToFeedLead(bundle, `demo-${seed}-${i}`, createdAt.toISOString()));
  }
  return leads;
}
