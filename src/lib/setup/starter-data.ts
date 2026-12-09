import { DEFAULT_SCORING } from "@/lib/leads/scoring";
import { DEFAULT_AI_SETTINGS } from "@/lib/pipeline/settings";
import { DEFAULT_ENRICHMENT_SETTINGS } from "@/lib/enrich/settings";

/**
 * What a brand-new portal starts with: Madvert Labs' six ICPs (from the ICP playbook), the source
 * connectors and default settings. The app adds these by itself when the database has no ICPs yet
 * (see ensureStarterData), so nobody has to run seed SQL. supabase/seed.sql holds the same ICPs
 * for local development; a unit test keeps the two in step.
 *
 * Everything here is only a starting point: ICPs, sources and settings are all edited in the portal.
 */

export type StarterIcp = {
  slug: string;
  name: string;
  geography: string;
  countries: string[];
  cities: string[];
  industry_keywords: string[];
  intent_keywords: string[];
  negative_keywords: string[];
  description: string;
  color: string;
  sort_order: number;
};

export const STARTER_ICPS: StarterIcp[] = [
  {
    slug: "real-estate",
    name: "Real Estate",
    geography: "Dubai / UAE, UK & USA",
    countries: ["AE", "GB", "US"],
    cities: [
      "Dubai", "Abu Dhabi", "Sharjah", "Ras Al Khaimah", "London", "Manchester",
    ],
    industry_keywords: [
      "real estate", "real estate agency", "real estate brokerage", "brokerage", "broker",
      "property developer", "developer", "off-plan", "off plan", "realtor", "real estate agent",
      "estate agent", "letting agent", "property management", "rera",
    ],
    intent_keywords: [
      "need real estate leads", "buyer leads", "investor leads", "seller leads", "listing leads",
      "off-plan leads", "unqualified leads", "unqualified inquiries", "leads not converting",
      "portal leads too expensive", "property finder leads", "bayut leads", "zillow leads",
      "rightmove leads", "facebook ads real estate", "meta ads for real estate",
      "real estate marketing agency", "lead generation real estate", "crm for real estate",
      "follow up system", "hiring performance marketer", "digital marketing manager real estate",
      "cost per lead", "recommend an agency",
    ],
    negative_keywords: [
      "looking to buy", "looking to rent", "apartment for rent", "room for rent", "tenant",
      "my landlord", "golden visa", "hire me", "open to work", "for hire", "we offer", "our agency",
      "job seeker",
    ],
    description:
      "Established real estate brokerages, agencies and developers (5–100+ staff, $2k–$20k+/month budget) in Dubai/UAE, the UK and the USA. Pain: unqualified inquiries, agents' time wasted, inconsistent investor flow, poor CRM. We offer end-to-end buyer and investor acquisition: ads, landing pages, qualification and CRM.",
    color: "#0ea5a4",
    sort_order: 1,
  },
  {
    slug: "interior-design",
    name: "Interior Design & Fit-Out",
    geography: "Dubai / UAE, USA & UK",
    countries: ["AE", "US", "GB"],
    cities: [
      "Dubai", "Abu Dhabi", "Sharjah", "London",
    ],
    industry_keywords: [
      "interior design", "interior designer", "interior design firm", "interior design studio",
      "fit-out", "fitout", "fit out", "joinery", "design studio", "villa renovation", "office fit out",
      "turnkey interiors", "kitchen design", "design and build",
    ],
    intent_keywords: [
      "need clients", "more clients for interior design", "get more projects", "project enquiries",
      "low quality inquiries", "referrals drying up", "rely on referrals", "portfolio not converting",
      "marketing for interior design", "instagram ads", "facebook ads", "meta ads", "lead generation",
      "recommend a marketing agency", "hiring digital marketing", "performance marketer",
      "social media marketing manager", "high-end clients", "premium clients",
    ],
    negative_keywords: [
      "looking for an interior designer", "need an interior designer for my", "my apartment",
      "my bedroom", "hire me", "open to work", "internship", "student", "portfolio review", "we offer",
      "our agency", "freelance designer available",
    ],
    description:
      "Interior design and fit-out firms (5–100+ staff, $1.5k–$10k+/month budget) in Dubai/UAE, the USA and the UK. Pain: low-quality inquiries, dependence on referrals, inconsistent projects, a website that doesn't convert. We offer premium client acquisition: branding, ads, landing pages and booking systems.",
    color: "#8b5cf6",
    sort_order: 2,
  },
  {
    slug: "solar",
    name: "Solar & Renewable Energy",
    geography: "USA, UK & UAE",
    countries: ["US", "GB", "AE"],
    cities: [],
    industry_keywords: [
      "solar", "solar installer", "solar installation", "solar company", "solar epc",
      "residential solar", "commercial solar", "photovoltaic", "pv installer", "solar sales",
      "solar panels", "battery storage", "renewable energy", "ev charger installer",
    ],
    intent_keywords: [
      "need solar leads", "solar leads", "solar appointments", "facebook ads for solar",
      "meta ads for solar", "solar marketing agency", "lead generation for solar", "media buyer",
      "meta ads manager", "paid social manager", "lead generation specialist", "cost per lead",
      "leads are too expensive", "bad leads", "shared leads", "exclusive solar leads",
      "stop buying leads", "appointment setting", "recommend an agency",
    ],
    negative_keywords: [
      "hire me", "open to work", "looking for work", "for hire", "i am a freelancer", "my services",
      "we offer", "our agency", "dm me for leads", "selling leads", "should i go solar",
      "quote for my house", "my roof", "diy solar", "homeowner",
    ],
    description:
      "Solar and renewable-energy companies (5–100+ staff, $2k–$15k+/month budget) in the USA, UK and UAE. Pain: expensive third-party leads, unqualified homeowners, high competition, inconsistent bookings. We offer exclusive lead-gen funnels, local SEO, paid ads, qualification and appointment booking.",
    color: "#e8a400",
    sort_order: 3,
  },
  {
    slug: "hvac-home-services",
    name: "HVAC & Home Improvement",
    geography: "USA & UK",
    countries: ["US", "GB"],
    cities: [],
    industry_keywords: [
      "hvac", "heating and cooling", "air conditioning", "ac repair", "ac company", "heat pump",
      "boiler", "gas engineer", "plumbing company", "plumber", "roofing company", "roofer",
      "electrician", "home improvement", "remodeling", "remodeling company", "contractor",
      "home services", "garage door", "windows and doors",
    ],
    intent_keywords: [
      "need more calls", "need more jobs", "booked jobs", "slow season", "seasonal demand",
      "missed calls", "google ads for hvac", "local service ads", "angi leads", "homeadvisor leads",
      "thumbtack leads", "checkatrade leads", "leads too expensive", "lead generation for contractors",
      "marketing agency for contractors", "google business profile", "call tracking",
      "need more customers", "recommend a marketing agency",
    ],
    negative_keywords: [
      "my ac", "my furnace", "my boiler", "my house", "homeowner", "quote for my", "diy", "hire me",
      "apprentice", "looking for work", "open to work", "we offer", "our agency",
    ],
    description:
      "HVAC, plumbing, roofing and home-improvement companies (5–100+ staff, $1.5k–$15k+/month budget) in the USA and UK. Pain: inconsistent bookings, seasonal demand, poor local visibility, missed calls, reliance on third-party lead sites. We offer local acquisition: Google Ads, SEO, call tracking, CRM and missed-call automation.",
    color: "#ef4444",
    sort_order: 4,
  },
  {
    slug: "service-businesses",
    name: "Other Service Businesses",
    geography: "UAE & GCC, USA & UK",
    countries: ["AE", "SA", "QA", "KW", "BH", "OM", "US", "GB"],
    cities: [
      "Dubai", "Abu Dhabi", "Riyadh", "Jeddah", "Doha",
    ],
    industry_keywords: [
      "construction company", "contracting company", "maintenance company", "facility management",
      "cleaning company", "consulting firm", "consultancy", "training institute", "education company",
      "academy", "b2b", "manufacturer", "manufacturing company", "logistics company", "clinic",
      "law firm", "accounting firm",
    ],
    intent_keywords: [
      "inconsistent lead flow", "need more clients", "need more b2b leads", "b2b lead generation",
      "marketing agency", "digital marketing agency", "lead generation", "sales pipeline", "crm",
      "marketing automation", "no marketing team", "weak online presence", "hiring marketing manager",
      "recommend an agency",
    ],
    negative_keywords: [
      "hire me", "open to work", "looking for a job", "student", "internship", "for hire", "we offer",
      "our agency",
    ],
    description:
      "Established service businesses (construction, education, consulting, maintenance, B2B manufacturing and similar) in the UAE/GCC, USA and UK. Pain: inconsistent lead flow, marketing and sales not aligned, weak positioning. We offer tailored B2B/B2C acquisition systems: ads, SEO, funnels, CRM and automation.",
    color: "#64748b",
    sort_order: 5,
  },
  {
    slug: "ecommerce-dtc",
    name: "eCommerce & DTC Brands",
    geography: "UAE & GCC, USA & UK",
    countries: ["AE", "SA", "QA", "KW", "BH", "OM", "US", "GB"],
    cities: [],
    industry_keywords: [
      "ecommerce", "e-commerce", "ecom", "dtc", "direct to consumer", "shopify store", "shopify brand",
      "online store", "skincare brand", "beauty brand", "wellness brand", "health brand",
      "supplement brand", "apparel brand", "clothing brand", "fashion brand", "lifestyle brand",
    ],
    intent_keywords: [
      "high cac", "cac too high", "roas dropped", "low roas", "ads not converting", "creative fatigue",
      "conversion rate", "low conversions", "email flows", "klaviyo", "retention",
      "scaling facebook ads", "meta ads agency", "media buyer", "performance marketing agency",
      "attribution", "growth partner", "recommend an agency",
    ],
    negative_keywords: [
      "dropshipping course", "hire me", "open to work", "for hire", "student", "we offer", "our agency",
      "ugc creator available",
    ],
    description:
      "eCommerce and DTC brands (health, skincare, wellness, lifestyle, apparel; $2k–$20k+/month budget) in the UAE/GCC, USA and UK. Pain: high CAC, low conversions, creative fatigue, weak retention, disconnected marketing. We offer full-funnel growth: ads, SEO, CRO, email flows, lifecycle and attribution.",
    color: "#ec4899",
    sort_order: 6,
  },
];

