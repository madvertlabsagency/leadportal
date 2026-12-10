import { readFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CHANNELS, type ContactChannels } from "@/lib/leads/types";
import { DEFAULT_LEAD_QUERY } from "@/lib/outreach/lead-query";
import type { LeadListItem } from "@/lib/outreach/types";
import { csvCell, toCsv } from "./csv";
import { cleanText, toPdf } from "./pdf";
import {
  describeDateRange,
  describeLeadQuery,
  emailType,
  excelSerial,
  EXPORT_COLUMNS,
  exportFileName,
  exportRows,
  formatDateTime,
} from "./table";
import { columnLetter, toXlsx, xmlEscape } from "./xlsx";

const TZ = "Asia/Dubai";

function channels(patch: Partial<ContactChannels> = {}): ContactChannels {
  return { ...(Object.fromEntries(CHANNELS.map((c) => [c, null])) as ContactChannels), ...patch };
}

let n = 0;
function lead(patch: Partial<LeadListItem> = {}): LeadListItem {
  n++;
  return {
    id: `lead-${n}`,
    createdAt: "2026-12-09T21:30:00Z",
    companyName: `Company ${n}`,
    personName: "Layla Saeed",
    personRole: "Founder",
    country: "AE",
    city: "Dubai",
    icp: { id: "icp-1", slug: "re", name: "Real Estate — UAE", color: "#0f6bff" },
    intentType: "looking_for_agency",
    intentScore: 80,
    urgency: "high",
    leadScore: 78,
    scoreTier: "hot",
    summary: "Wants a Meta ads agency for off-plan launches.",
    evidenceQuote: "We need an agency asap",
    sourceKind: "reddit",
    sourceUrl: "https://www.reddit.com/r/example/1",
    signalPostedAt: "2026-12-09T10:00:00Z",
    status: "contacted",
    ownerId: "u1",
    isSample: false,
    channels: channels({
      email: { value: "layla@alnoor.example", href: "mailto:layla@alnoor.example", note: "guessed pattern · unverified" },
      phone: { value: "+97145551217", href: "tel:+97145551217" },
    }),
    enrichment: "done",
    owner: { id: "u1", name: "Sara Khan" },
    outcome: "positive",
    outreachCount: 2,
    lastOutreachAt: "2026-12-10T05:00:00Z",
    lastOutreachPlatform: "whatsapp",
    nextFollowUpAt: null,
    lastActivityAt: null,
    lockedUntil: null,
    lockedBy: null,
    ...patch,
  };
}

const ctx = { baseUrl: "https://portal.example" };

describe("CSV", () => {
  it("neutralises cells a spreadsheet would run as formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://evil\")")).toBe(`"'=HYPERLINK(""http://evil"")"`);
    expect(csvCell("+1+cmd|' /C calc'!A0")).toBe("'+1+cmd|' /C calc'!A0");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tTAB")).toBe("'\tTAB");
    expect(csvCell("＝1+1")).toBe("'＝1+1");
  });

  it("keeps plain phone numbers and negative numbers as they are", () => {
    expect(csvCell("+971 4 555 1217")).toBe("+971 4 555 1217");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell('Acme, "Best" Ltd')).toBe('"Acme, ""Best"" Ltd"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  it("writes a BOM, a header row and local times", () => {
    const csv = toCsv(EXPORT_COLUMNS, exportRows([lead()], ctx), TZ);
    expect(csv.startsWith("﻿Company,Contact name,")).toBe(true);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    // 21:30 UTC on 9 Dec is 01:30 on 10 Dec in Dubai
    expect(lines[1]).toContain("2026-12-10 01:30");
    expect(lines[1]).toContain("Guessed");
    expect(lines[1]).toContain(`https://portal.example/leads/lead-${n}`);
  });
});

