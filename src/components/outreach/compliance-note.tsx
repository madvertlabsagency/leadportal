import { ShieldCheck } from "lucide-react";
import type { Platform } from "@/lib/outreach/constants";
import { cn } from "@/lib/utils";

const NOTES: Partial<Record<Platform, string>> = {
  email:
    "CAN-SPAM & UAE PDPL: business addresses only, say who you are, add your business postal address and an opt-out link (make one in Compliance), and stop at once if they ask. Opt-outs go on the Do-Not-Contact list automatically.",
  whatsapp:
    "Only message business numbers they published themselves, introduce yourself, and stop if they ask (UAE PDPL). Mark it with “Stop: don't contact again”.",
  linkedin:
    "Send from your own LinkedIn account, by hand. The portal never logs in to or automates LinkedIn; it only keeps your record.",
  phone:
    "Business numbers only. UAE numbers: call 9:00 am to 6:00 pm UAE time and check the TDRA Do Not Call Register first (Cabinet Resolution 56/2024). Say who you are and stop if they ask.",
};

/** The reminder shown on every outreach screen (CAN-SPAM / UAE PDPL). */
export function ComplianceNote({ platform, className }: { platform: Platform; className?: string }) {
  const text =
    NOTES[platform] ??
    "Business contacts only. Say who you are, keep it relevant to what they posted, and stop at once if they ask (CAN-SPAM, UAE PDPL).";
  return (
    <p className={cn("flex gap-2 rounded-xl bg-muted/70 px-3 py-2 text-[12px] leading-snug text-muted-foreground", className)}>
      <ShieldCheck className="mt-px size-3.5 shrink-0 text-success" aria-hidden />
      <span>{text}</span>
    </p>
  );
}
