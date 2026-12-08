/** Small text helpers shared by every connector. No HTML ever reaches the database as markup. */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** Turns an HTML fragment into readable plain text (block tags become line breaks). */
export function stripHtml(input: string | null | undefined): string {
  if (!input) return "";
  let s = String(input);
  // Feeds often double-encode their HTML (&lt;p&gt;…), so decode once before stripping.
  if (/&lt;\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<(script|style|noscript|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Cuts on a word boundary and adds an ellipsis when shortened. */
export function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  const cut = input.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function cleanTitle(input: string | null | undefined, max = 300): string | null {
  const text = stripHtml(input).replace(/\s+/g, " ").trim();
  return text ? truncate(text, max) : null;
}

export function cleanBody(input: string | null | undefined, max = 6000): string | null {
  const text = stripHtml(input);
  return text ? truncate(text, max) : null;
}

/** Parses RFC 822 / ISO 8601 / unix-seconds dates; returns null when unknown or absurd. */
export function parseDate(input: unknown, now: Date = new Date()): Date | null {
  if (input === null || input === undefined || input === "") return null;
  let date: Date;
  if (typeof input === "number") date = new Date(input < 1e12 ? input * 1000 : input);
  else date = new Date(String(input).trim());
  const t = date.getTime();
  if (!Number.isFinite(t)) return null;
  // Ignore dates far in the future (bad clocks) or before 2000.
  if (t > now.getTime() + 36 * 3_600_000 || t < Date.UTC(2000, 0, 1)) return null;
  return date;
}
