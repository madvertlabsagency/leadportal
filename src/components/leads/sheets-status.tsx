"use client";

import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { syncSheetsNow } from "@/app/(portal)/leads/actions";
import { useAction } from "@/components/outreach/use-action";
import { timeAgo } from "@/lib/leads/format";
import { sheetsTone, type SheetsStatus, type SheetsTone } from "@/lib/sheets/status";
import { cn } from "@/lib/utils";

export { sheetsTone };

const DOT: Record<SheetsTone, string> = { off: "bg-subtle-foreground/50", ok: "bg-success", error: "bg-hot", waiting: "bg-warm" };

export function SheetsDot({ tone, className }: { tone: SheetsTone; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", DOT[tone], className)} />;
}

/** Google Sheets mirror status, shown under the export formats. */
export function SheetsStatusPanel({ status, now, canSync }: { status: SheetsStatus; now: number; canSync: boolean }) {
  const [pending, run] = useAction();
  const tone = sheetsTone(status);
  const nowDate = new Date(now);

  let title: string;
  let detail: string | null = null;
  if (!status.configured) {
    title = status.problem ? "Google Sheets: setup problem" : "Google Sheets: not connected";
    detail = status.problem ?? "An admin adds the Google keys in Vercel to mirror leads into a sheet (README, section 11).";
  } else if (tone === "error") {
    title = "Google Sheets: last sync failed";
    detail = status.error;
  } else if (tone === "ok" && status.lastSuccessAt) {
    title = `Google Sheets · synced ${timeAgo(status.lastSuccessAt, nowDate)}`;
    detail = `${(status.rows ?? 0).toLocaleString("en-US")} lead${status.rows === 1 ? "" : "s"} · updates every 15 minutes`;
  } else {
    title = "Google Sheets: waiting for the first sync";
    detail = "It runs with the next collection, or press Sync now.";
  }

  return (
    <div className="space-y-1.5 text-[12px]" data-testid="sheets-status" data-tone={tone}>
      <p className="flex items-center gap-1.5 font-medium text-foreground">
        <SheetsDot tone={tone} />
        {title}
      </p>
      {detail ? <p className="line-clamp-3 leading-snug text-muted-foreground">{detail}</p> : null}
      {status.configured ? (
        <div className="flex items-center gap-3 pt-0.5">
          {status.sheetUrl ? (
            <a href={status.sheetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
              Open sheet <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : null}
          {canSync ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => syncSheetsNow())}
              className="inline-flex items-center gap-1 font-medium text-foreground hover:text-brand disabled:opacity-50"
            >
              {pending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <RefreshCw className="size-3" aria-hidden />}
              Sync now
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
