import fontkit from "@pdf-lib/fontkit";
import { PDFArray, PDFDocument, PDFName, PDFString, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { countryName, STATUS_LABELS, TIER_LABELS } from "@/lib/leads/format";
import type { LeadListItem } from "@/lib/outreach/types";
import { COMPLIANCE_NOTE, emailType, formatDay } from "./table";

/**
 * The branded lead report: A4 landscape, logo and title, the filters and date range it was made
 * with, a few totals, then one block per lead (company and contact, ICP, score, stage, owner,
 * best contact, location, date found and the reason it was flagged).
 */

export type PdfAssets = { regular: Uint8Array; semibold: Uint8Array; logo: Uint8Array | null };
export type PdfReportInput = {
  leads: LeadListItem[];
  /** How many leads matched (may be more than were included). */
  total: number;
  title: string;
  filters: { label: string; value: string }[];
  dateRange: string;
  generatedAt: number;
  generatedBy: string;
  timeZone: string;
  baseUrl: string;
  assets: PdfAssets;
};

const PAGE = { width: 841.89, height: 595.28 };
const MARGIN = 36;
const CONTENT_W = PAGE.width - MARGIN * 2;

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = {
  ink: hex("#0b1220"),
  text: hex("#1d2433"),
  muted: hex("#5b6578"),
  subtle: hex("#8a93a5"),
  border: hex("#e3e9f2"),
  tint: hex("#f5f8fc"),
  zebra: hex("#fafbfd"),
  brand: hex("#0f6bff"),
  white: rgb(1, 1, 1),
};
const TIER = {
  hot: { fill: hex("#fde4e0"), text: hex("#b42318") },
  warm: { fill: hex("#fef0d4"), text: hex("#92400e") },
  cold: { fill: hex("#eef1f5"), text: hex("#475467") },
} as const;

/** Country names too long for the Location column. */
const SHORT_COUNTRY: Record<string, string> = { AE: "UAE", US: "USA", GB: "UK", SA: "Saudi Arabia" };

type Fonts = { regular: PDFFont; semibold: PDFFont; supported: Set<number> };
type Clean = (text: string | null | undefined) => string;

const EMOJI = /\p{Extended_Pictographic}|‍|[︀-️]/gu;

/** Makes text safe for the embedded font: one line, no emoji, "?" for scripts the font lacks. */
export function cleanText(text: string | null | undefined, supported: Set<number>): string {
  if (!text) return "";
  const flat = text.normalize("NFC").replace(EMOJI, "").replace(/\s+/g, " ").trim();
  let out = "";
  for (const ch of flat) {
    const code = ch.codePointAt(0)!;
    if (supported.has(code)) out += ch;
    else {
      const base = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      out += base && [...base].every((b) => supported.has(b.codePointAt(0)!)) ? base : "?";
    }
  }
  return out;
}

/** Shortens text with an ellipsis until it fits the width. */
export function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (!text || font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(`${text.slice(0, mid).trimEnd()}…`, size) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : "";
}

/** Splits text into at most `maxLines` lines that fit the width, the last one ellipsised. */
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number, maxLines: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = words[i];
    if (lines.length === maxLines - 1) {
      lines.push(fitText(words.slice(i).join(" "), font, size, maxWidth));
      return lines;
    }
  }
  if (line) lines.push(fitText(line, font, size, maxWidth));
  return lines.slice(0, maxLines);
}

function roundedRect(page: PDFPage, x: number, top: number, w: number, h: number, r: number, opts: { fill?: RGB; border?: RGB }) {
  const rr = Math.min(r, w / 2, h / 2);
  const path = `M ${rr} 0 H ${w - rr} A ${rr} ${rr} 0 0 1 ${w} ${rr} V ${h - rr} A ${rr} ${rr} 0 0 1 ${w - rr} ${h} H ${rr} A ${rr} ${rr} 0 0 1 0 ${h - rr} V ${rr} A ${rr} ${rr} 0 0 1 ${rr} 0 Z`;
  page.drawSvgPath(path, { x, y: top, color: opts.fill, borderColor: opts.border, borderWidth: opts.border ? 0.75 : 0 });
}

function addLink(doc: PDFDocument, page: PDFPage, rect: [number, number, number, number], url: string) {
  if (!/^https?:\/\/[\x21-\x7e]+$/.test(url)) return;
  const annot = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: rect,
      Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
    }),
  );
  const existing = page.node.lookup(PDFName.of("Annots"));
  if (existing instanceof PDFArray) existing.push(annot);
  else page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
}

// ---- Table layout

