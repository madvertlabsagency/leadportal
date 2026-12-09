import { z } from "zod";

/** Mirrors the `enrichment` row in the settings table. Every field falls back to a safe default. */
export const enrichmentSettingsSchema = z.object({
  /** Read public company websites for contact details after a lead is saved. */
  enabled: z.boolean().catch(true),
  /** Build one pattern email (e.g. first@company.com) for a decision maker with no published address. */
  guess_emails: z.boolean().catch(true),
  /** Let Claude (the classification model) read team/about pages to find decision makers. */
  ai_people: z.boolean().catch(true),
  /** Use Claude web search when the website or the owner can't be found for free (about $0.02 a company). */
  web_search: z.boolean().catch(true),
  /** Hard cap on enrichment web searches per day (each costs $0.01 plus a few tokens). */
  max_searches_per_day: z.number().int().min(0).max(200).catch(10),
  /** Pages read per company website (homepage + contact/about/team). */
  max_pages_per_site: z.number().int().min(1).max(8).catch(5),
});
export type EnrichmentSettings = z.infer<typeof enrichmentSettingsSchema>;

export const DEFAULT_ENRICHMENT_SETTINGS: EnrichmentSettings = enrichmentSettingsSchema.parse({});

export function parseEnrichmentSettings(value: unknown): EnrichmentSettings {
  return enrichmentSettingsSchema.parse(value && typeof value === "object" ? value : {});
}
