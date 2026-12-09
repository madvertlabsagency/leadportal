import { LEAD_STATUSES, scoreTierSchema, type LeadStatus, type ScoreTier } from "@/lib/leads/types";
import { OUTCOMES, type Outcome } from "./constants";

/** The Leads table's filters, kept in the URL so a view can be bookmarked, shared and saved. */
export type LeadQuery = {
  q: string;
  icp: string | null;
  tier: ScoreTier | null;
  status: LeadStatus[];
  /** "all", "me", "unassigned" or a team member id. */
  owner: string;
  source: string | null;
  /** intent = found by the portal, outreach = people the team pitched directly. */
  origin: "all" | "intent" | "outreach";
  has: HasChannel[];
  outcome: Outcome | "none" | null;
  followUp: "due" | null;
  country: string | null;
  /** yyyy-mm-dd, on created_at. */
  from: string | null;
  to: string | null;
  sort: LeadSort;
  page: number;
};

export const HAS_CHANNELS = ["email", "phone", "linkedin", "whatsapp"] as const;
export type HasChannel = (typeof HAS_CHANNELS)[number];
export const LEAD_SORTS = ["newest", "score", "activity", "follow_up"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];
export const SORT_LABELS: Record<LeadSort, string> = {
  newest: "Newest",
  score: "Highest score",
  activity: "Recent activity",
  follow_up: "Follow-up due",
};

export const LEADS_PAGE_SIZE = 50;

export const DEFAULT_LEAD_QUERY: LeadQuery = {
  q: "",
  icp: null,
  tier: null,
  status: [],
  owner: "all",
  source: null,
  origin: "all",
  has: [],
  outcome: null,
  followUp: null,
  country: null,
  from: null,
  to: null,
  sort: "newest",
  page: 1,
};

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(params: Params, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

const ID = /^[A-Za-z0-9-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function list<T extends string>(raw: string | undefined, allowed: readonly T[]): T[] {
  if (!raw) return [];
  return [...new Set(raw.split(",").filter((v): v is T => (allowed as readonly string[]).includes(v)))];
}

/** Reads (and sanitises) the query from URL search params. Unknown values fall back to defaults. */
export function parseLeadQuery(params: Params): LeadQuery {
  const tier = scoreTierSchema.safeParse(get(params, "tier"));
  const owner = get(params, "owner") ?? "all";
  const origin = get(params, "origin");
  const outcome = get(params, "outcome");
  const sort = get(params, "sort");
  const page = Number(get(params, "page"));
  const country = get(params, "country")?.toUpperCase();
  const icp = get(params, "icp");
  const source = get(params, "source");
  const from = get(params, "from");
  const to = get(params, "to");
  return {
    q: (get(params, "q") ?? "").trim().slice(0, 100),
    icp: icp && ID.test(icp) ? icp : null,
    tier: tier.success ? tier.data : null,
    status: list(get(params, "status"), LEAD_STATUSES),
    owner: owner === "me" || owner === "unassigned" || owner === "all" || ID.test(owner) ? owner : "all",
    source: source && /^[a-z0-9_]{1,40}$/.test(source) ? source : null,
    origin: origin === "intent" || origin === "outreach" ? origin : "all",
    has: list(get(params, "has"), HAS_CHANNELS),
    outcome: outcome === "none" || (OUTCOMES as readonly string[]).includes(outcome ?? "") ? (outcome as Outcome | "none") : null,
    followUp: get(params, "followUp") === "due" ? "due" : null,
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    from: from && DATE.test(from) ? from : null,
    to: to && DATE.test(to) ? to : null,
    sort: (LEAD_SORTS as readonly string[]).includes(sort ?? "") ? (sort as LeadSort) : "newest",
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

/** The shortest query string for this view (defaults are left out). */
export function leadQueryToSearch(query: Partial<LeadQuery>): string {
  const q = { ...DEFAULT_LEAD_QUERY, ...query };
  const out = new URLSearchParams();
  if (q.q) out.set("q", q.q);
  if (q.icp) out.set("icp", q.icp);
  if (q.tier) out.set("tier", q.tier);
  if (q.status.length) out.set("status", q.status.join(","));
  if (q.owner !== "all") out.set("owner", q.owner);
  if (q.source) out.set("source", q.source);
  if (q.origin !== "all") out.set("origin", q.origin);
  if (q.has.length) out.set("has", q.has.join(","));
  if (q.outcome) out.set("outcome", q.outcome);
  if (q.followUp) out.set("followUp", q.followUp);
  if (q.country) out.set("country", q.country);
  if (q.from) out.set("from", q.from);
  if (q.to) out.set("to", q.to);
  if (q.sort !== "newest") out.set("sort", q.sort);
  if (q.page > 1) out.set("page", String(q.page));
  return out.toString();
}

export function isFiltered(query: LeadQuery): boolean {
  const { sort: _sort, page: _page, ...rest } = query;
  const { sort: _ds, page: _dp, ...defaults } = DEFAULT_LEAD_QUERY;
  return JSON.stringify(rest) !== JSON.stringify(defaults);
}

/** Start of a yyyy-mm-dd day / start of the next day, as ISO timestamps (UTC). */
export function dayRange(from: string | null, to: string | null): { gte?: string; lt?: string } {
  const range: { gte?: string; lt?: string } = {};
  if (from) range.gte = new Date(`${from}T00:00:00Z`).toISOString();
  if (to) range.lt = new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000).toISOString();
  return range;
}

/** Built-in views shown above the table (saved views come from each person's preferences). */
export const PRESET_VIEWS: { name: string; query: Partial<LeadQuery> }[] = [
  { name: "Hot leads", query: { tier: "hot", status: ["new", "researching"] } },
  { name: "My leads", query: { owner: "me" } },
  { name: "Follow-ups due", query: { followUp: "due", sort: "follow_up" } },
  { name: "Replied", query: { outcome: "positive" } },
  { name: "Unassigned", query: { owner: "unassigned", status: ["new"] } },
  { name: "Pitched outside the portal", query: { origin: "outreach" } },
];
