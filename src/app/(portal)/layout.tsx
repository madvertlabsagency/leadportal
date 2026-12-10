import { FlaskConical } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { BrandTile } from "@/components/brand/logo";
import { InstallAppButton, InstallBanner } from "@/components/pwa/install-app";
import { BottomNav, BottomNavView } from "@/components/shell/bottom-nav";
import { MobileNav } from "@/components/shell/mobile-nav";
import { NavLinks, NavLinksView } from "@/components/shell/nav-links";
import { DueTasksBadge } from "@/components/shell/due-tasks-badge";
import { UserCard, UserCardSkeleton } from "@/components/shell/user-card";
import { isDemoMode } from "@/lib/env";

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-1.5" aria-label="Madvert Labs — Live Feed">
      <BrandTile />
      <span className="leading-tight">
        <span className="block text-[15px] font-bold tracking-tight">
          MADVERT <span className="text-gradient-brand">LABS</span>
        </span>
        <span className="block text-[11px] font-medium text-subtle-foreground">Intent Lead Portal</span>
      </span>
    </Link>
  );
}

function DemoNotice() {
  return (
    <div className="rounded-2xl bg-brand/[0.06] p-3 text-[12.5px] leading-snug ring-1 ring-brand/15">
      <p className="flex items-center gap-1.5 font-semibold text-brand">
        <FlaskConical className="size-3.5" /> Demo mode
      </p>
      <p className="mt-1 text-muted-foreground">Sample data with simulated realtime. Add your Supabase keys to go live.</p>
    </div>
  );
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  const userCard = (
    <Suspense fallback={<UserCardSkeleton />}>
      <UserCard />
    </Suspense>
  );

  const badges = {
    "/tasks": (
      <Suspense fallback={null}>
        <DueTasksBadge />
      </Suspense>
    ),
  };

  return (
    <div className="app-backdrop min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col gap-7 border-r border-white/80 bg-white/45 px-3.5 py-5 backdrop-blur-xl lg:flex">
        <Brand />
        <Suspense fallback={<NavLinksView pathname={null} badges={badges} />}>
          <NavLinks badges={badges} />
        </Suspense>
        <div className="mt-auto space-y-3">
          {isDemoMode ? <DemoNotice /> : null}
          <InstallAppButton />
          {userCard}
        </div>
      </aside>

      <div className="lg:pl-[264px]">
        <header
          className="sticky top-0 z-30 flex items-center gap-2 border-b border-white/80 bg-white/70 px-3 backdrop-blur-xl lg:hidden"
          style={{ paddingTop: "env(safe-area-inset-top)", height: "calc(60px + env(safe-area-inset-top))" }}
        >
          <MobileNav
            footer={
              <div className="space-y-3">
                <InstallAppButton />
                {userCard}
              </div>
            }
            badges={badges}
          />
          <Brand />
        </header>
        <main className="mx-auto w-full max-w-[1040px] px-4 pt-6 pb-[calc(env(safe-area-inset-bottom)+6rem)] sm:px-6 lg:px-10 lg:py-9">
          {children}
        </main>
      </div>
      <Suspense fallback={<BottomNavView pathname={null} badges={badges} />}>
        <BottomNav badges={badges} />
      </Suspense>
      <InstallBanner />
    </div>
  );
}
