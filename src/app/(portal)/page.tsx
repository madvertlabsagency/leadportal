import { AlertTriangle } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FeedSkeleton } from "@/components/feed/feed-skeleton";
import { LiveFeed } from "@/components/feed/live-feed";
import { loadFeed } from "@/lib/feed/load";

export const metadata: Metadata = { title: "Live Feed" };

export default function FeedPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <p className="text-[12px] font-semibold tracking-[0.14em] text-brand uppercase">Intent signals</p>
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Live Feed</h1>
        <p className="max-w-2xl text-[14.5px] text-muted-foreground">
          Businesses publicly saying they need leads, ads or an agency — qualified, scored and ready to contact.
        </p>
      </header>
      <Suspense fallback={<FeedSkeleton />}>
        <FeedLoader />
      </Suspense>
    </div>
  );
}

async function FeedLoader() {
  const result = await loadFeed();
  if (!result.ok) return <FeedError message={result.message} />;
  return <LiveFeed {...result.props} />;
}

function FeedError({ message }: { message: string }) {
  const notMigrated = /relation .* does not exist|schema cache|Could not find the table/i.test(message);
  return (
    <div className="glass flex gap-4 rounded-[20px] p-6" role="alert">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-hot-soft text-hot">
        <AlertTriangle className="size-5" />
      </span>
      <div className="space-y-1">
        <h2 className="font-semibold">Couldn&apos;t load the feed</h2>
        <p className="text-sm text-muted-foreground">
          {notMigrated
            ? "The database tables don't exist yet. Run supabase/setup.sql in the Supabase SQL editor (README → step 2)."
            : message}
        </p>
      </div>
    </div>
  );
}
