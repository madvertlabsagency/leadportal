"use client";

import { Check, Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { toast } from "sonner";
import { Tooltip } from "@/components/ui/tooltip";
import { generateTempPassword } from "@/lib/team/schemas";
import { cn } from "@/lib/utils";

export const inputClass =
  "h-10 w-full rounded-[10px] bg-white px-3 text-[14.5px] ring-1 ring-border transition outline-none placeholder:text-subtle-foreground focus:ring-2 focus:ring-ring/60 disabled:bg-muted disabled:text-muted-foreground";

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-[12.5px] text-hot" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12.5px] text-subtle-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export async function copyText(text: string, label = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it manually.");
  }
}

/** Password input with show/hide, and optionally generate + copy (for temporary passwords). */
export function PasswordInput({
  id,
  value,
  onChange,
  generator = false,
  autoComplete = "new-password",
  invalid,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  generator?: boolean;
  autoComplete?: string;
  invalid?: boolean;
}) {
  const [visible, setVisible] = useState(generator);
  const [copied, setCopied] = useState(false);
  const iconButton =
    "flex size-8 items-center justify-center rounded-lg text-subtle-foreground transition hover:bg-muted hover:text-foreground";
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        spellCheck={false}
        aria-invalid={invalid}
        className={cn(inputClass, "font-mono tracking-wide", generator ? "pr-[108px]" : "pr-11")}
      />
      <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center">
        {generator ? (
          <>
            <Tooltip content="Generate a new password">
              <button type="button" className={iconButton} aria-label="Generate password" onClick={() => onChange(generateTempPassword())}>
                <RefreshCw className="size-4" />
              </button>
            </Tooltip>
            <Tooltip content="Copy">
              <button
                type="button"
                className={iconButton}
                aria-label="Copy password"
                onClick={async () => {
                  await copyText(value, "Password copied");
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
              </button>
            </Tooltip>
          </>
        ) : null}
        <button
          type="button"
          className={iconButton}
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}
