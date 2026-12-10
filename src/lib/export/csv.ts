import { formatDateTime, type ExportColumn, type ExportValue } from "./table";

/** Cells a spreadsheet would run as a formula (or DDE command) when the file is opened. */
const FORMULA_START = /^[=+\-@\t\r＝＋－＠]/;
/** A plain international phone number is safe as it is: no function, reference or command can hide in it. */
const PLAIN_PHONE = /^\+\d[\d ]{5,24}$/;

/**
 * One CSV cell. Text that starts like a formula gets a leading apostrophe (OWASP's advice for
 * CSV injection), then anything with a comma, quote or line break is quoted.
 */
export function csvCell(value: ExportValue): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : value;
  if (typeof value === "string" && FORMULA_START.test(text) && !PLAIN_PHONE.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV with a UTF-8 byte order mark so Excel reads accents and non-Latin names correctly. */
export function toCsv(columns: ExportColumn[], rows: ExportValue[][], timeZone: string): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(",")];
  for (const row of rows) {
    lines.push(
      row
        .map((value, i) => {
          const column = columns[i];
          if (column?.kind === "date" && typeof value === "string") return csvCell(formatDateTime(value, timeZone));
          return csvCell(value);
        })
        .join(","),
    );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}
