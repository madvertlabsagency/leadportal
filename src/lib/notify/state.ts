import { z } from "zod";

/** Stored in settings under "notification_state" after each digest or alert run. */
export const NOTIFY_STATE_KEY = "notification_state";

const outcomeSchema = z.record(z.string(), z.string());

export const notifyStateSchema = z
  .object({
    last_digest_at: z.string().nullable(),
    last_digest_leads: z.number().nullable(),
    last_digest_result: outcomeSchema.nullable(),
    last_alert_at: z.string().nullable(),
    last_alert_count: z.number().nullable(),
    last_alert_result: outcomeSchema.nullable(),
    last_error: z.string().nullable(),
  })
  .partial();
export type NotifyState = z.infer<typeof notifyStateSchema>;