type Col = { key: string; header: string; width: number };
const COLS: Col[] = [
  { key: "lead", header: "Company and contact", width: 188 },
  { key: "icp", header: "ICP", width: 92 },
  { key: "score", header: "Score", width: 46 },
  { key: "stage", header: "Stage", width: 78 },
  { key: "owner", header: "Owner", width: 76 },
  { key: "contact", header: "Best contact", width: 150 },
  { key: "location", header: "Location", width: 80 },
  { key: "found", header: "Found", width: 59.89 },
];
const PAD = 6;
const ROW_H = 44;
const HEADER_ROW_H = 20;
const FOOTER_H = 22;

function colX(index: number): number {
  return MARGIN + COLS.slice(0, index).reduce((n, c) => n + c.width, 0);
}

export async function toPdf(input: PdfReportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // The fonts are already cut down to Latin, Greek and Cyrillic, so they're embedded whole.
  const regular = await doc.embedFont(input.assets.regular, { subset: false });
  const semibold = await doc.embedFont(input.assets.semibold, { subset: false });
  const boldChars = new Set(semibold.getCharacterSet());
  const supported = new Set(regular.getCharacterSet().filter((c) => boldChars.has(c)));
  const fonts: Fonts = { regular, semibold, supported };
  const logo = input.assets.logo ? await doc.embedPng(input.assets.logo).catch(() => null) : null;
  const t: Clean = (s) => cleanText(s, supported);

  doc.setTitle(`Madvert Labs — ${input.title}`);
  doc.setAuthor(t(input.generatedBy));
  doc.setCreator("Madvert Labs Lead Portal");
  doc.setProducer("Madvert Labs Lead Portal");
  doc.setCreationDate(new Date(input.generatedAt));

  let page = doc.addPage([PAGE.width, PAGE.height]);
  let y = drawReportHeader(page, fonts, logo, input, t);
  y = drawTableHeader(page, fonts, y);

  if (!input.leads.length) {
    page.drawText("No leads match this view.", { x: MARGIN + PAD, y: y - 24, size: 10, font: regular, color: C.muted });
  }

  input.leads.forEach((lead, i) => {
    if (y - ROW_H < MARGIN + FOOTER_H) {
      page = doc.addPage([PAGE.width, PAGE.height]);
      y = drawContinuationHeader(page, fonts, logo, input, t);
      y = drawTableHeader(page, fonts, y);
    }
    drawLeadRow(doc, page, fonts, lead, y, i, input, t);
    y -= ROW_H;
  });

  const pages = doc.getPages();
  pages.forEach((p, i) => drawFooter(p, fonts, i + 1, pages.length, t));
  return doc.save({ useObjectStreams: true });
}

function drawBrand(page: PDFPage, fonts: Fonts, logo: PDFImage | null, top: number, size: number) {
  let x = MARGIN;
  if (logo) {
    page.drawImage(logo, { x, y: top - size, width: size, height: size });
    x += size + 8;
  }
  const brandSize = size * 0.46;
  page.drawText("MADVERT", { x, y: top - size * 0.52, size: brandSize, font: fonts.semibold, color: C.ink });
  page.drawText("LABS", { x: x + fonts.semibold.widthOfTextAtSize("MADVERT ", brandSize), y: top - size * 0.52, size: brandSize, font: fonts.semibold, color: C.brand });
  page.drawText("Intent Lead Portal", { x, y: top - size * 0.9, size: brandSize * 0.62, font: fonts.regular, color: C.muted });
}