describe("export table", () => {
  it("labels email provenance plainly", () => {
    expect(emailType("published on their site")).toBe("Public");
    expect(emailType("guessed pattern · unverified")).toBe("Guessed");
    expect(emailType("guessed pattern · domain accepts mail")).toBe("Guessed (domain takes mail)");
    expect(emailType("company address")).toBe("Company address");
    expect(emailType(undefined)).toBe("Unknown");
  });

  it("converts times to Excel serials in the team's zone", () => {
    expect(excelSerial("1900-01-01T00:00:00Z", "UTC")).toBe(2);
    expect(excelSerial("2026-12-09T21:30:00Z", TZ)).toBeCloseTo(46366 + 1.5 / 24, 6);
    expect(formatDateTime("2026-12-09T21:30:00Z", TZ)).toBe("2026-12-10 01:30");
    expect(excelSerial("not a date", TZ)).toBeNull();
  });

  it("describes the filters a view was exported with", () => {
    const icps = [{ id: "icp-1", slug: "re", name: "Real Estate — UAE", color: "#000" }];
    const team = [{ id: "u2", name: "Omar", role: "sdr" as const, isActive: true }];
    const base = { icps, team, meId: "u1", timeZone: TZ, selection: null };
    expect(describeLeadQuery(DEFAULT_LEAD_QUERY, base)).toEqual([
      { label: "Filters", value: "None (all leads)" },
      { label: "Sorted by", value: "Newest" },
    ]);
    const described = describeLeadQuery({ ...DEFAULT_LEAD_QUERY, icp: "icp-1", tier: "hot", owner: "u2", status: ["new", "contacted"], has: ["email"], q: "solar" }, base);
    expect(described).toEqual(
      expect.arrayContaining([
        { label: "ICP", value: "Real Estate — UAE" },
        { label: "Tier", value: "Hot" },
        { label: "Owner", value: "Omar" },
        { label: "Search", value: "“solar”" },
        { label: "Contact", value: "Has email" },
      ]),
    );
    expect(describeLeadQuery(DEFAULT_LEAD_QUERY, { ...base, selection: 3 })).toEqual([{ label: "Leads", value: "3 selected by hand" }]);
  });

  it("describes the date range from the filter or from the leads", () => {
    expect(describeDateRange({ ...DEFAULT_LEAD_QUERY, from: "2026-11-01", to: "2026-11-30" }, [], TZ)).toBe("1 Nov 2026 – 30 Nov 2026");
    expect(describeDateRange(DEFAULT_LEAD_QUERY, [], TZ)).toBe("All time");
    expect(describeDateRange(DEFAULT_LEAD_QUERY, [lead({ createdAt: "2026-11-02T08:00:00Z" }), lead({ createdAt: "2026-12-01T08:00:00Z" })], TZ)).toBe(
      "Found 2 Nov 2026 – 1 Dec 2026",
    );
  });

  it("names files by date and kind", () => {
    const now = Date.parse("2026-12-09T21:30:00Z");
    expect(exportFileName("xlsx", now, TZ, false)).toBe("madvert-leads-2026-12-10.xlsx");
    expect(exportFileName("pdf", now, TZ, true)).toBe("madvert-selected-leads-2026-12-10.pdf");
  });
});

describe("XLSX", () => {
  it("helpers escape XML and name columns", () => {
    expect(xmlEscape(`<a & "b">\u0001`)).toBe("&lt;a &amp; &quot;b&quot;&gt;");
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(25)).toBe("Z");
    expect(columnLetter(26)).toBe("AA");
    expect(columnLetter(30)).toBe("AE");
  });

  it("builds a workbook with a frozen, filterable Leads sheet and an About sheet", () => {
    const bytes = toXlsx({
      columns: EXPORT_COLUMNS,
      rows: exportRows([lead({ companyName: "=cmd|' /C calc'!A0" }), lead()], ctx),
      timeZone: TZ,
      createdAt: new Date("2026-12-10T00:00:00Z"),
      about: { title: "Madvert Labs — lead export", lines: [{ label: "Leads", value: "2" }] },
    });
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/styles.xml"]));
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:AE3"/>');
    // Text is always an inline string, never a formula.
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain("<t>=cmd|' /C calc'!A0</t>");
    // Dates are numbers with the date style.
    expect(sheet).toMatch(/<c r="X2" s="2"><v>46366\.06/);
    expect(strFromU8(files["xl/workbook.xml"])).toContain('<sheet name="About"');
  });
});

describe("PDF", () => {
  const fontDir = path.join(process.cwd(), "src/lib/export/fonts");
  const assets = {
    regular: new Uint8Array(readFileSync(path.join(fontDir, "Inter-Regular.ttf"))),
    semibold: new Uint8Array(readFileSync(path.join(fontDir, "Inter-SemiBold.ttf"))),
    logo: new Uint8Array(readFileSync(path.join(process.cwd(), "public/icons/icon-192.png"))),
  };

  it("cleans text for the embedded font", () => {
    const supported = new Set([..."Hello World Zoë Łódź?ABC "].map((c) => c.codePointAt(0)!));
    expect(cleanText("Hello\n  World 🚀", supported)).toBe("Hello World");
    expect(cleanText("Zoë", supported)).toBe("Zoë");
    expect(cleanText("مرحبا", supported)).toBe("?????");
    expect(cleanText(null, supported)).toBe("");
  });

  it("renders a multi-page branded report", async () => {
    const leads = Array.from({ length: 30 }, (_, i) =>
      lead({ companyName: i === 0 ? "Société Générale Émirats — Ünïcödé 🚀 مرحبا" : `Company ${i}`, scoreTier: i % 3 === 0 ? "hot" : i % 3 === 1 ? "warm" : "cold" }),
    );
    const bytes = await toPdf({
      leads,
      total: 42,
      title: "Lead report",
      filters: [{ label: "Tier", value: "Hot" }],
      dateRange: "1 Nov 2026 – 30 Nov 2026",
      generatedAt: Date.parse("2026-12-10T08:00:00Z"),
      generatedBy: "Demo Admin",
      timeZone: TZ,
      baseUrl: "https://portal.example",
      assets,
    });
    expect(strFromU8(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(doc.getTitle()).toBe("Madvert Labs — Lead report");
    const [width, height] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect(width).toBeGreaterThan(height);
  });

  it("renders an empty report", async () => {
    const bytes = await toPdf({
      leads: [],
      total: 0,
      title: "Lead report",
      filters: [],
      dateRange: "All time",
      generatedAt: Date.now(),
      generatedBy: "Demo Admin",
      timeZone: TZ,
      baseUrl: "https://portal.example",
      assets: { ...assets, logo: null },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
