"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TIER_LABELS } from "@/lib/leads/format";
import type { FeedLead } from "@/lib/leads/types";

const PREFS_KEY = "madvert.feed.alerts";
type Prefs = { sound: boolean; notify: boolean };

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { sound: false, notify: false, ...JSON.parse(raw) };
  } catch {
    /* private mode / SSR */
  }
  return { sound: false, notify: false };
}

/** A soft two-note chime generated with Web Audio (no audio file to load). */
function playChime(ctx: AudioContext, hot: boolean) {
  const notes = hot ? [880, 1318.5] : [659.25, 987.77];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + i * 0.12;
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.5);
  });
}

/** Optional sound + browser notification when a new lead arrives. Off by default; remembered per browser. */
export function useFeedAlerts() {
  const [prefs, setPrefs] = useState<Prefs>({ sound: false, notify: false });
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    // Hydrate saved preferences after mount (localStorage is browser-only).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(readPrefs());
  }, []);

  const save = (next: Prefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const toggleSound = () => {
    if (!prefs.sound) {
      // Browsers only allow audio after a user gesture — this click is it.
      audio.current ??= new AudioContext();
      void audio.current.resume();
      playChime(audio.current, false);
    }
    save({ ...prefs, sound: !prefs.sound });
  };

  const toggleNotify = async () => {
    if (prefs.notify) return save({ ...prefs, notify: false });
    if (!("Notification" in window)) return;
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    save({ ...prefs, notify: permission === "granted" });
  };

  const announce = useCallback(
    (lead: FeedLead) => {
      if (prefs.sound && lead.scoreTier !== "cold") {
        audio.current ??= new AudioContext();
        if (audio.current.state === "running") playChime(audio.current, lead.scoreTier === "hot");
      }
      if (prefs.notify && document.visibilityState === "hidden" && Notification.permission === "granted") {
        const n = new Notification(`${TIER_LABELS[lead.scoreTier]} lead · ${lead.leadScore}`, {
          body: `${lead.companyName ?? "New company"} — ${lead.summary ?? lead.evidenceQuote ?? ""}`.slice(0, 180),
          tag: lead.id,
          icon: "/icon.svg",
        });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    },
    [prefs],
  );

  return { prefs, toggleSound, toggleNotify, announce };
}
