import { strToU8, zipSync } from "fflate";
import { excelSerial, type ExportColumn, type ExportValue } from "./table";

/**
 * A small, dependency-light .xlsx writer: one data sheet with a bold frozen header, filters,
 * column widths and real date cells, plus an "About" sheet describing the export.
 * Text is written as inline strings, so nothing in a cell is ever run as a formula.
 */

// XML 1.0 forbids most control characters; lone surrogates would corrupt the file too.
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** Excel's limit for one cell. */
const MAX_CELL = 32_767;

export function xmlEscape(text: string): string {
  return text
    .replace(INVALID_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 0 → "A", 25 → "Z", 26 → "AA" */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const STYLE = { normal: 0, header: 1, date: 2, wrap: 3, title: 4, label: 5 } as const;

function textCell(ref: string, value: string, style: number = STYLE.normal): string {
  const text = xmlEscape(value.length > MAX_CELL ? value.slice(0, MAX_CELL) : value);
  const space = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : "";
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t${space}>${text}</t></is></c>`;
}

function numberCell(ref: string, value: number, style: number = STYLE.normal): string {
  return `<c r="${ref}"${style ? ` s="${style}"` : ""}><v>${value}</v></c>`;
}

function dataSheet(columns: ExportColumn[], rows: ExportValue[][], timeZone: string): string {
  const lastCol = columnLetter(Math.max(0, columns.length - 1));
  const lastRow = rows.length + 1;
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  out.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">');
  out.push(`<dimension ref="A1:${lastCol}${lastRow}"/>`);
  out.push('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>');
  out.push('<sheetFormatPr defaultRowHeight="15"/>');
  out.push("<cols>");
  columns.forEach((c, i) => out.push(`<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`));
  out.push("</cols><sheetData>");
  out.push(`<row r="1">${columns.map((c, i) => textCell(`${columnLetter(i)}1`, c.header, STYLE.header)).join("")}</row>`);
  rows.forEach((row, r) => {
    const rowNumber = r + 2;
    const cells: string[] = [];
    row.forEach((value, i) => {
      if (value === null || value === "") return;
      const ref = `${columnLetter(i)}${rowNumber}`;
      const column = columns[i];
      if (column.kind === "date" && typeof value === "string") {
        const serial = excelSerial(value, timeZone);
        if (serial !== null) cells.push(numberCell(ref, serial, STYLE.date));
      } else if (typeof value === "number") {
        if (Number.isFinite(value)) cells.push(numberCell(ref, value));
      } else {
        cells.push(textCell(ref, value));
      }
    });
    out.push(`<row r="${rowNumber}">${cells.join("")}</row>`);
  });
  out.push("</sheetData>");
  out.push(`<autoFilter ref="A1:${lastCol}${lastRow}"/>`);
  out.push('<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>');
  out.push("</worksheet>");
  return out.join("");
}

function aboutSheet(title: string, lines: { label: string; value: string }[]): string {
  const rows = [
    `<row r="1">${textCell("A1", title, STYLE.title)}</row>`,
    ...lines.map((l, i) => `<row r="${i + 3}">${textCell(`A${i + 3}`, l.label, STYLE.label)}${textCell(`B${i + 3}`, l.value, STYLE.wrap)}</row>`),
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="100" customWidth="1"/></cols>',
    `<sheetData>${rows.join("")}</sheetData>`,
    "</worksheet>",
  ].join("");
}

const STYLES = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/></numFmts>',
  '<fonts count="4">',
  '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="14"/><color rgb="FF0F6BFF"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  "</fonts>",
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0B1220"/><bgColor indexed="64"/></patternFill></fill></fills>',
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
  '<cellXfs count="6">',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>',
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>',
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>',
  "</cellXfs>",
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
  "</styleSheet>",
].join("");

export function toXlsx(input: {
  columns: ExportColumn[];
  rows: ExportValue[][];
  timeZone: string;
  about: { title: string; lines: { label: string; value: string }[] };
  createdAt: Date;
}): Uint8Array {
  const { columns, rows } = input;
  const lastCol = columnLetter(Math.max(0, columns.length - 1));
  const created = input.createdAt.toISOString().replace(/\.\d{3}Z$/, "Z");
  const files: Record<string, string> = {
    "[Content_Types].xml": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
      "</Types>",
    ].join(""),
    "_rels/.rels": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
      "</Relationships>",
    ].join(""),
    "docProps/core.xml": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
      `<dc:title>${xmlEscape(input.about.title)}</dc:title><dc:creator>Madvert Labs Lead Portal</dc:creator>`,
      `<dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${created}</dcterms:modified>`,
      "</cp:coreProperties>",
    ].join(""),
    "docProps/app.xml":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Madvert Labs Lead Portal</Application></Properties>',
    "xl/workbook.xml": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      '<bookViews><workbookView activeTab="0"/></bookViews>',
      '<sheets><sheet name="Leads" sheetId="1" r:id="rId1"/><sheet name="About" sheetId="2" r:id="rId2"/></sheets>',
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Leads!$A$1:$${lastCol}$${rows.length + 1}</definedName></definedNames>`,
      "</workbook>",
    ].join(""),
    "xl/_rels/workbook.xml.rels": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>',
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
      "</Relationships>",
    ].join(""),
    "xl/styles.xml": STYLES,
    "xl/worksheets/sheet1.xml": dataSheet(columns, rows, input.timeZone),
    "xl/worksheets/sheet2.xml": aboutSheet(input.about.title, input.about.lines),
  };
  const zipped: Record<string, Uint8Array> = {};
  for (const [name, xml] of Object.entries(files)) zipped[name] = strToU8(xml);
  return zipSync(zipped, { level: 6 });
}