function drawReportHeader(page: PDFPage, fonts: Fonts, logo: PDFImage | null, input: PdfReportInput, t: Clean): number {
  const top = PAGE.height - MARGIN;
  drawBrand(page, fonts, logo, top, 30);

  const title = t(input.title);
  page.drawText(title, { x: PAGE.width - MARGIN - fonts.semibold.widthOfTextAtSize(title, 17), y: top - 15, size: 17, font: fonts.semibold, color: C.ink });
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: input.timeZone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(input.generatedAt);
  const meta = t(`Generated ${when} (${input.timeZone}) · by ${input.generatedBy}`);
  page.drawText(meta, { x: PAGE.width - MARGIN - fonts.regular.widthOfTextAtSize(meta, 8), y: top - 28, size: 8, font: fonts.regular, color: C.muted });

  // Summary panel: date range, filters, totals.
  const panelTop = top - 44;
  const filterText = input.filters.map((f) => `${f.label}: ${f.value}`).join("   ·   ");
  const filterLines = wrapText(t(filterText), fonts.regular, 8.5, CONTENT_W - 24, 2);
  const counts = { hot: 0, warm: 0, cold: 0 };
  let withEmail = 0;
  let withPhone = 0;
  for (const lead of input.leads) {
    counts[lead.scoreTier]++;
    if (lead.channels.email) withEmail++;
    if (lead.channels.phone || lead.channels.whatsapp) withPhone++;
  }
  const truncated = input.total > input.leads.length;
  const panelH = 30 + filterLines.length * 11 + (truncated ? 12 : 0);
  roundedRect(page, MARGIN, panelTop, CONTENT_W, panelH, 8, { fill: C.tint, border: C.border });

  let ty = panelTop - 16;
  page.drawText("Date range", { x: MARGIN + 12, y: ty, size: 7.5, font: fonts.semibold, color: C.subtle });
  page.drawText(t(input.dateRange), { x: MARGIN + 62, y: ty, size: 9, font: fonts.semibold, color: C.ink });

  // Totals, right-aligned on the first line.
  const stats: [string, string][] = [
    ["Leads", String(input.total)],
    ["Hot", String(counts.hot)],
    ["Warm", String(counts.warm)],
    ["Cold", String(counts.cold)],
    ["With email", String(withEmail)],
    ["With phone", String(withPhone)],
  ];
  let sx = PAGE.width - MARGIN - 12;
  for (const [label, value] of [...stats].reverse()) {
    const vw = fonts.semibold.widthOfTextAtSize(value, 9);
    sx -= vw;
    page.drawText(value, { x: sx, y: ty, size: 9, font: fonts.semibold, color: C.ink });
    const lw = fonts.regular.widthOfTextAtSize(label, 8);
    sx -= lw + 4;
    page.drawText(label, { x: sx, y: ty, size: 8, font: fonts.regular, color: C.muted });
    sx -= 14;
  }

  ty -= 15;
  for (const line of filterLines) {
    page.drawText(line, { x: MARGIN + 12, y: ty, size: 8.5, font: fonts.regular, color: C.text });
    ty -= 11;
  }
  if (truncated) {
    page.drawText(t(`Showing the first ${input.leads.length} of ${input.total} leads. Narrow the filters, or export to Excel for every lead.`), {
      x: MARGIN + 12,
      y: ty,
      size: 8,
      font: fonts.semibold,
      color: hex("#92400e"),
    });
  }
  return panelTop - panelH - 12;
}

function drawContinuationHeader(page: PDFPage, fonts: Fonts, logo: PDFImage | null, input: PdfReportInput, t: Clean): number {
  const top = PAGE.height - MARGIN;
  drawBrand(page, fonts, logo, top, 22);
  const right = t(`${input.title} · ${input.dateRange}`);
  page.drawText(right, { x: PAGE.width - MARGIN - fonts.regular.widthOfTextAtSize(right, 8.5), y: top - 13, size: 8.5, font: fonts.regular, color: C.muted });
  return top - 34;
}

function drawTableHeader(page: PDFPage, fonts: Fonts, top: number): number {
  page.drawRectangle({ x: MARGIN, y: top - HEADER_ROW_H, width: CONTENT_W, height: HEADER_ROW_H, color: C.ink });
  COLS.forEach((col, i) => {
    page.drawText(col.header.toUpperCase(), { x: colX(i) + PAD, y: top - 13.5, size: 7, font: fonts.semibold, color: C.white });
  });
  return top - HEADER_ROW_H;
}

