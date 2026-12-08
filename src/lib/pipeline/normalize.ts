import { createHash } from "node:crypto";
import { unwrapGoogleRedirect } from "@/connectors/google-alerts";

/** Query parameters that only track clicks; dropping them makes the same page hash the same. */
const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "igshid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "ref_url",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "si",
  "trk",
  "cmpid",
  "ncid",
  "share_id",
]);

const REDDIT_HOSTS = new Set(["reddit.com", "old.reddit.com", "new.reddit.com", "np.reddit.com", "m.reddit.com"]);

/**
 * Canonical form used for exact dedupe (url_hash). The stored `url` stays as the source gave it.
 * https, lower-case host without www., no fragment, no tracking params, sorted query, no trailing slash.
 */
export function canonicalUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(unwrapGoogleRedirect(raw.trim()));
  } catch {
    return raw.trim().toLowerCase();
  }
  let host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (REDDIT_HOSTS.has(host)) host = "reddit.com";
  const params = [...url.searchParams.entries()]
    .filter(([key]) => !key.toLowerCase().startsWith("utm_") && !TRACKING_PARAMS.has(key.toLowerCase()))
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  let path = url.pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");
  const port = url.port && url.port !== "443" && url.port !== "80" ? `:${url.port}` : "";
  return `https://${host}${port}${path}${query}`;
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function urlHash(raw: string): string {
  return sha256(canonicalUrl(raw));
}

/** Lower-case words only: no URLs, punctuation, emoji or extra whitespace. Keeps any script (Arabic too). */
export function normalizeText(...parts: (string | null | undefined)[]): string {
  return parts
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Exact-text dedupe hash; null for very short texts, which collide too easily ("Hiring!"). */
export function contentHash(title: string | null, body: string | null): string | null {
  const text = normalizeText(title, body);
  return text.length >= 40 ? sha256(text) : null;
}
