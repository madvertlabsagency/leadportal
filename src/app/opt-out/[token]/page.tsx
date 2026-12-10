import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandWordmark } from "@/components/brand/logo";
import { OptOutConfirm } from "@/components/compliance/opt-out-confirm";
import { optOutKeyFor } from "@/lib/compliance/keys";
import { isDemoMode } from "@/lib/env";
import { verifyOptOut } from "@/lib/workspace/opt-out";

export const metadata: Metadata = {
  title: "Stop emails",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** "layla.saeed@alnoor.ae" → "la••••••@alnoor.ae": enough to recognise, not to harvest. */
function mask(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(8, local.length - 2)))}@${domain}`;
}

export default function OptOutPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="app-backdrop flex min-h-dvh items-center justify-center px-4 py-12">
      <article className="glass w-full max-w-md space-y-6 rounded-[28px] p-8 shadow-glass-lg">
        <BrandWordmark className="max-w-[200px]" />
        <Suspense fallback={<p className="text-[15px] text-muted-foreground">Loading…</p>}>
          {params.then(({ token }) => {
            const key = optOutKeyFor(isDemoMode ? "demo" : "live");
            const email = key ? verifyOptOut(decodeURIComponent(token), key) : null;
            if (!email) {
              return (
                <div className="space-y-2">
                  <h1 className="text-[22px] font-semibold tracking-tight">This link isn&apos;t valid</h1>
                  <p className="text-[15px] text-muted-foreground">It may have been cut short when it was copied. Reply to our email with “unsubscribe” and we&apos;ll remove you straight away.</p>
                </div>
              );
            }
            return <OptOutConfirm token={decodeURIComponent(token)} masked={mask(email)} />;
          })}
        </Suspense>
      </article>
    </main>
  );
}
