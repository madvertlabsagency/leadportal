import { decodeEntities } from "@/connectors/text";

/**
 * Tiny, dependency-free readers for public company web pages. They only pull out what enrichment
 * needs (visible text lines, links, meta tags, JSON-LD); nothing here ever executes page code.
 */

export type PageLink = {
  /** Absolute URL, or a mailto:/tel:/whatsapp: URI. */
  url: string;
  /** Anchor text, or the aria-label/title of an icon link. */
  text: string;
  /** Character offset of the link in the HTML (used to pair team members with their links). */
  at: number;
};

const BLOCK_TAGS =
  /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|table|section|article|header|footer|aside|nav|main|address|figure|figcaption|blockquote|dd|dt|dl|hr|button|label|option)\b[^>]*>/gi;

/** Removes script/style/svg/template blocks and comments (idempotent, so offsets stay stable). */
export function withoutCode(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|canvas)\b[\s\S]*?<\/\1\s*>/gi, " ");
}

/** Attributes of one opening tag, names lower-cased and values entity-decoded. */
export function tagAttributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = tag.replace(/^<\s*[a-z0-9-]+/i, "");
  for (const m of body.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "").trim();
  }
  return out;
}

/** Visible text, one trimmed line per block element. */
export function visibleLines(html: string, maxLines = 4000): string[] {
  const text = decodeEntities(
    withoutCode(html)
      .replace(/<head\b[\s\S]*?<\/head\s*>/i, " ")
      .replace(BLOCK_TAGS, "\n")
      .replace(/<[^>]+>/g, " "),
  );
  const lines: string[] = [];
  for (const raw of text.split(/\n/)) {
    const line = raw.replace(/[\s ​]+/g, " ").trim();
    if (line) lines.push(line);
    if (lines.length >= maxLines) break;
  }
  return lines;
}

const SAFE_SCHEMES = /^(https?:|mailto:|tel:|whatsapp:)/i;

/** Every link on the page, resolved against the page URL. */
export function pageLinks(html: string, baseUrl: string): PageLink[] {
  const links: PageLink[] = [];
  const source = withoutCode(html);
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const m of source.matchAll(re)) {
    const attrs = tagAttributes(`<a ${m[1]}>`);
    const href = attrs.href?.trim();
    if (!href || href.startsWith("#") || /^javascript:/i.test(href)) continue;
    let url: string;
    try {
      url = SAFE_SCHEMES.test(href) ? href : new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    if (!SAFE_SCHEMES.test(url)) continue;
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    links.push({ url, text: (label || attrs["aria-label"] || attrs.title || "").slice(0, 200), at: m.index ?? 0 });
    if (links.length >= 1500) break;
  }
  return links;
}

/** `<meta name|property="…" content="…">` values by lower-cased key. */
export function metaTags(html: string): Map<string, string> {
  const out = new Map<string, string>();
  const head = html.slice(0, 200_000);
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = tagAttributes(m[0]);
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop ?? "").toLowerCase();
    if (key && attrs.content && !out.has(key)) out.set(key, attrs.content.replace(/\s+/g, " ").trim());
  }
  return out;
}

export function pageTitle(html: string): string | null {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html.slice(0, 200_000));
  if (!m) return null;
  const title = decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  return title ? title.slice(0, 300) : null;
}

/** Every JSON-LD node on the page, with @graph and arrays flattened. Malformed blocks are skipped. */
export function jsonLdNodes(html: string): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const visit = (value: unknown, depth: number) => {
    if (depth > 6 || nodes.length > 200) return;
    if (Array.isArray(value)) {
      for (const v of value) visit(v, depth + 1);
      return;
    }
    if (value && typeof value === "object") {
      const node = value as Record<string, unknown>;
      nodes.push(node);
      if (node["@graph"]) visit(node["@graph"], depth + 1);
    }
  };
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const raw = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, "");
    try {
      visit(JSON.parse(raw), 0);
    } catch {
      // Some sites ship invalid JSON-LD; ignore it rather than guess.
    }
  }
  return nodes;
}

/** JSON-LD `@type` as a list of lower-cased names. */
export function ldTypes(node: Record<string, unknown>): string[] {
  const t = node["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase());
}

/** A JSON-LD value as plain strings (handles strings, arrays and {name}/{@id}/{url} objects). */
export function ldStrings(value: unknown, key: "name" | "url" | "@id" = "name"): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === "string") return [value.trim()].filter(Boolean);
  if (Array.isArray(value)) return value.flatMap((v) => ldStrings(v, key));
  if (typeof value === "object") {
    const v = (value as Record<string, unknown>)[key];
    return typeof v === "string" && v.trim() ? [v.trim()] : [];
  }
  return [];
}
