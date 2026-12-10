"use client";

import { Menu, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState, type ReactNode } from "react";
import { BrandTile } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { NavLinks, type NavBadges } from "./nav-links";

export function MobileNav({ footer, badges }: { footer?: ReactNode; badges?: NavBadges }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden">
          <Menu className="size-5" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/25 backdrop-blur-sm" />
        <Dialog.Content
          className="app-backdrop fixed inset-y-0 left-0 z-50 flex w-[290px] max-w-[85vw] flex-col gap-6 overflow-y-auto p-4 shadow-glass-lg"
          style={{ paddingTop: "max(1rem, env(safe-area-inset-top))", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
              <BrandTile className="size-8" /> Madvert Labs
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close menu">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Main navigation</Dialog.Description>
          <div className="flex-1">
            <NavLinks onNavigate={() => setOpen(false)} badges={badges} />
          </div>
          {footer}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
