import { initials } from "@/lib/leads/format";
import { cn } from "@/lib/utils";

/** Initials avatar with a stable gradient per name. */
export function InitialsAvatar({ name, className }: { name: string | null; className?: string }) {
  const hue = [...(name ?? "?")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold text-white ring-2 ring-white shadow-sm",
        className,
      )}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 40) % 360} 75% 48%))` }}
    >
      {initials(name)}
    </span>
  );
}
