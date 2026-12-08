/** Static brand + product configuration. Anything a manager should change lives in the `settings` table instead. */
export const APP = {
  name: "Madvert Labs",
  product: "Intent Lead Portal",
  tagline: "Digital Marketing & Growth Systems",
  /** robots.txt product token: site owners can block us with `User-agent: MadvertLabsLeadPortal`. */
  botProductToken: "MadvertLabsLeadPortal",
  /** Identifies our collectors to the sites they read (compliance: be a polite, identifiable bot). */
  botUserAgent: "MadvertLabsLeadPortal/1.0 (+intent-signal-collector)",
} as const;
