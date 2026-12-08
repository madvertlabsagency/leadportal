import { Radar } from "lucide-react";

export function FeedEmptyState({ filtered, mode }: { filtered: boolean; mode: "live" | "demo" }) {
  return (
    <div className="glass flex flex-col items-center rounded-[24px] px-6 py-16 text-center" data-testid="feed-empty">
      <span className="relative flex size-16 items-center justify-center rounded-2xl bg-gradient-brand text-white shadow-brand">
        <Radar className="size-7" />
        <span className="absolute inset-0 animate-ping rounded-2xl bg-brand/20 [animation-duration:2.4s]" />
      </span>
      <h3 className="mt-5 text-lg font-semibold tracking-tight">
        {filtered ? "No leads match these filters" : "Listening for intent signals…"}
      </h3>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
        {filtered
          ? "Try another ICP or score tier, or clear the search."
          : mode === "live"
            ? "New leads appear here the moment a collector qualifies one. To test realtime now, run `npm run fake:leads` in a terminal."
            : "A sample lead will arrive in a few seconds."}
      </p>
    </div>
  );
}
