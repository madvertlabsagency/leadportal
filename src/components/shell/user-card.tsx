import { LogOut } from "lucide-react";
import Link from "next/link";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentMember } from "@/lib/auth";

const ROLE_LABEL = { admin: "Admin", manager: "Manager", sdr: "SDR" } as const;

/** Reads the session, so it always renders inside a <Suspense> boundary. */
export async function UserCard() {
  const member = await getCurrentMember();
  if (!member) return null;
  return (
    <div className="flex items-center gap-2.5 rounded-2xl bg-white/70 p-2 ring-1 ring-border">
      <Link
        href="/account"
        title="Your account"
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-0.5 transition hover:bg-white"
      >
        <InitialsAvatar name={member.fullName} className="size-8 text-[12px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{member.fullName}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">
            {ROLE_LABEL[member.role]} · {member.email}
          </span>
        </span>
      </Link>
      <form action="/auth/signout" method="post">
        <button
          type="submit"
          aria-label="Sign out"
          title="Sign out"
          className="flex size-8 items-center justify-center rounded-lg text-subtle-foreground transition hover:bg-muted hover:text-foreground"
        >
          <LogOut className="size-4" />
        </button>
      </form>
    </div>
  );
}

export function UserCardSkeleton() {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl bg-white/50 p-2 ring-1 ring-border">
      <Skeleton className="size-8 rounded-full" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-2.5 w-32" />
      </div>
    </div>
  );
}
