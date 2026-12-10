import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PdfAssets } from "./pdf";

/**
 * Fonts (Inter, SIL Open Font License) and the logo for PDF reports, read from disk once per
 * server instance. next.config.ts traces these files into the export function's bundle.
 */
let cached: Promise<PdfAssets> | null = null;

export function pdfAssets(): Promise<PdfAssets> {
  cached ??= (async () => {
    const root = process.cwd();
    const [regular, semibold, logo] = await Promise.all([
      readFile(path.join(root, "src/lib/export/fonts/Inter-Regular.ttf")),
      readFile(path.join(root, "src/lib/export/fonts/Inter-SemiBold.ttf")),
      readFile(path.join(root, "public/icons/icon-192.png")).catch(() => null),
    ]);
    return { regular: new Uint8Array(regular), semibold: new Uint8Array(semibold), logo: logo ? new Uint8Array(logo) : null };
  })().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}
