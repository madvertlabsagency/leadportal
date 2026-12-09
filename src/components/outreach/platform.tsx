import { Mail, MessageSquare, Phone, type LucideIcon } from "lucide-react";
import { BrandIcon, type BrandGlyph } from "@/components/icons/brand-icons";
import { PLATFORM_LABELS, type Platform } from "@/lib/outreach/constants";
import { cn } from "@/lib/utils";

const GLYPHS: Partial<Record<Platform, BrandGlyph>> = {
  linkedin: "linkedin",
  whatsapp: "whatsapp",
  instagram: "instagram",
  facebook: "facebook",
  x: "x",
};
const ICONS: Partial<Record<Platform, LucideIcon>> = { email: Mail, phone: Phone, other: MessageSquare };

export const PLATFORM_COLORS: Record<Platform, string> = {
  linkedin: "#0A66C2",
  email: "#0f6bff",
  whatsapp: "#1fae55",
  phone: "#12b76a",
  instagram: "#E1306C",
  facebook: "#0866FF",
  x: "#0b0f19",
  other: "#64748b",
};

export function PlatformIcon({ platform, className, colored = true }: { platform: Platform; className?: string; colored?: boolean }) {
  const style = colored ? { color: PLATFORM_COLORS[platform] } : undefined;
  const glyph = GLYPHS[platform];
  if (glyph) return <BrandIcon name={glyph} className={cn("size-3.5", className)} style={style} />;
  const Icon = ICONS[platform] ?? MessageSquare;
  return <Icon className={cn("size-3.5", className)} style={style} aria-hidden />;
}

export function PlatformChip({ platform, className }: { platform: Platform; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-medium text-foreground/80", className)}>
      <PlatformIcon platform={platform} />
      {PLATFORM_LABELS[platform]}
    </span>
  );
}
