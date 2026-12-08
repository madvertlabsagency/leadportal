"use client";

import { useEffect, useState } from "react";

/**
 * A clock that starts at the server render time (so SSR and hydration print the same
 * "4m ago") and then ticks on the client.
 */
export function useNow(initial: number, everyMs = 30_000): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
