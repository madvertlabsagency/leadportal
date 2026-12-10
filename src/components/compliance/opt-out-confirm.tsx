"use client";

import { CheckCircle2 } from "lucide-react";
import { useState, useTransition } from "react";
import { confirmOptOut } from "@/app/opt-out/actions";
import { Button } from "@/components/ui/button";

/** The one button on the public opt-out page. A real click is required, so link scanners can't opt people out. */
export function OptOutConfirm({ token, masked }: { token: string; masked: string }) {
  const [state, setState] = useState<{ done: boolean; error: string | null }>({ done: false, error: null });
  const [pending, start] = useTransition();

  if (state.done) {
    return (
      <div className="space-y-2" role="status">
        <CheckCircle2 className="size-8 text-success" aria-hidden />
        <h1 className="text-[22px] font-semibold tracking-tight">You won&apos;t hear from us again</h1>
        <p className="text-[15px] text-muted-foreground">{masked} is on our do-not-contact list. Nobody on our team can email, call or message you from now on.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h1 className="text-[22px] font-semibold tracking-tight">Stop our emails?</h1>
        <p className="text-[15px] text-muted-foreground">
          We&apos;ll add <span className="font-medium text-foreground">{masked}</span> to our do-not-contact list, and nobody on our team will contact you again.
        </p>
      </div>
      <Button
        variant="primary"
        className="w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            try {
              const result = await confirmOptOut(token);
              setState(result.ok ? { done: true, error: null } : { done: false, error: result.error });
            } catch {
              setState({ done: false, error: "We couldn't reach our server. Please try again, or reply to our email with “unsubscribe”." });
            }
          })
        }
        data-testid="confirm-opt-out"
      >
        {pending ? "Saving…" : "Yes, stop contacting me"}
      </Button>
      {state.error ? (
        <p className="text-[13.5px] text-hot" role="alert">
          {state.error}
        </p>
      ) : null}
      <p className="text-[12.5px] text-subtle-foreground">You don&apos;t need an account or a password. This takes effect immediately.</p>
    </div>
  );
}
