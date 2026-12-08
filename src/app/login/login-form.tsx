"use client";

import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Mail } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { safeNextPath } from "@/lib/safe-redirect";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const emailSchema = z.email("Enter a valid work email");

const URL_ERRORS: Record<string, string> = {
  link_invalid: "That sign-in link has expired or was already used. Request a new one below.",
  no_access: "Your account isn't active on the Madvert team. Ask an admin to invite you.",
};

function friendlyLinkError(message: string): string {
  if (/MADVERT_NOT_INVITED|Database error saving new user/i.test(message)) {
    return "This email isn't on the Madvert team list yet. Ask an admin to invite you.";
  }
  if (/rate limit|too many|security purposes/i.test(message)) {
    return "Too many sign-in emails were requested. Wait a minute and try again.";
  }
  if (/not authorized|smtp|sending/i.test(message)) {
    return "Sign-in emails aren't set up yet. Use your password, or ask an admin to finish email setup.";
  }
  return "We couldn't send the sign-in link. Please try again.";
}

function friendlyPasswordError(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/email not confirmed/i.test(message)) return "This account isn't confirmed yet. Ask an admin to confirm it.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Wait a minute and try again.";
  if (/banned/i.test(message)) return "This account has been deactivated. Ask an admin.";
  return "We couldn't sign you in. Please try again.";
}

const inputClass =
  "h-11 w-full rounded-[10px] bg-white pl-9 text-[15px] ring-1 ring-border transition outline-none placeholder:text-subtle-foreground focus:ring-2 focus:ring-ring/60";

export function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setMode] = useState<"password" | "link">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<"idle" | "working" | "sent">("idle");
  const [error, setError] = useState<string | null>(() => URL_ERRORS[params.get("error") ?? ""] ?? null);
  const [cooldown, setCooldown] = useState(0);
  const next = safeNextPath(params.get("next"));

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function validEmail(): string | null {
    const parsed = emailSchema.safeParse(email.trim().toLowerCase());
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email");
      return null;
    }
    return parsed.data;
  }

  async function signInWithPassword(event: FormEvent) {
    event.preventDefault();
    const address = validEmail();
    if (!address) return;
    if (!password) {
      setError("Enter your password");
      return;
    }
    setError(null);
    setStatus("working");
    const { error: authError } = await getSupabaseBrowserClient().auth.signInWithPassword({ email: address, password });
    if (authError) {
      setStatus("idle");
      setError(friendlyPasswordError(authError.message));
      return;
    }
    // Keep the spinner while the portal loads.
    router.replace(next);
    router.refresh();
  }

  async function sendLink(event?: FormEvent) {
    event?.preventDefault();
    const address = validEmail();
    if (!address) return;
    setError(null);
    setStatus("working");
    const { error: authError } = await getSupabaseBrowserClient().auth.signInWithOtp({
      email: address,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        shouldCreateUser: true, // the database only lets invited emails through
      },
    });
    if (authError) {
      setStatus("idle");
      setError(friendlyLinkError(authError.message));
      return;
    }
    setStatus("sent");
    setCooldown(45);
  }

  function switchMode(nextMode: "password" | "link") {
    setMode(nextMode);
    setError(null);
    setStatus("idle");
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
          onClick={() => switchMode("password")}
        >
          Sign in with a password instead
        </button>
      </div>
    );
  }

  const working = status === "working";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Sign-in method">
        {(
          [
            { value: "password", label: "Password", icon: KeyRound },
            { value: "link", label: "Email link", icon: Mail },
          ] as const
        ).map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            data-testid={`login-mode-${value}`}
            onClick={() => switchMode(value)}
            className={cn(
              "flex h-9 items-center justify-center gap-2 rounded-lg text-sm font-medium transition",
              mode === value ? "bg-white text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      <form onSubmit={mode === "password" ? signInWithPassword : sendLink} className="space-y-4" noValidate>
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
              className={cn(inputClass, "pr-3")}
            />
          </div>
        </div>

        {mode === "password" ? (
          <div className="space-y-1.5">
            <label htmlFor="password" className="text-sm font-medium">
              Password
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(error)}
                className={cn(inputClass, "pr-11")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-subtle-foreground hover:bg-muted hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p id="login-error" role="alert" className="rounded-lg bg-hot-soft px-3 py-2 text-sm text-hot">
            {error}
          </p>
        ) : null}

        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={working}>
          {working ? <Loader2 className="animate-spin" /> : null}
          {mode === "password" ? "Sign in" : "Email me a sign-in link"}
          {working ? null : <ArrowRight />}
        </Button>
        <p className="text-center text-xs text-subtle-foreground">
          {mode === "password"
            ? "Forgot your password? Ask an admin to reset it."
            : "No password needed. Only invited team members can sign in."}
        </p>
      </form>
    </div>
  );
}
