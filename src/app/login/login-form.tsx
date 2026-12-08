"use client";

import { ArrowRight, CheckCircle2, Loader2, Mail } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { safeNextPath } from "@/lib/safe-redirect";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

const emailSchema = z.email("Enter a valid work email");

const URL_ERRORS: Record<string, string> = {
  link_invalid: "That sign-in link has expired or was already used. Request a new one below.",
  no_access: "Your account isn't active on the Madvert team. Ask an admin to invite you.",
};

function friendlyAuthError(message: string): string {
  if (/MADVERT_NOT_INVITED|Database error saving new user/i.test(message)) {
    return "This email isn't on the Madvert team list yet. Ask an admin to invite you.";
  }
  if (/rate limit|too many|security purposes/i.test(message)) {
    return "Too many sign-in emails were requested. Wait a minute and try again.";
  }
  return "We couldn't send the sign-in link. Please try again.";
}

export function LoginForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(() => URL_ERRORS[params.get("error") ?? ""] ?? null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendLink(event?: FormEvent) {
    event?.preventDefault();
    const parsed = emailSchema.safeParse(email.trim().toLowerCase());
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email");
      return;
    }
    setError(null);
    setStatus("sending");
    const next = safeNextPath(params.get("next"));
    const { error: authError } = await getSupabaseBrowserClient().auth.signInWithOtp({
      email: parsed.data,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        shouldCreateUser: true, // the database only lets invited emails through
      },
    });
    if (authError) {
      setStatus("idle");
      setError(friendlyAuthError(authError.message));
      return;
    }
    setStatus("sent");
    setCooldown(45);
  }

  if (status === "sent") {
    return (
      <div className="space-y-5 text-center" role="status">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success/10 text-success">
          <CheckCircle2 className="size-7" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">Check your inbox</h2>
          <p className="text-sm text-muted-foreground">
            We sent a secure sign-in link to <span className="font-medium text-foreground">{email}</span>.
            <br />
            It works once and expires in one hour.
          </p>
        </div>
        <Button variant="secondary" className="w-full" disabled={cooldown > 0} onClick={() => sendLink()}>
          {cooldown > 0 ? `Resend link in ${cooldown}s` : "Resend link"}
        </Button>
        <button
          type="button"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          onClick={() => setStatus("idle")}
        >
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={sendLink} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="email" className="text-sm font-medium">
          Work email
        </label>
        <div className="relative">
          <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
          <input
            id="email"
            type="email"
            autoComplete="email"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@madvertlabs.com"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "login-error" : undefined}
            className="h-11 w-full rounded-[10px] bg-white pr-3 pl-9 text-[15px] ring-1 ring-border transition outline-none placeholder:text-subtle-foreground focus:ring-2 focus:ring-ring/60"
          />
        </div>
      </div>
      {error ? (
        <p id="login-error" role="alert" className="rounded-lg bg-hot-soft px-3 py-2 text-sm text-hot">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={status === "sending"}>
        {status === "sending" ? <Loader2 className="animate-spin" /> : null}
        Email me a sign-in link
        {status === "sending" ? null : <ArrowRight />}
      </Button>
      <p className="text-center text-xs text-subtle-foreground">No password needed. Only invited team members can sign in.</p>
    </form>
  );
}
