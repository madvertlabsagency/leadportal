"use client";

import { KanbanSquare, ListChecks, Radio, Send, Table2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { NavBadges } from "./nav-links";

const TABS: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Feed", href: "/", icon: Radio },
  { label: "Leads", href: "/leads", icon: Table2 },
  { label: "Outreach", href: "/outreach", icon: Send },
  { label: "Tasks", href: "/tasks", icon: ListChecks },
  { label: "Pipeline", href: "/pipeline", icon: KanbanSquare },
];

function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Phone tab bar: the five screens reps use all day, one thumb away. Everything else is in the menu. */
export function BottomNavView({ pathname, badges }: { pathname: string | null; badges?: NavBadges }) {
  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-white/80 bg-white/80 backdrop-blur-xl lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      data-testid="bottom-nav"
    >
      <ul className="mx-auto grid h-16 max-w-lg grid-cols-5">
        {TABS.map((tab) => {
          const active = isActive(pathname, tab.href);
          const badge: ReactNode = badges?.[tab.href] ?? null;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                  active ? "text-brand" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("relative flex h-7 w-12 items-center justify-center rounded-full transition", active && "bg-brand/10")}>
                  <tab.icon className="size-[19px]" aria-hidden />
                  {badge ? <span className="absolute -top-1 -right-0.5 origin-top-right scale-90">{badge}</span> : null}
                </span>
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function BottomNav({ badges }: { badges?: NavBadges }) {
  return <BottomNavView pathname={usePathname()} badges={badges} />;
}
