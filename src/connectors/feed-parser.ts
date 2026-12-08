import { XMLParser } from "fast-xml-parser";
import { cleanBody, cleanTitle, parseDate } from "./text";

/** One entry from an RSS 2.0, RSS 1.0 (RDF) or Atom feed, as plain text. */
export type FeedItem = {
  id: string | null;
  title: string | null;
  link: string | null;
  body: string | null;
  author: string | null;
  publishedAt: Date | null;
};

export type ParsedFeed = {
  format: "rss" | "atom" | "rdf";
  title: string | null;
  items: FeedItem[];
};

export class FeedParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedParseError";
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  cdataPropName: false,
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  htmlEntities: false,
  isArray: (name) => ["item", "entry", "link", "category", "author"].includes(name),
});

type Node = Record<string, unknown>;

const asArray = <T>(v: T | T[] | undefined | null): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

/** Text content of a node that may be a string, a number or { "#text": … }. */
function text(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === "object") {
    const node = v as Node;
    if ("#text" in node) return text(node["#text"]);
    if ("name" in node) return text(node.name); // Atom <author><name>
  }
  return null;
}

function atomLink(links: unknown): string | null {
  const list = asArray(links as Node | Node[]);
  const alternate =
    list.find((l) => typeof l === "object" && l && (!("@_rel" in l) || (l as Node)["@_rel"] === "alternate")) ?? list[0];
  if (!alternate) return null;
  if (typeof alternate === "string") return alternate;
  return text((alternate as Node)["@_href"]) ?? text(alternate);
}

function rssLink(links: unknown): string | null {
  for (const l of asArray(links as unknown[])) {
    const href = typeof l === "object" && l ? text((l as Node)["@_href"]) : null;
    const value = href ?? text(l);
    if (value && /^https?:\/\//i.test(value.trim())) return value.trim();
  }
  return null;
}

function stripDoctype(xml: string): string {
  // Entity declarations in a DOCTYPE are never needed for feeds and are a classic XML attack vector.
  return xml.replace(/<!DOCTYPE[\s\S]*?(\[[\s\S]*?\])?\s*>/i, "");
}

export function parseFeed(xml: string, now: Date = new Date()): ParsedFeed {
  if (!xml || !xml.trim()) throw new FeedParseError("The feed is empty");
  if (/^\s*<!doctype html|^\s*<html/i.test(xml)) {
    throw new FeedParseError("This address returns a web page, not an RSS/Atom feed");
  }
  let doc: Node;
  try {
    doc = parser.parse(stripDoctype(xml)) as Node;
  } catch (err) {
    throw new FeedParseError(`Not valid XML: ${err instanceof Error ? err.message : String(err)}`);
  }

  const rss = doc.rss as Node | undefined;
  if (rss?.channel) {
    const channel = asArray(rss.channel as Node | Node[])[0] ?? {};
    return {
      format: "rss",
      title: cleanTitle(text(channel.title)),
      items: asArray(channel.item as Node[]).map((item) => ({
        id: text(item.guid),
        title: cleanTitle(text(item.title)),
        link: rssLink(item.link) ?? (text(item.guid)?.startsWith("http") ? text(item.guid) : null),
        body: cleanBody(text(item["content:encoded"]) ?? text(item.description)),
        author: cleanTitle(text(item["dc:creator"]) ?? text(item.author), 120),
        publishedAt: parseDate(text(item.pubDate) ?? text(item["dc:date"]), now),
      })),
    };
  }

  const feed = doc.feed as Node | undefined;
  if (feed) {
    return {
      format: "atom",
      title: cleanTitle(text(feed.title)),
      items: asArray(feed.entry as Node[]).map((entry) => ({
        id: text(entry.id),
        title: cleanTitle(text(entry.title)),
        link: atomLink(entry.link),
        body: cleanBody(text(entry.content) ?? text(entry.summary)),
        author: cleanTitle(text(asArray(entry.author as Node[])[0]), 120),
        publishedAt: parseDate(text(entry.published) ?? text(entry.updated), now),
      })),
    };
  }

  const rdf = doc["rdf:RDF"] as Node | undefined;
  if (rdf) {
    const channel = (rdf.channel as Node | undefined) ?? {};
    return {
      format: "rdf",
      title: cleanTitle(text(channel.title)),
      items: asArray(rdf.item as Node[]).map((item) => ({
        id: text(item["@_rdf:about"]),
        title: cleanTitle(text(item.title)),
        link: rssLink(item.link),
        body: cleanBody(text(item.description)),
        author: cleanTitle(text(item["dc:creator"]), 120),
        publishedAt: parseDate(text(item["dc:date"]), now),
      })),
    };
  }

  throw new FeedParseError("No RSS or Atom feed found at this address");
}
