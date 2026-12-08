import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-white px-1 font-sans text-[11px] font-medium text-muted-foreground ring-1 ring-inset ring-border shadow-[0_1px_0_rgb(15_23_42/0.08)]",
        className,
      )}
      {...props}
    />
  );
}
