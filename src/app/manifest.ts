import type { MetadataRoute } from "next";

/** Lets the portal be installed as an app on phones (Add to Home Screen) and laptops (Install app). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Madvert Labs · Intent Lead Portal",
    short_name: "Madvert Leads",
    description: "Real-time intent leads, outreach tracking and follow-ups for the Madvert Labs team.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f5f8fc",
    theme_color: "#f5f8fc",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Tasks due", short_name: "Tasks", url: "/tasks", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
      { name: "Log outreach", short_name: "Outreach", url: "/outreach", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
      { name: "Leads", short_name: "Leads", url: "/leads", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
    ],
  };
}