/** Stored AI web search settings; empty weights mean "use the playbook defaults" (see ai-search-plan.ts). */
export const STARTER_AI_SEARCH_CONFIG = { searches_per_run: 3, lookback_days: 7, icps: [] as string[], focus: "" };

/** Stored AI job board search settings (job ads stay up longer, so a 14-day window). */
export const STARTER_AI_JOBS_CONFIG = { searches_per_run: 3, lookback_days: 14, icps: [] as string[], focus: "", extra_sites: [] as string[] };

/** Sources the app keeps present even after setup (a new connector appears without SQL). Existing rows are never changed. */
export const BUILT_IN_SOURCES = [
  { kind: "ai_search", name: "AI web search", is_enabled: true, run_every_minutes: 180, config: STARTER_AI_SEARCH_CONFIG },
  { kind: "ai_jobs", name: "AI job board search", is_enabled: true, run_every_minutes: 360, config: STARTER_AI_JOBS_CONFIG },
];

/** Every connector a new portal lists on Source health. Only the ones that need no setup start switched on. */
export const STARTER_SOURCES = [
  ...BUILT_IN_SOURCES,
  {
    kind: "reddit",
    name: "Reddit — ICP subreddits",
    is_enabled: false,
    run_every_minutes: 15,
    config: {
      subreddits: ["solar", "SolarDIY", "smallbusiness", "Entrepreneur", "PPC", "FacebookAds", "marketing", "forhire", "realtors", "RealEstate", "dubai", "UAE", "InteriorDesign"],
      forhire_hiring_only: true,
      include_new_posts: true,
    },
  },
  { kind: "google_alerts", name: "Google Alerts", is_enabled: false, run_every_minutes: 15, config: { feeds: [] } },
  { kind: "rss", name: "Custom RSS / Atom feeds", is_enabled: false, run_every_minutes: 30, config: { feeds: [] } },
  {
    kind: "ats",
    name: "Public job boards (Greenhouse / Lever / Ashby)",
    is_enabled: false,
    run_every_minutes: 120,
    config: {
      greenhouse: [],
      lever: [],
      ashby: [],
      title_keywords: ["meta ads", "media buyer", "paid social", "performance marketing", "lead generation", "growth marketing", "facebook ads"],
    },
  },
  {
    kind: "hackernews",
    name: "Hacker News (Algolia)",
    is_enabled: false,
    run_every_minutes: 60,
    config: { queries: ["need leads agency", "facebook ads agency", "who is hiring marketing"] },
  },
  { kind: "x", name: "X (Twitter) search — paid API", is_enabled: false, run_every_minutes: 30, config: { queries: [], feature_flag: false } },
  { kind: "manual", name: "Manual capture & bookmarklet", is_enabled: true, run_every_minutes: 1440, config: {} },
];

