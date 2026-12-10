import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { Toaster } from "sonner";
import { ServiceWorker } from "@/components/pwa/service-worker";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Madvert Labs · Intent Lead Portal", template: "%s · Madvert Labs" },
  description: "Real-time intent leads for the Madvert Labs sales team.",
  robots: { index: false, follow: false },
  applicationName: "Madvert Leads",
  appleWebApp: { capable: true, title: "Madvert Leads", statusBarStyle: "default" },
  icons: { apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }] },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#f5f8fc",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} h-full`}>
      <body className="min-h-full">
        <TooltipProvider>{children}</TooltipProvider>
        <ServiceWorker />
        <Toaster
          position="bottom-right"
          mobileOffset={{ bottom: "calc(env(safe-area-inset-bottom) + 80px)" }}
          toastOptions={{ classNames: { toast: "!rounded-xl !border-border !shadow-glass-lg" } }}
        />
      </body>
    </html>
  );
}
