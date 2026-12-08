import { buildContactChannels, countReachableChannels } from "@/lib/leads/channels";
import { scoreLead, type ScoreBreakdown, type ScoringConfig } from "@/lib/leads/scoring";
import type { Channel } from "@/lib/leads/types";
import { domainOf } from "./classification-parse";
import type { Classification, IcpRule } from "./types";

export type Decision =
  | { accept: false; reason: string }
  | {
      accept: true;
      icp: IcpRule | null;
      breakdown: ScoreBreakdown;
      channels: Channel[];
      domain: string | null;
    };

/**
 * Accept or reject a classified signal. Pure, so it is unit-tested.
 *  * not relevant / wrong ICP → reject with the classifier's reason;
 *  * intent below the minimum → reject;
 *  * `force` (a person pressed "Save as lead anyway") skips both checks.
 */
export function decide(input: {
  classification: Classification;
  icps: IcpRule[];
  minIntentScore: number;
  scoring: ScoringConfig;
  postedAt: Date | null;
  sourceUrl: string;
  force?: boolean;
  now?: Date;
}): Decision {
  const c = input.classification;
  const icp = c.icpSlug ? (input.icps.find((i) => i.slug === c.icpSlug) ?? null) : null;

  if (!input.force) {
    if (!c.isRelevant || !icp) {
      const who =
        c.posterType === "agency_or_vendor"
          ? "Seller/agency post"
          : c.posterType === "job_seeker"
            ? "Job seeker"
            : c.posterType === "consumer"
              ? "Consumer, not a business"
              : !icp
                ? "Not one of our ICPs"
                : "Not a lead";
      return { accept: false, reason: `${who}: ${c.reasoning || "no buying intent"}`.slice(0, 500) };
    }
    if (c.intentScore < input.minIntentScore) {
      return { accept: false, reason: `Intent ${c.intentScore} is below the minimum ${input.minIntentScore}` };
    }
  }

  const domain = domainOf(c.companyWebsite);
  const contactChannels = buildContactChannels({
    company: { website: c.companyWebsite, domain },
    contact: { email: c.email, email_status: c.email ? "public" : null, phone: c.phone },
    personName: c.personName,
    companyName: c.companyName,
    sourceUrl: input.sourceUrl,
  });
  const channels = (Object.entries(contactChannels) as [Channel, unknown][])
    .filter(([key, value]) => value !== null && key !== "post")
    .map(([key]) => key);

  const breakdown = scoreLead(
    {
      intentScore: c.intentScore,
      postedAt: input.postedAt,
      now: input.now,
      country: c.country,
      icpCountries: icp?.countries ?? [],
      reachableChannels: countReachableChannels(contactChannels),
    },
    input.scoring,
  );

  return { accept: true, icp, breakdown, channels, domain };
}
