"use client";

import { Download, FileSpreadsheet, FileText, Loader2, Table2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Format = "csv" | "xlsx" | "pdf";

const FORMATS: { format: Format; label: string; hint: string; icon: ReactNode }[] = [
  { format: "xlsx", label: "Excel", hint: ".xlsx with filters and dates", icon: <FileSpreadsheet className="size-4 text-[#0f7b3f]" aria-hidden /> },
  { format: "csv", label: "CSV", hint: "For Google Sheets, CRMs and imports", icon: <Table2 className="size-4 text-muted-foreground" aria-hidden /> },
  { format: "pdf", label: "PDF report", hint: "Branded, with filters and date range", icon: <FileText className="size-4 text-hot" aria-hidden /> },
];
const NAMES: Record<Format, string> = { csv: "CSV", xlsx: "Excel", pdf: "PDF" };
/** Keep in step with EXPORT_LIMITS on the server. */
const LIMITS: Record<Format, number> = { csv: 5000, xlsx: 5000, pdf: 500 };

/** Fetches the file (so errors can be shown) and hands it to the browser as a download. */
async function downloadExport(url: string): Promise<{ rows: number; total: number }> {
  const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("text/html")) {
    const body = type.includes("json") ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(body?.error ?? (type.includes("text/html") ? "Your session ended. Sign in again, then export." : "The export failed. Please try again."));
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "madvert-leads";
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
  return { rows: Number(res.headers.get("x-export-rows") ?? 0), total: Number(res.headers.get("x-export-total") ?? 0) };
}

/**
 * Export menu for the Leads page: the whole current view (filters and sort from the URL),
 * or, inside the selection bar, just the selected leads.
 */
export function ExportMenu({
  search,
  total,
  selectedIds,
  tone = "light",
  footer,
  badge,
}: {
  /** The Leads view's query string (without "?"). */
  search: string;
  total: number;
  selectedIds?: string[];
  tone?: "light" | "dark";
  footer?: ReactNode;
  /** A small status mark on the button (e.g. the Google Sheets mirror's health). */
  badge?: ReactNode;
}) {
  const [busy, setBusy] = useState<Format | null>(null);
  const selection = selectedIds && selectedIds.length > 0 ? selectedIds : null;
  const count = selection ? selection.length : total;

  async function run(format: Format) {
    setBusy(format);
    const params = new URLSearchParams(search);
    params.delete("page");
    params.set("format", format);
    if (selection) params.set("ids", selection.join(","));
    const pending = toast.loading(`Preparing your ${NAMES[format]} file…`);
    try {
      const { rows, total: matched } = await downloadExport(`/api/export/leads?${params.toString()}`);
      if (matched > rows) toast.warning(`Exported the first ${rows.toLocaleString("en-US")} of ${matched.toLocaleString("en-US")} leads`, { id: pending, description: format === "pdf" ? "PDF reports stop at 500 leads. Use Excel or CSV for all of them." : "Narrow the filters to export the rest." });
      else toast.success(`Exported ${rows.toLocaleString("en-US")} lead${rows === 1 ? "" : "s"} as ${NAMES[format]}`, { id: pending });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The export failed.", { id: pending });
    } finally {
      setBusy(null);
    }
  }

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={count === 0 || busy !== null}
          data-testid={selection ? "export-selected" : "export-menu"}
          className={cn(
            "inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-50",
            tone === "dark"
              ? "h-8 bg-white/10 px-3 text-[13px] text-white hover:bg-white/15"
              : "h-9 bg-white px-4 text-sm text-foreground shadow-[0_1px_2px_rgb(15_23_42/0.05)] ring-1 ring-border hover:bg-muted/60",
          )}
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
          Export
          {badge}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-72 rounded-2xl bg-white p-1.5 text-foreground shadow-glass-lg ring-1 ring-border"
        >
          <DropdownMenu.Label className="px-2.5 pt-1.5 pb-1 text-[11.5px] font-semibold tracking-wide text-subtle-foreground uppercase">
            {selection ? `${count} selected lead${count === 1 ? "" : "s"}` : `This view · ${count.toLocaleString("en-US")} lead${count === 1 ? "" : "s"}`}
          </DropdownMenu.Label>
          {FORMATS.map((f) => (
            <DropdownMenu.Item
              key={f.format}
              onSelect={() => void run(f.format)}
              className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 outline-none data-[highlighted]:bg-muted/70"
            >
              <span className="mt-0.5">{f.icon}</span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium">{f.label}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {f.hint}
                  {count > LIMITS[f.format] ? ` · first ${LIMITS[f.format].toLocaleString("en-US")}` : ""}
                </span>
              </span>
            </DropdownMenu.Item>
          ))}
          <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] leading-snug text-subtle-foreground">
            Business contact info only. Guessed emails are marked as guesses.
          </p>
          {footer ? <div className="border-t border-border/80 px-2.5 pt-2 pb-1">{footer}</div> : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