function drawLeadRow(doc: PDFDocument, page: PDFPage, fonts: Fonts, lead: LeadListItem, top: number, index: number, input: PdfReportInput, t: Clean) {
  const bottom = top - ROW_H;
  if (index % 2 === 1) page.drawRectangle({ x: MARGIN, y: bottom, width: CONTENT_W, height: ROW_H, color: C.zebra });
  page.drawLine({ start: { x: MARGIN, y: bottom }, end: { x: MARGIN + CONTENT_W, y: bottom }, thickness: 0.5, color: C.border });

  const line1 = top - 12;
  const line2 = top - 23;
  const line3 = top - 35;
  const cell = (i: number) => ({ x: colX(i) + PAD, w: COLS[i].width - PAD * 2 });

  // Company and contact (the company name links to the lead in the portal).
  {
    const { x, w } = cell(0);
    const company = fitText(t(lead.companyName) || t(lead.personName) || "Unnamed lead", fonts.semibold, 9, w);
    page.drawText(company, { x, y: line1, size: 9, font: fonts.semibold, color: C.ink });
    addLink(doc, page, [x, line1 - 2, x + fonts.semibold.widthOfTextAtSize(company, 9), line1 + 9], `${input.baseUrl}/leads/${lead.id}`);
    const person = [lead.companyName ? lead.personName : null, lead.personRole].filter(Boolean).join(" · ");
    if (person) page.drawText(fitText(t(person), fonts.regular, 8, w), { x, y: line2, size: 8, font: fonts.regular, color: C.muted });
  }
  // ICP (long names take two lines)
  {
    const { x, w } = cell(1);
    const [first, second] = wrapText(t(lead.icp?.name) || "—", fonts.regular, 8.5, w, 2);
    page.drawText(first ?? "—", { x, y: line1, size: 8.5, font: fonts.regular, color: C.text });
    if (second) page.drawText(second, { x, y: line2, size: 8.5, font: fonts.regular, color: C.text });
  }
  // Score pill
  {
    const { x } = cell(2);
    const tier = TIER[lead.scoreTier];
    const label = String(lead.leadScore);
    const pillW = Math.max(26, fonts.semibold.widthOfTextAtSize(label, 8.5) + 12);
    roundedRect(page, x, line1 + 9, pillW, 13, 6.5, { fill: tier.fill });
    page.drawText(label, { x: x + (pillW - fonts.semibold.widthOfTextAtSize(label, 8.5)) / 2, y: line1 - 0.5, size: 8.5, font: fonts.semibold, color: tier.text });
    page.drawText(TIER_LABELS[lead.scoreTier], { x, y: line2 - 1, size: 7.5, font: fonts.regular, color: C.muted });
  }
  // Stage
  {
    const { x, w } = cell(3);
    page.drawText(fitText(STATUS_LABELS[lead.status], fonts.regular, 8.5, w), { x, y: line1, size: 8.5, font: fonts.regular, color: C.text });
  }
  // Owner
  {
    const { x, w } = cell(4);
    page.drawText(fitText(t(lead.owner?.name) || "Unassigned", fonts.regular, 8.5, w), { x, y: line1, size: 8.5, font: fonts.regular, color: lead.owner ? C.text : C.subtle });
  }
  // Best contact: email (saying so when it's a guess), then phone or WhatsApp.
  {
    const { x, w } = cell(5);
    const email = lead.channels.email;
    if (email) {
      const kind = emailType(email.note);
      const suffix = kind.startsWith("Guessed") ? " (guessed)" : "";
      page.drawText(fitText(t(email.value) + suffix, fonts.regular, 8.5, w), { x, y: line1, size: 8.5, font: fonts.regular, color: C.text });
    }
    const phone = lead.channels.phone?.value ?? (lead.channels.whatsapp ? `WhatsApp ${lead.channels.whatsapp.value}` : null);
    if (phone) page.drawText(fitText(t(phone), fonts.regular, 8, w), { x, y: email ? line2 : line1, size: 8, font: fonts.regular, color: email ? C.muted : C.text });
    if (!email && !phone) page.drawText(lead.channels.linkedin ? "LinkedIn only" : "—", { x, y: line1, size: 8.5, font: fonts.regular, color: C.subtle });
  }
  // Location
  {
    const { x, w } = cell(6);
    const country = lead.country ? (SHORT_COUNTRY[lead.country.toUpperCase()] ?? countryName(lead.country)) : "";
    page.drawText(fitText(t(country) || "—", fonts.regular, 8.5, w), { x, y: line1, size: 8.5, font: fonts.regular, color: C.text });
    if (lead.city) page.drawText(fitText(t(lead.city), fonts.regular, 8, w), { x, y: line2, size: 8, font: fonts.regular, color: C.muted });
  }
  // Found
  {
    const { x, w } = cell(7);
    page.drawText(fitText(formatDay(lead.createdAt, input.timeZone), fonts.regular, 8, w), { x, y: line1, size: 8, font: fonts.regular, color: C.text });
  }
  // Why it was flagged, across the whole row.
  const why = t(lead.summary || lead.evidenceQuote);
  if (why) {
    const { x } = cell(0);
    page.drawText(fitText(why, fonts.regular, 7.5, CONTENT_W - PAD * 2), { x, y: line3, size: 7.5, font: fonts.regular, color: C.muted });
  }
}

function drawFooter(page: PDFPage, fonts: Fonts, n: number, of: number, t: Clean) {
  const y = MARGIN - 6;
  page.drawLine({ start: { x: MARGIN, y: y + 12 }, end: { x: PAGE.width - MARGIN, y: y + 12 }, thickness: 0.5, color: C.border });
  const label = `Page ${n} of ${of}`;
  page.drawText(label, { x: PAGE.width - MARGIN - fonts.regular.widthOfTextAtSize(label, 7.5), y, size: 7.5, font: fonts.regular, color: C.muted });
  page.drawText(fitText(t(`Madvert Labs · Confidential. ${COMPLIANCE_NOTE}`), fonts.regular, 7, CONTENT_W - 80), { x: MARGIN, y, size: 7, font: fonts.regular, color: C.subtle });
}
