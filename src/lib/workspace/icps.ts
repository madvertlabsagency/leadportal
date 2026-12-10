import { z } from "zod";

/** A full ICP row, as the Settings editor shows it. */
export type IcpRecord = {
  id: string;
  slug: string;
  name: string;
  geography: string;
  countries: string[];
  cities: string[];
  industryKeywords: string[];
  intentKeywords: string[];
  negativeKeywords: string[];
  description: string;
  color: string;
  isActive: boolean;
  sortOrder: number;
  /** Leads found for this ICP in the last 30 days (null when unknown). */
  leads30d: number | null;
};

/** Distinct, readable ICP colours (also used for chart series). */
export const ICP_COLORS = ["#0ea5a4", "#8b5cf6", "#e8a400", "#ef4444", "#2563eb", "#db2777", "#16a34a", "#ea580c", "#0891b2", "#64748b"] as const;

const MAX_KEYWORDS = 200;

/** Turns a textarea (one per line, or comma-separated) into a clean, de-duplicated list. */
export function parseList(value: string | readonly string[], max = MAX_KEYWORDS): string[] {
  const parts = typeof value === "string" ? value.split(/[\n,;]+/) : value;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const item = part.replace(/\s+/g, " ").trim().slice(0, 80);
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/** "Dental clinics — UK" → "dental-clinics-uk". Matches the icps.slug check constraint. */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "icp";
}

const COUNTRY = /^[A-Z]{2}$/;
const keywordList = (label: string, min = 0) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => parseList(v))
    .refine((v) => v.length >= min, `Add at least ${min} ${label}`);

export const icpInputSchema = z.object({
  id: z.string().min(1).nullable(),
  name: z.string().trim().min(2, "Give the ICP a name (2–80 characters)").max(80, "Give the ICP a name (2–80 characters)"),
  geography: z.string().trim().min(2, "Describe where they are, e.g. Dubai / UAE").max(120),
  countries: z
    .union([z.string(), z.array(z.string())])
    .transform((v) => parseList(v, 60).map((c) => c.toUpperCase()))
    .refine((v) => v.every((c) => COUNTRY.test(c)), "Use two-letter country codes, e.g. AE, US, GB"),
  cities: keywordList("cities").transform((v) => v.slice(0, 60)),
  industryKeywords: keywordList("industry keyword", 1),
  intentKeywords: keywordList("intent keyword", 1),
  negativeKeywords: keywordList("negative keywords"),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters").default(""),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour"),
  isActive: z.boolean(),
});
export type IcpInput = z.input<typeof icpInputSchema>;
export type IcpData = z.output<typeof icpInputSchema>;

/** Database columns for an insert/update. */
export function icpColumns(data: IcpData) {
  return {
    name: data.name,
    geography: data.geography,
    countries: data.countries,
    cities: data.cities,
    industry_keywords: data.industryKeywords,
    intent_keywords: data.intentKeywords,
    negative_keywords: data.negativeKeywords,
    description: data.description || null,
    color: data.color,
    is_active: data.isActive,
  };
}

const rowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  geography: z.string().nullable().catch(""),
  countries: z.array(z.string()).nullable().catch([]),
  cities: z.array(z.string()).nullable().catch([]),
  industry_keywords: z.array(z.string()).nullable().catch([]),
  intent_keywords: z.array(z.string()).nullable().catch([]),
  negative_keywords: z.array(z.string()).nullable().catch([]),
  description: z.string().nullable().catch(""),
  color: z.string().catch("#0f6bff"),
  is_active: z.boolean().catch(true),
  sort_order: z.number().catch(0),
});

export function mapIcpRow(row: unknown, leads30d: number | null = null): IcpRecord | null {
  const r = rowSchema.safeParse(row);
  if (!r.success) return null;
  const d = r.data;
  return {
    id: d.id,
    slug: d.slug,
    name: d.name,
    geography: d.geography ?? "",
    countries: d.countries ?? [],
    cities: d.cities ?? [],
    industryKeywords: d.industry_keywords ?? [],
    intentKeywords: d.intent_keywords ?? [],
    negativeKeywords: d.negative_keywords ?? [],
    description: d.description ?? "",
    color: d.color,
    isActive: d.is_active,
    sortOrder: d.sort_order,
    leads30d,
  };
}

/** A slug that isn't taken yet: "dental-uk", "dental-uk-2", … */
export function uniqueSlug(name: string, taken: Iterable<string>): string {
  const base = slugify(name);
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now().toString(36)}`;
}
