import { truncate } from "@/connectors/text";
import type { PrefilterResult } from "./prefilter";
import type { Classification } from "./types";

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** At most `maxWords` words, cut on word boundaries. */
export function limitWords(text: string, maxWords = 25): string {
  const words = text.trim().split(/\s+/);
  return words.length <= maxWords ? words.join(" ") : `${words.slice(0, maxWords).join(" ")}…`;
}

/** The first sentence that contains one of the phrases that matched, as a ≤25-word verbatim quote. */
export function pickEvidence(title: string | null, body: string | null, phrases: string[]): string | null {
  const sentences = [...(title ? [title] : []), ...splitSentences(body ?? "")];
  const lowered = phrases.map((p) => p.toLowerCase());
  const hit = sentences.find((s) => lowered.some((p) => s.toLowerCase().includes(p)));
  return hit ? limitWords(hit) : null;
}

/** Turns the keyword screen into a full classification (used in rules-only mode and as the AI fallback). */
export function rulesClassification(
  signal: { title: string | null; body: string | null },
  pre: PrefilterResult,
): Classification {
  const strongPhrases = Object.values(pre.genericIntent).flat();
  const evidence = pickEvidence(signal.title, signal.body, [...strongPhrases, ...(pre.best?.intent ?? []), ...pre.marketing]);
  const city = pre.places.find((p) => p.isCity) ?? null;
  const countryFromPlaces = pre.places[0]?.country ?? null;
  const firstLine = (signal.title || splitSentences(signal.body ?? "")[0] || "Untitled signal").replace(/\s+/g, " ");

  return {
    engine: "rules",
    model: null,
    isRelevant: pre.pass,
    posterType: pre.sellers.length > 0 && strongPhrases.length === 0 ? "agency_or_vendor" : "unknown",
    icpSlug: pre.best?.icp.slug ?? null,
    intentType: pre.rules.intentType,
    intentScore: pre.rules.intentScore,
    urgency: pre.rules.urgency,
    companyName: null,
    companyWebsite: null,
    personName: null,
    personRole: null,
    country: countryFromPlaces,
    city: city ? city.name.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : null,
    email: null,
    phone: null,
    summary: truncate(firstLine, 140),
    evidenceQuote: evidence,
    reasoning: pre.pass
      ? `Keyword rules: ${[...strongPhrases.slice(0, 3), ...(pre.best?.industry.slice(0, 2) ?? [])].join(", ")}.`
      : (pre.reason ?? "No match"),
  };
}
