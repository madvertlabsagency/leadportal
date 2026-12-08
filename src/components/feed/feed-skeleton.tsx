import { Skeleton } from "@/components/ui/skeleton";

export function LeadCardSkeleton() {
  return (
    <div className="glass rounded-[20px] p-5">
      <div className="flex items-start gap-3">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="h-3 w-3/5" />
        </div>
        <Skeleton className="h-7 w-20 rounded-xl" />
      </div>
      <Skeleton className="mt-4 h-14 w-full rounded-xl" />
      <div className="mt-4 flex gap-1.5">
        {Array.from({ length: 9 }, (_, i) => (
          <Skeleton key={i} className="size-8 rounded-[9px]" />
        ))}
      </div>
    </div>
  );
}

export function FeedSkeleton() {
  return (
    <div className="space-y-5" aria-busy aria-label="Loading leads">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[68px] rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-11 w-full rounded-2xl" />
      <div className="space-y-4">
        {Array.from({ length: 3 }, (_, i) => (
          <LeadCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
