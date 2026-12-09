import type { Platform } from "./constants";
import type { MessageReview } from "./types";

/**
 * Rules-only message check: scores an outreach message 0–100 without AI, and supplies the hard
 * rules (length limits, opt-out line, no "we monitor you" language) that also cap the AI's score.
 */

export type ReviewContext = {
  platform: Platform;
  step: number;
  subject?: string | null;
  /** What we know about the business the message is for. */
  companyName?: string | null;
  personName?: string | null;
  icpName?: string | null;
  /** Their signal: the summary / quote that shows the need. */
  signal?: string | null;
};

type Check = MessageReview["checks"][number];

const PLACEHOLDER = /\{\s*(first_name|name|company|their_problem|city|role|signal)\s*\}/i;
const VALUE_WORDS =
  /\b(booked|appointments?|leads?|enquir(y|ies)|inquir(y|ies)|buyers?|clients?|customers?|cost per lead|cpl|roas|pipeline|sales|case stud(y|ies)|results?|calls?|meetings?|revenue|projects?)\b/i;
const PROOF = /(\d+\s?%|\$\s?\d|\d+\s?(x|k)\b|\b\d{2,}\b\s+(leads|appointments|clients|calls|projects)|case stud)/i;
const ASK = /\?|\b(worth a|open to|happy to|would you|can i|shall we|quick (call|chat)|10[- ]minute|15[- ]minute|reply)\b/i;
const SPAM = [
  /\bguarantee(d)?\b/i,
  /\b100\s?%/i,
  /\bact now\b/i,
  /\blimited time\b/i,
  /\bfree money\b/i,
  /\brisk[- ]free\b/i,
  /!!+/,
  /\bdear (sir|madam)\b/i,
  /\bhope this (email|message) finds you\b/i,
  /\bto whom it may concern\b/i,
];
const CREEPY = /\b(we (monitor|track|scraped|scrape|watched)|tracking your|our bot|our software (found|flagged) you|we saw you online)\b/i;
const SENSITIVE = /\b(muslim|christian|jewish|hindu|religio|ethnic|race|pregnan|disabilit|your age|sexual)/i;
const OPT_OUT = /(reply\s+["“']?(no|stop|unsubscribe)|unsubscribe|opt[- ]out|not relevant|won'?t (follow up|reach out)|let me know if (this|it) isn'?t)/i;

/** Ideal length (characters) per platform and step; [min, max, hardMax]. */
function lengthRange(platform: Platform, step: number): [number, number, number | null] {
  switch (platform) {
    case "linkedin":
      return step === 1 ? [120, 300, 300] : [80, 600, 8000];
    case "email":
      return step === 1 ? [250, 900, null] : [120, 600, null];
    case "whatsapp":
      return [60, 450, null];
    case "phone":
      return [200, 900, null];
    default:
      return [60, 700, null];
  }
}

const clamp10 = (n: number) => Math.max(0, Math.min(10, Math.round(n)));

export function verdictFor(score: number): string {
  if (score >= 80) return "Ready to send";
  if (score >= 65) return "Good: a few small fixes";
  if (score >= 50) return "Needs work before sending";
  return "Rewrite it: this will likely be ignored";
}

/** Rules that must hold whatever the AI thinks. Returns issues and a cap on the score. */
export function hardRules(message: string, ctx: ReviewContext): { issues: string[]; cap: number } {
  const issues: string[] = [];
  let cap = 100;
  const [, , hardMax] = lengthRange(ctx.platform, ctx.step);
  if (hardMax !== null && message.length > hardMax) {
    issues.push(
      ctx.platform === "linkedin" && ctx.step === 1
        ? `LinkedIn connection notes are limited to 300 characters; this one is ${message.length}.`
        : `This is ${message.length} characters; the platform limit is ${hardMax}.`,
    );
    cap = Math.min(cap, 55);
  }
  if (ctx.platform === "email" && ctx.step === 1 && !OPT_OUT.test(message)) {
    issues.push('Cold emails need an easy way to opt out (e.g. "Reply \'no\' and I won\'t follow up"). CAN-SPAM requires it in the US.');
    cap = Math.min(cap, 75);
  }
  if (CREEPY.test(message)) {
    issues.push("Don't say you monitored or tracked them. Mention their public post naturally instead.");
    cap = Math.min(cap, 50);
  }
  if (SENSITIVE.test(message)) {
    issues.push("Remove references to religion, ethnicity, age, health or other personal traits.");
    cap = Math.min(cap, 30);
  }
  return { issues, cap };
}

export function reviewWithRules(message: string, ctx: ReviewContext, now: Date = new Date()): MessageReview {
  const text = message.trim();
  const lower = text.toLowerCase();
  const strengths: string[] = [];
  const issues: string[] = [];

  // 1. Personal to them
  const firstName = ctx.personName?.split(/\s+/)[0]?.toLowerCase();
  const mentionsName = Boolean(firstName && firstName.length > 1 && lower.includes(firstName));
  const mentionsCompany = Boolean(ctx.companyName && lower.includes(ctx.companyName.toLowerCase().split(/\s+/)[0]));
  const placeholders = PLACEHOLDER.test(text);
  const referencesPost = /\b(saw|noticed|read|came across|your (post|ad|job|listing|question|comment))\b/i.test(text);
  let personal = (mentionsName || placeholders ? 4 : 0) + (mentionsCompany || placeholders ? 2 : 0) + (referencesPost ? 4 : 0);
  if (/\b(hi|hello|hey)\s+there\b/i.test(text)) personal -= 2;
  personal = clamp10(personal);
  if (personal >= 7) strengths.push("Feels written for them, not a mass message");
  else issues.push("Make it personal: use their name and mention what they posted about.");

  // 2. Relevant to their business
  const icpWords = (ctx.icpName ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
  const signalWords = (ctx.signal ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4);
  const icpHit = icpWords.some((w) => lower.includes(w));
  const signalHits = new Set(signalWords.filter((w) => lower.includes(w))).size;
  let relevance = (VALUE_WORDS.test(text) ? 4 : 0) + (icpHit || placeholders ? 3 : 0) + Math.min(3, signalHits);
  relevance = clamp10(relevance);
  if (relevance >= 7) strengths.push("Speaks to their business and their problem");
  else issues.push(`Tie it to their business${ctx.icpName ? ` (${ctx.icpName})` : ""}: what result would they get?`);

  // 3. Clear value / proof
  let value = (VALUE_WORDS.test(text) ? 5 : 1) + (PROOF.test(text) ? 4 : 0) + (/\b(idea|test|plan|audit|example)\b/i.test(text) ? 1 : 0);
  value = clamp10(value);
  if (PROOF.test(text)) strengths.push("Includes proof (a number or case study)");
  else issues.push("Add one concrete proof point, e.g. a result you got for a similar business.");

  // 4. Easy next step
  const questions = (text.match(/\?/g) ?? []).length;
  let cta = ASK.test(text) ? 8 : 2;
  if (questions > 2) cta -= 3;
  if (/\b(buy|purchase|sign up|pay)\b/i.test(text) && ctx.step === 1) cta -= 3;
  cta = clamp10(cta);
  if (cta >= 7) strengths.push("Ends with one easy question");
  else issues.push("End with one low-effort question they can answer in a few words.");

  // 5. Length for the platform
  const [min, max] = lengthRange(ctx.platform, ctx.step);
  let length = 10;
  if (text.length < min) length = 5;
  if (text.length > max) length = Math.max(2, 10 - Math.ceil((text.length - max) / 120));
  if (length < 8) issues.push(text.length < min ? "A bit too short to show value." : `Too long for ${ctx.platform === "email" ? "a cold email" : "this platform"}: aim for under ${max} characters.`);

  // 6. Tone: human, not spammy
  const spamHits = SPAM.filter((r) => r.test(text)).length;
  const shouting = (text.match(/\b[A-Z]{4,}\b/g) ?? []).length;
  const links = (text.match(/https?:\/\//g) ?? []).length;
  const emojis = (text.match(/\p{Extended_Pictographic}/gu) ?? []).length;
  let tone = 10 - spamHits * 3 - shouting * 2 - Math.max(0, links - 1) * 2 - Math.max(0, emojis - 2);
  tone = clamp10(tone);
  if (tone < 7) issues.push("Sounds salesy: drop hype words, ALL CAPS, extra links or emojis.");

  // 7. Subject line (email)
  const checks: Check[] = [
    { key: "personal", label: "Personal to them", score: personal, note: personal >= 7 ? "Uses their name / their post" : "Generic opener" },
    { key: "relevance", label: "Fits their business", score: relevance, note: relevance >= 7 ? "Clearly about their problem" : "Could be sent to anyone" },
    { key: "value", label: "Clear value and proof", score: value, note: PROOF.test(text) ? "Has proof" : "No proof point" },
    { key: "cta", label: "Easy next step", score: cta, note: cta >= 7 ? "One clear question" : "No clear ask" },
    { key: "length", label: "Right length", score: length, note: `${text.length} characters` },
    { key: "tone", label: "Human, not salesy", score: tone, note: tone >= 8 ? "Natural tone" : "Some hype or spam signals" },
  ];
  if (ctx.platform === "email") {
    const subject = ctx.subject?.trim() ?? "";
    const words = subject ? subject.split(/\s+/).length : 0;
    let subjectScore = subject ? (words >= 2 && words <= 8 ? 9 : 6) : 0;
    if (/[A-Z]{4,}|!|free|urgent/i.test(subject)) subjectScore -= 3;
    subjectScore = clamp10(subjectScore);
    checks.push({ key: "subject", label: "Subject line", score: subjectScore, note: subject ? `${words} words` : "Missing" });
    if (subjectScore < 7) issues.push(subject ? "Keep the subject short (2–8 words), calm and specific." : "Add a short, specific subject line.");
  }

  const raw = Math.round((checks.reduce((sum, c) => sum + c.score, 0) / (checks.length * 10)) * 100);
  const hard = hardRules(text, ctx);
  const score = Math.min(raw, hard.cap);
  return {
    score,
    verdict: verdictFor(score),
    checks,
    strengths: strengths.slice(0, 4),
    issues: [...hard.issues, ...issues].slice(0, 6),
    improved: null,
    improvedSubject: null,
    mode: "rules",
    model: null,
    checkedAt: now.toISOString(),
  };
}

/** Fills {first_name}, {company}, {their_problem}… in a template for one lead. */
export function fillTemplate(
  body: string,
  facts: { personName?: string | null; companyName?: string | null; problem?: string | null; city?: string | null; role?: string | null },
): string {
  const first = facts.personName?.trim().split(/\s+/)[0] ?? "";
  return body
    .replace(/\{\s*first_name\s*\}/gi, first || "there")
    .replace(/\{\s*name\s*\}/gi, facts.personName?.trim() || "there")
    .replace(/\{\s*company\s*\}/gi, facts.companyName?.trim() || "your team")
    .replace(/\{\s*their_problem\s*\}/gi, facts.problem?.trim() || "growing your pipeline")
    .replace(/\{\s*city\s*\}/gi, facts.city?.trim() || "your area")
    .replace(/\{\s*role\s*\}/gi, facts.role?.trim() || "your role");
}