/** Default settings rows. Inserted only where the key is missing, so edits are never overwritten. */
export const STARTER_SETTINGS = [
  {
    key: "scoring",
    value: DEFAULT_SCORING,
    description: "Lead score = intent × freshness × ICP fit × contactability. Tier thresholds are 0–100.",
  },
  { key: "ai", value: DEFAULT_AI_SETTINGS, description: "Model names, monthly AI budget cap and rules-only fallback." },
  {
    key: "daily_limits",
    value: { linkedin_requests: 20, linkedin_messages: 50, emails: 40, whatsapp: 30, calls: 60 },
    description: "Per-rep daily outreach limits that keep accounts inside platform limits.",
  },
  { key: "follow_up", value: { days_after_first_touch: [3, 7] }, description: "Automatic follow-up task schedule." },
  {
    key: "notifications",
    value: {
      digest_enabled: true,
      digest_hour_local: 8,
      digest_timezone: "Asia/Dubai",
      digest_top_n: 20,
      instant_alert_min_score: 85,
      channels: { email: true, slack: false, telegram: false },
    },
    description: "Morning digest and instant hot-lead alerts.",
  },
  {
    key: "brand",
    value: {
      name: "Madvert Labs",
      tagline: "Digital Marketing & Growth Systems",
      voice: "Friendly, direct and specific. Reference their exact post naturally, offer one concrete idea, no hype.",
    },
    description: "Brand name and voice used in AI outreach drafts and PDF reports.",
  },
  {
    key: "enrichment",
    value: DEFAULT_ENRICHMENT_SETTINGS,
    description:
      "Contact enrichment from public company websites: email guesses, AI team-page reading, web search fallback and its daily cap.",
  },
  {
    key: "assignment",
    value: { mode: "manual", lock_minutes: 120 },
    description:
      "Who gets new leads: manual (reps claim them) or round_robin (shared out among the reps covering each ICP). Lock length in minutes.",
  },
];
