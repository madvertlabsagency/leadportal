import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The Madvert "A" mark: a flat-topped chevron with the signature blue → cyan dot.
 * Geometry traced from the brand app icon.
 */
export function BrandMark({ className, legs = "currentColor" }: { className?: string; legs?: string }) {
  return (
    <svg viewBox="0 0 100 61" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id="mv-dot" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1e8bff" />
          <stop offset="100%" stopColor="#19d3f5" />
        </linearGradient>
        <radialGradient id="mv-glow">
          <stop offset="0%" stopColor="#1ea7ff" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#1ea7ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <polygon points="39,1 61,1 100,59.2 77.7,59.2 50,17.6 22.3,59.2 0,59.2" fill={legs} />
      <circle cx="50" cy="44.7" r="17" fill="url(#mv-glow)" />
      <circle cx="50" cy="44.7" r="10" fill="url(#mv-dot)" />
    </svg>
  );
}

/** App-icon tile (ink glass + white mark), mirrors the brand app icon on a light UI. */
export function BrandTile({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[11px]",
        "bg-[linear-gradient(160deg,#16213a_0%,#070a12_70%)]",
        "shadow-[inset_0_0_0_1px_rgb(30_167_255/0.45),inset_0_1px_0_rgb(255_255_255/0.12),0_8px_18px_-8px_rgb(15_107_255/0.7)]",
        className,
      )}
    >
      <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/12 to-transparent" />
      <BrandMark className="relative w-[64%]" legs="#ffffff" />
    </span>
  );
}

/** Full "MADVERT LABS" wordmark (transparent PNG cut from the brand logo). */
export function BrandWordmark({ className, priority }: { className?: string; priority?: boolean }) {
  return (
    <Image
      src="/brand/wordmark.png"
      alt="Madvert Labs — Digital Marketing & Growth Systems"
      width={1206}
      height={315}
      priority={priority}
      className={cn("h-auto w-full select-none", className)}
    />
  );
}
