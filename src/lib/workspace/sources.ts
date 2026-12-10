/** A company's `enrichment` JSON as a list of "this field came from that page" rows. */
export function provenanceList(enrichment: unknown): { field: string; source: string; url: string | null }[] {
  if (!enrichment || typeof enrichment !== "object") return [];
  const out: { field: string; source: string; url: string | null }[] = [];
  for (const [field, value] of Object.entries(enrichment as Record<string, unknown>)) {
    if (field.startsWith("_") || !value || typeof value !== "object") continue;
    const v = value as { url?: unknown; source?: unknown };
    const url = typeof v.url === "string" && /^https?:\/\//i.test(v.url) ? v.url : null;
    const source = typeof v.source === "string" && v.source.trim() ? v.source.trim() : url ? "public web page" : null;
    if (source) out.push({ field: field.replace(/_/g, " "), source, url });
  }
  return out;
}
