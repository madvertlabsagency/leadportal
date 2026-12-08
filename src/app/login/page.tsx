import { Activity, Radar, ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BrandTile, BrandWordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isDemoMode } from "@/lib/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const VALUE_PROPS = [
  { icon: Radar, title: "Only intent leads", body: "Businesses publicly asking for leads, ads or an agency — right now." },
  { icon: Activity, title: "Real-time", body: "New signals slide into your feed the moment they're qualified." },
  { icon: Users, title: "Every public channel", body: "LinkedIn, email, phone, WhatsApp and socials in one click." },
  { icon: ShieldCheck, title: "Compliant by design", body: "Official APIs and public data only, with a global Do-Not-Contact list." },
];

export default function LoginPage() {
  return (
    <main className="app-backdrop relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <div aria-hidden className="pointer-events-none absolute -top-40 -right-32 size-[520px] rounded-full bg-brand-cyan/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-48 -left-40 size-[560px] rounded-full bg-brand/10 blur-3xl" />

      <div className="glass relative grid w-full max-w-5xl overflow-hidden rounded-[28px] shadow-glass-lg lg:grid-cols-[1.1fr_1fr]">
        <section className="relative hidden flex-col justify-between gap-10 border-r border-white/70 bg-[linear-gradient(160deg,rgb(255_255_255/0.85),rgb(236_246_255/0.75))] p-10 lg:flex">
          <BrandWordmark className="max-w-[340px]" priority />
          <div className="space-y-6">
            <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-balance">
              Find businesses that <span className="text-gradient-brand">need you today</span> — not cold lists.
            </h1>
            <ul className="grid gap-4">
              {VALUE_PROPS.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-3">
                  <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand ring-1 ring-border shadow-sm">
                    <Icon className="size-[18px]" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="block text-sm text-muted-foreground">{body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-subtle-foreground">© Madvert Labs · Intent Lead Portal</p>
        </section>

        <section className="flex flex-col justify-center gap-8 bg-white/60 p-8 sm:p-12">
          <div className="space-y-4">
            <div className="flex items-center gap-3 lg:hidden">
              <BrandTile />
              <span className="text-base font-semibold tracking-tight">Madvert Labs</span>
            </div>
            <div className="space-y-1.5">
              <h2 className="text-2xl font-semibold tracking-tight">Sign in to the Lead Portal</h2>
              <p className="text-sm text-muted-foreground">We&apos;ll email you a magic link — no password to remember.</p>
            </div>
          </div>

          {isDemoMode ? (
            <div className="space-y-4 rounded-2xl bg-brand/5 p-5 ring-1 ring-brand/15">
              <p className="text-sm">
                <span className="font-semibold">Demo mode is on.</span> Supabase isn&apos;t connected yet, so the portal
                runs on sample data with simulated real-time leads. No sign-in needed.
              </p>
              <Button asChild variant="primary" className="w-full">
                <Link href="/">Open the demo feed</Link>
              </Button>
            </div>
          ) : (
            <Suspense fallback={<Skeleton className="h-44 w-full" />}>
              <LoginForm />
            </Suspense>
          )}
        </section>
      </div>
    </main>
  );
}
