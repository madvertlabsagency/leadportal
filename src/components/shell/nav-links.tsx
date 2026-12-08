"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_MAIN, NAV_WORKSPACE, type NavItem } from "./nav";

function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const content = (
    <>
      <Icon className={cn("size-[18px]", active ? "text-brand" : "text-subtle-foreground group-hover:text-foreground")} />
      <span className="flex-1">{item.label}</span>
      {item.soon ? (
        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-subtle-foreground">{item.soon}</span>
      ) : null}
    </>
  );
  const className = cn(
    "group flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] font-medium transition",
    active
      ? "bg-white text-foreground shadow-[0_1px_0_rgb(255_255_255),0_4px_12px_-6px_rgb(15_23_42/0.18)] ring-1 ring-border"
      : "text-muted-foreground hover:bg-white/70 hover:text-foreground",
    item.soon && "cursor-default opacity-70 hover:bg-transparent hover:text-muted-foreground",
  );

  if (item.soon) {
    return (
      <span className={className} aria-disabled title={`Coming in ${item.soon}`}>
        {content}
      </span>
    );
  }
  return (
    <Link href={item.href} className={className} aria-current={active ? "page" : undefined} onClick={onNavigate}>
      {content}
    </Link>
  );
}

export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  return (
    <nav className="space-y-6" aria-label="Main">
      <div className="space-y-1">
        {NAV_MAIN.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(item.href)} onNavigate={onNavigate} />
        ))}
      </div>
      <div className="space-y-1">
        <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-subtle-foreground uppercase">Workspace</p>
        {NAV_WORKSPACE.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(item.href)} onNavigate={onNavigate} />
        ))}
      </div>
    </nav>
  );
}
