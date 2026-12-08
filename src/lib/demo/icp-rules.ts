import type { IcpRule } from "@/lib/pipeline/types";

/**
 * A small, fixed set of ICP keyword rules for demo mode (no database) and unit tests, so tests
 * don't change when the starter ICPs do. The live app always reads ICPs from the database, where
 * they are editable; a new database starts with src/lib/setup/starter-data.ts.
 */
export const DEMO_ICP_RULES: IcpRule[] = [
  {
    id: "icp-solar",
    slug: "solar-usa",
    name: "Solar — USA",
    geography: "USA",
    description: "Solar installers, EPCs and solar sales companies in the USA who need more homeowner/commercial leads.",
    countries: ["US"],
    cities: [],
    industry_keywords: ["solar", "solar installer", "solar installation", "solar company", "solar epc", "residential solar",
      "commercial solar", "photovoltaic", "pv installer", "solar sales", "solar panels", "battery storage"],
    intent_keywords: ["need solar leads", "solar leads", "solar appointments", "facebook ads for solar", "meta ads for solar",
      "solar marketing agency", "lead generation for solar", "media buyer", "meta ads manager", "paid social manager",
      "lead generation specialist", "cost per lead", "leads are too expensive", "bad leads", "shared leads",
      "exclusive solar leads", "appointment setting", "recommend an agency"],
    negative_keywords: ["hire me", "open to work", "looking for work", "for hire", "i am a freelancer", "my services",
      "we offer", "our agency", "dm me for leads", "selling leads", "should i go solar", "quote for my house", "my roof",
      "diy solar", "homeowner"],
    is_active: true,
  },
  {
    id: "icp-interior",
    slug: "interior-design-uae",
    name: "Interior Design — UAE",
    geography: "Dubai / UAE",
    description: "Interior design and fit-out firms in Dubai / UAE that want more project enquiries.",
    countries: ["AE"],
    cities: ["Dubai", "Abu Dhabi", "Sharjah"],
    industry_keywords: ["interior design", "interior designer", "interior design firm", "fit-out", "fitout", "fit out",
      "joinery", "design studio", "villa renovation", "office fit out", "turnkey interiors"],
    intent_keywords: ["need clients", "more clients for interior design", "get more projects", "marketing for interior design",
      "instagram ads", "facebook ads", "meta ads", "lead generation", "agency recommendation",
      "recommend a marketing agency", "hiring digital marketing", "performance marketer", "social media marketing manager"],
    negative_keywords: ["looking for an interior designer", "need an interior designer for my", "hire me", "open to work",
      "internship", "student", "portfolio review", "we offer", "our agency", "freelance designer available"],
    is_active: true,
  },
  {
    id: "icp-realestate",
    slug: "real-estate-uae",
    name: "Real Estate — UAE",
    geography: "Dubai / UAE",
    description: "Real estate brokerages, agents and developers in Dubai / UAE that need buyer and investor leads.",
    countries: ["AE"],
    cities: ["Dubai", "Abu Dhabi", "Sharjah", "Ras Al Khaimah"],
    industry_keywords: ["real estate", "brokerage", "broker", "property", "off-plan", "off plan", "developer", "realtor",
      "rera", "real estate agent", "property management"],
    intent_keywords: ["need real estate leads", "real estate leads dubai", "buyer leads", "off-plan leads",
      "meta ads for off-plan", "facebook ads real estate", "lead generation real estate", "portal leads too expensive",
      "property finder leads", "bayut leads", "hiring performance marketer", "digital marketing manager real estate"],
    negative_keywords: ["looking to buy", "looking to rent", "apartment for rent", "tenant", "golden visa", "hire me",
      "open to work", "we offer", "our agency", "job seeker"],
    is_active: true,
  },
];
