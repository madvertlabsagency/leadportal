"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/outreach/schemas";

/**
 * Runs a server action in a transition and reports the result as a toast. `onSuccess` gets the
 * action's data (ids, follow-up date…). Returns [pending, run].
 */
export function useAction() {
  const [pending, startTransition] = useTransition();
  function run<T>(
    action: () => Promise<ActionResult<T>>,
    options: { onSuccess?: (data: T | undefined) => void; quiet?: boolean } = {},
  ) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          if (result.message && !options.quiet) toast.success(result.message);
          options.onSuccess?.(result.data);
        } else {
          toast.error(result.error);
        }
      } catch {
        toast.error("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }
  return [pending, run] as const;
}
