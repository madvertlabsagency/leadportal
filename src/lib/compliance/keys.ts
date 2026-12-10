import "server-only";

import { optOutKey } from "@/lib/workspace/opt-out";

/** The opt-out signing key. Demo mode uses a fixed demo-only key (its links only work in the demo). */
export function optOutKeyFor(mode: "live" | "demo") {
  return mode === "demo" ? optOutKey({ OPT_OUT_SECRET: "madvert-demo-only" }) : optOutKey();
}
