"use client";

import { AlertTriangle, CheckCircle2, Copy, Sparkles, Wand2 } from "lucide-react";
import { copyText } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import type { MessageReview } from "@/lib/outreach/types";
import { cn } from "@/lib/utils";

export function scoreColor(score: number): string {
  if (score >= 80) return "#12b76a";
  if (score >= 65) return "#0f6bff";
  if (score >= 50) return "#f59e0b";
  return "#f0442c";
}

/** A 0–100 ring. */
export function ScoreRing({ score, size = 56, className }: { score: number; size?: number; className?: string }) {
  const color = scoreColor(score);
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center rounded-full", className)}
      style={{ width: size, height: size, background: `conic-gradient(${color} ${score * 3.6}deg, #e8edf5 0deg)` }}
      role="img"
      aria-label={`Score ${score} out of 100`}
    >
      <span className="absolute inset-[5px] rounded-full bg-white" />
      <span className="relative text-[17px] font-semibold tabular-nums" style={{ color, fontSize: size < 48 ? 12.5 : 17 }}>
        {score}
      </span>
    </span>
  );
}

export function ScoreChip({ score, className }: { score: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset", className)}
      style={{ color: scoreColor(score), backgroundColor: `${scoreColor(score)}12`, boxShadow: `inset 0 0 0 1px ${scoreColor(score)}33` }}
      title="Message score (0–100)"
    >
      <Sparkles className="size-3" aria-hidden />
      {score}
    </span>
  );
}

/** The result of "Check message": score, per-check bars, what works, what to fix, a better version. */
export function ReviewCard({
  review,
  onUseImproved,
  className,
}: {
  review: MessageReview;
  onUseImproved?: (body: string, subject: string | null) => void;
  className?: string;
}) {
  return (
    <div className={cn("space-y-3.5 rounded-2xl bg-white p-4 ring-1 ring-border", className)} data-testid="review-card">
      <div className="flex items-center gap-3.5">
        <ScoreRing score={review.score} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold tracking-tight">{review.verdict}</p>
          <p className="text-[12px] text-subtle-foreground">
            {review.mode === "ai" ? `Checked by AI${review.model ? ` (${review.model})` : ""}` : "Checked with the built-in rules"}
            {typeof review.costUsd === "number" ? ` · cost $${review.costUsd.toFixed(4)}` : ""}
          </p>
        </div>
      </div>

      <ul className="grid gap-2 sm:grid-cols-2">
        {review.checks.map((check) => (
          <li key={check.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="font-medium">{check.label}</span>
              <span className="tabular-nums text-muted-foreground">{check.score}/10</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${check.score * 10}%`, backgroundColor: scoreColor(check.score * 10) }} />
            </div>
            {check.note ? <p className="text-[11.5px] leading-snug text-muted-foreground">{check.note}</p> : null}
          </li>
        ))}
      </ul>

      {review.strengths.length > 0 || review.issues.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {review.strengths.length > 0 ? (
            <ul className="space-y-1.5">
              {review.strengths.map((s) => (
                <li key={s} className="flex gap-1.5 text-[12.5px] leading-snug">
                  <CheckCircle2 className="mt-px size-3.5 shrink-0 text-success" aria-hidden />
                  {s}
                </li>
              ))}
            </ul>
          ) : null}
          {review.issues.length > 0 ? (
            <ul className="space-y-1.5">
              {review.issues.map((s) => (
                <li key={s} className="flex gap-1.5 text-[12.5px] leading-snug">
                  <AlertTriangle className="mt-px size-3.5 shrink-0 text-warm" aria-hidden />
                  {s}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {review.improved ? (
        <div className="space-y-2 rounded-xl bg-brand/[0.05] p-3 ring-1 ring-inset ring-brand/15">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-brand">
            <Wand2 className="size-3.5" aria-hidden /> Suggested version
          </p>
          {review.improvedSubject ? <p className="text-[13px] font-medium">Subject: {review.improvedSubject}</p> : null}
          <p className="text-[13px] leading-relaxed whitespace-pre-wrap">{review.improved}</p>
          <div className="flex flex-wrap gap-1.5">
            {onUseImproved ? (
              <Button size="sm" variant="secondary" onClick={() => onUseImproved(review.improved!, review.improvedSubject)}>
                Use this version
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => copyText(review.improved!, "Suggested version copied")}>
              <Copy /> Copy
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
