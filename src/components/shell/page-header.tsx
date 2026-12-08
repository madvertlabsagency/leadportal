import type { ReactNode } from "react";

export function PageHeader({ eyebrow, title, description }: { eyebrow: string; title: string; description?: ReactNode }) {
  return (
    <header className="space-y-1.5">
      <p className="text-[12px] font-semibold tracking-[0.14em] text-brand uppercase">{eyebrow}</p>
      <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
      {description ? <p className="max-w-2xl text-[14.5px] text-muted-foreground">{description}</p> : null}
    </header>
  );
}
