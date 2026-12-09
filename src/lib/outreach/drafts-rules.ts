import type { IntentType } from "@/lib/leads/types";
import type { DraftToSave } from "./repo";
import type { Tone } from "./schemas";

/**
 * Built-in drafts for rules-only mode (no AI key, budget reached or demo): solid, editable
 * starting points that reference the lead's own signal. Same channels as the AI drafts.
 */

export type DraftFacts = {
  personName: string | null;
  companyName: string | null;
  icpName: string | null;
  intentType: IntentType | string;
  summary: string | null;
  city: string | null;
  brandName: string;
};

const OPT_OUT = "If this isn't relevant, just reply \"no\" and I won't follow up.";

/** What they said they need, in a phrase that reads naturally after "saw your post about…". */
function problemPhrase(intent: string): string {
  switch (intent) {
    case "looking_for_agency":
      return "looking for help with your ads and lead flow";
    case "hiring_marketer":
      return "hiring for paid social / lead generation";
    case "complaining_about_leads":
      return "lead quality and cost per lead";
    case "asking_recommendation":
      return "finding a good lead-generation partner";
    default:
      return "growing your pipeline";
  }
}

function offerFor(icpName: string | null): string {
  const icp = (icpName ?? "").toLowerCase();
  if (icp.includes("solar")) return "Meta ads that book qualified homeowner appointments straight into your calendar";
  if (icp.includes("interior") || icp.includes("fit")) return "Instagram and Meta campaigns that bring in villa and office project enquiries";
  if (icp.includes("real estate") || icp.includes("property")) return "Meta campaigns that bring in qualified buyer and investor leads for your launches";
  if (icp.includes("dental") || icp.includes("clinic")) return "Meta campaigns that fill your appointment book with new patients";
  return "Meta ads and funnels that turn into qualified, booked conversations";
}

export function rulesDrafts(facts: DraftFacts, tone: Tone): DraftToSave[] {
  const first = facts.personName?.trim().split(/\s+/)[0] ?? null;
  const hi = tone === "professional" ? (first ? `Hello ${first},` : "Hello,") : first ? `Hi ${first},` : "Hi there,";
  const company = facts.companyName ?? "your team";
  const problem = problemPhrase(facts.intentType);
  const offer = offerFor(facts.icpName);
  const short = tone === "direct";
  const sign = "\n\n<rep name>\n" + facts.brandName;

  const note = short
    ? `${hi} saw your post about ${problem}. We run ${offer.split(" that ")[0]} for businesses like ${company}. Open to connecting?`
    : `${hi} saw your post about ${problem}. We help businesses like ${company} with ${offer}. Would be great to connect.`;

  const emailBody = [
    hi,
    "",
    `I saw your post about ${problem}${facts.city ? ` in ${facts.city}` : ""}. We help businesses like ${company} with ${offer}.`,
    "",
    short
      ? "Worth a 10-minute call to see if it fits?"
      : "Happy to share the first two things we'd test for you, no strings attached. Would a quick 10-minute call this week be useful?",
    sign,
    "",
    OPT_OUT,
  ].join("\n");

  return [
    { channel: "linkedin_note", subject: null, body: note.slice(0, 300) },
    {
      channel: "linkedin_followup_1",
      subject: null,
      body: `Thanks for connecting${first ? `, ${first}` : ""}! On your post about ${problem}: the quickest win we usually see is a short qualifying form on the ad, so only serious enquiries reach you. Want me to sketch what that would look like for ${company}?`,
    },
    {
      channel: "linkedin_followup_2",
      subject: null,
      body: `${first ? `${first}, ` : ""}one more idea: retargeting people who started the form but didn't finish often adds 15–25% more leads at almost no extra cost. Happy to walk you through it if helpful.`,
    },
    {
      channel: "linkedin_followup_3",
      subject: null,
      body: `I'll leave it here so I don't crowd your inbox. If ${problem} becomes a priority again, I'm happy to help. Best of luck with everything at ${company}!`,
    },
    { channel: "email", subject: `idea for ${company}`.toLowerCase().slice(0, 60), body: emailBody },
    {
      channel: "email_followup_1",
      subject: null,
      body: `${hi}\n\nQuick follow-up on my note about ${problem}. Would it help if I sent a one-page plan of what we'd test first for ${company}?\n\n${OPT_OUT}`,
    },
    {
      channel: "email_followup_2",
      subject: null,
      body: `${hi}\n\nLast note from me. If getting more qualified leads is on your list this quarter, just reply "yes" and I'll send times for a short call.\n\n${OPT_OUT}`,
    },
    {
      channel: "whatsapp",
      subject: null,
      body: `${hi} this is <rep name> from ${facts.brandName}. I saw your post about ${problem}. We help businesses like ${company} with ${offer.split(" that ")[0]}. Can I send you a short example?`,
    },
    {
      channel: "call_opener",
      subject: null,
      body: [
        `"Hi${first ? ` ${first}` : ""}, it's <rep name> from ${facts.brandName}. Did I catch you at an OK time for 30 seconds?"`,
        `"I saw your post about ${problem}, so I thought I'd call rather than email."`,
        `"We help businesses like ${company} with ${offer}."`,
        `"Out of curiosity: where do most of your new enquiries come from today?"`,
        `(If interested) "Could we book 15 minutes this week to look at it properly?"`,
      ].join("\n"),
    },
  ];
}
