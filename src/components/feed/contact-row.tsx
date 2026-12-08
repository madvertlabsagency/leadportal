"use client";

import { ExternalLink, Globe, Mail, Phone, type LucideIcon } from "lucide-react";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { BrandIcon, type BrandGlyph } from "@/components/icons/brand-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { CHANNELS, type Channel, type ContactChannels } from "@/lib/leads/types";
import { cn } from "@/lib/utils";

type ChannelMeta = {
  label: string;
  glyph?: BrandGlyph;
  icon?: LucideIcon;
  /** Brand colour used on hover. */
  color: string;
  /** Email and phone copy on click (reps paste them into their own tools); everything else opens. */
  copyOnClick?: boolean;
};

const META: Record<Channel, ChannelMeta> = {
  linkedin: { label: "LinkedIn", glyph: "linkedin", color: "#0A66C2" },
  email: { label: "Email", icon: Mail, color: "#0f6bff", copyOnClick: true },
  phone: { label: "Phone", icon: Phone, color: "#12b76a", copyOnClick: true },
  whatsapp: { label: "WhatsApp", glyph: "whatsapp", color: "#25D366" },
  website: { label: "Website", icon: Globe, color: "#0b0f19" },
  x: { label: "X", glyph: "x", color: "#0b0f19" },
  instagram: { label: "Instagram", glyph: "instagram", color: "#E1306C" },
  facebook: { label: "Facebook", glyph: "facebook", color: "#0866FF" },
  post: { label: "Original post", icon: ExternalLink, color: "#0f6bff" },
};

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`, { description: text, duration: 1800 });
  } catch {
    toast.error("Couldn't access the clipboard");
  }
}

export function ContactRow({ channels, className }: { channels: ContactChannels; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)} role="toolbar" aria-label="Contact channels">
      {CHANNELS.map((channel) => {
        const meta = META[channel];
        const entry = channels[channel];
        const Icon = meta.icon;
        const glyph = meta.glyph ? <BrandIcon name={meta.glyph} className="size-[15px]" /> : Icon ? <Icon className="size-[15px]" /> : null;

        if (!entry) {
          return (
            <Tooltip key={channel} content={`No ${meta.label.toLowerCase()} found`}>
              <span
                aria-label={`${meta.label}: not found`}
                aria-disabled
                className="flex size-8 cursor-not-allowed items-center justify-center rounded-[9px] text-subtle-foreground/50"
              >
                {glyph}
              </span>
            </Tooltip>
          );
        }

        const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
          if (meta.copyOnClick || event.altKey) {
            event.preventDefault();
            void copy(entry.value, meta.label);
          }
        };

        return (
          <Tooltip
            key={channel}
            content={
              <span className="block">
                <span className="block font-medium break-all">{entry.value}</span>
                <span className="block text-white/60">
                  {entry.note ? `${entry.note} · ` : ""}
                  {meta.copyOnClick ? "click to copy" : "click to open · ⌥-click to copy"}
                </span>
              </span>
            }
          >
            <a
              href={entry.href}
              target={entry.href.startsWith("http") ? "_blank" : undefined}
              rel="noopener noreferrer"
              onClick={onClick}
              aria-label={`${meta.label}: ${entry.value}`}
              data-channel={channel}
              className="group/ch flex size-8 items-center justify-center rounded-[9px] bg-white text-muted-foreground ring-1 ring-border transition hover:-translate-y-px hover:shadow-[0_6px_14px_-8px_rgb(15_23_42/0.35)] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              style={{ ["--ch" as string]: meta.color }}
            >
              <span className="transition-colors group-hover/ch:text-[var(--ch)]">{glyph}</span>
            </a>
          </Tooltip>
        );
      })}
    </div>
  );
}
