"use client";

import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { inputClass } from "@/components/forms/fields";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(inputClass, "h-auto min-h-24 resize-y py-2.5 leading-relaxed", className)}
      {...props}
    />
  );
}

/** A native select styled like the inputs (keyboard and mobile friendly). */
export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <div className={cn("relative", className)}>
      <select className={cn(inputClass, "appearance-none pr-9")} {...props}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden />
    </div>
  );
}

/** A row of pill buttons that acts as a radio group. */
export function ChoicePills<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
  size = "md",
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  label: string;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full font-medium ring-1 ring-inset transition outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[13px]",
              active ? "bg-ink text-white ring-ink" : "bg-white text-foreground/80 ring-border hover:bg-muted/70",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  id: string;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-[13.5px]">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded accent-[#0f6bff]"
      />
      <span>
        <span className="font-medium">{label}</span>
        {description ? <span className="block text-[12.5px] text-muted-foreground">{description}</span> : null}
      </span>
    </label>
  );
}

/** Glass panel with a title row, used across the Phase 4 pages. */
export function Panel({
  title,
  icon,
  actions,
  children,
  className,
  bodyClassName,
  id,
  description,
}: {
  title: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  description?: ReactNode;
}) {
  return (
    <section id={id} className={cn("glass rounded-[20px]", className)} aria-label={typeof title === "string" ? title : undefined}>
      <header className="flex items-center gap-2.5 px-4 pt-4 pb-3 sm:px-5">
        {icon ? <span className="flex size-7 items-center justify-center rounded-lg bg-brand/10 text-brand [&_svg]:size-4">{icon}</span> : null}
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {description ? <p className="text-[12.5px] text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
      </header>
      <div className={cn("px-4 pb-4 sm:px-5 sm:pb-5", bodyClassName)}>{children}</div>
    </section>
  );
}
