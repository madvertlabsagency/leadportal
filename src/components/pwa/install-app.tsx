"use client";

import { Download, MonitorDown, Share, SquarePlus, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { BrandTile } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

/**
 * "Install app" for phones and laptops.
 * - Chrome / Edge / Samsung Internet (Android, Windows, Mac, ChromeOS): the browser's own
 *   install prompt, opened from our button.
 * - iPhone / iPad: browsers there have no prompt, so we show the two taps for
 *   Share → Add to Home Screen.
 * - Safari on Mac: File → Add to Dock.
 * Hidden once the portal is running as an installed app.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type Platform = "ios" | "mac-safari" | "other";
type InstallState = { ready: boolean; standalone: boolean; canPrompt: boolean; platform: Platform };

const SERVER_STATE: InstallState = { ready: false, standalone: false, canPrompt: false, platform: "other" };

let deferredPrompt: InstallPromptEvent | null = null;
let installedNow = false;
let cached: InstallState = SERVER_STATE;
const listeners = new Set<() => void>();

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) return "ios";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua)) return "mac-safari";
  return "other";
}

function isStandalone(): boolean {
  return (
    installedNow ||
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function snapshot(): InstallState {
  const next: InstallState = { ready: true, standalone: isStandalone(), canPrompt: deferredPrompt !== null, platform: detectPlatform() };
  if (
    next.ready !== cached.ready ||
    next.standalone !== cached.standalone ||
    next.canPrompt !== cached.canPrompt ||
    next.platform !== cached.platform
  ) {
    cached = next;
  }
  return cached;
}

function emit() {
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  // Registered as soon as this module loads, because the browser fires the event only once.
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedNow = true;
    emit();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallApp() {
  const state = useSyncExternalStore(subscribe, snapshot, () => SERVER_STATE);
  const available = state.ready && !state.standalone && (state.canPrompt || state.platform === "ios" || state.platform === "mac-safari");

  async function promptInstall(): Promise<"prompted" | "instructions"> {
    if (deferredPrompt) {
      const event = deferredPrompt;
      deferredPrompt = null;
      emit();
      await event.prompt();
      await event.userChoice.catch(() => null);
      return "prompted";
    }
    return "instructions";
  }

  return { ...state, available, promptInstall };
}

function InstructionsModal({ open, onOpenChange, platform }: { open: boolean; onOpenChange: (open: boolean) => void; platform: Platform }) {
  const steps =
    platform === "mac-safari"
      ? [
          { icon: <MonitorDown />, text: <>In Safari&apos;s menu bar, click <b>File</b>.</> },
          { icon: <SquarePlus />, text: <>Choose <b>Add to Dock…</b>, then <b>Add</b>.</> },
        ]
      : [
          { icon: <Share />, text: <>Tap the <b>Share</b> button (the square with an arrow). In Safari it&apos;s at the bottom; in Chrome it&apos;s at the top right.</> },
          { icon: <SquarePlus />, text: <>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</> },
        ];
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={platform === "mac-safari" ? "Install on your Mac" : "Install on your iPhone or iPad"}
      description="It opens full screen from your Home Screen or Dock, just like an app. No App Store needed."
      icon={<Download />}
    >
      <ol className="space-y-3" data-testid="install-steps">
        {steps.map((step, i) => (
          <li key={i} className="flex items-start gap-3 rounded-2xl bg-white p-3 ring-1 ring-border">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand [&_svg]:size-4">{step.icon}</span>
            <p className="pt-1 text-[14px] leading-snug">
              <span className="mr-1 font-semibold text-muted-foreground">{i + 1}.</span>
              {step.text}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[12.5px] text-muted-foreground">Sign in once inside the app. Updates arrive by themselves; there&apos;s nothing to re-install.</p>
    </Modal>
  );
}

/** Sidebar / menu button. Renders nothing where installing isn't possible or it's already installed. */
export function InstallAppButton({ className }: { className?: string }) {
  const install = useInstallApp();
  const [help, setHelp] = useState(false);
  if (!install.available) return null;
  return (
    <>
      <Button
        variant="secondary"
        className={cn("w-full justify-start gap-2.5", className)}
        onClick={async () => {
          if ((await install.promptInstall()) === "instructions") setHelp(true);
        }}
        data-testid="install-app"
      >
        <Download className="size-4 text-brand" /> Install app
      </Button>
      <InstructionsModal open={help} onOpenChange={setHelp} platform={install.platform} />
    </>
  );
}

const DISMISS_KEY = "madvert.install.dismissedAt";
const DISMISS_DAYS = 14;

function wasDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/** A one-time card on phones and tablets: "Install Madvert Leads". Hidden for 14 days after "Not now". */
export function InstallBanner() {
  const install = useInstallApp();
  const [dismissed, setDismissed] = useState(true);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    // localStorage only exists in the browser, so this is read after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDismissed(wasDismissed());
  }, []);

  if (!install.available || dismissed) return null;
  const close = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    setDismissed(true);
  };

  return (
    <>
      <div
        className="glass fixed inset-x-3 z-30 flex items-center gap-3 rounded-2xl p-3 shadow-glass-lg lg:hidden"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}
        role="region"
        aria-label="Install the app"
        data-testid="install-banner"
      >
        <BrandTile className="size-10" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold leading-tight">Install Madvert Leads</p>
          <p className="text-[12.5px] leading-snug text-muted-foreground">Open it from your home screen like an app.</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={async () => {
            if ((await install.promptInstall()) === "instructions") setHelp(true);
            else close();
          }}
        >
          Install
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Not now" onClick={close}>
          <X />
        </Button>
      </div>
      <InstructionsModal
        open={help}
        onOpenChange={(open) => {
          setHelp(open);
          if (!open) close();
        }}
        platform={install.platform}
      />
    </>
  );
}
