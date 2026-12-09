import { Ban, Building2, Gauge, Rss, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { BrandWordmark } from "@/components/brand/logo";
import { APP } from "@/config/app";
import { botUserAgent } from "@/connectors/http";

export const metadata: Metadata = {
  title: "About our bot",
  description: "What the Madvert Labs lead portal bot reads, how often, and how to block it.",
};

const RULES = [
  { icon: Rss, title: "Public feeds and official APIs only", body: "It reads RSS/Atom feeds (including Google Alerts feeds) and official APIs our team has signed up for. It never logs in, never bypasses CAPTCHAs or paywalls, and never collects from LinkedIn, Facebook, Instagram or Upwork." },
  { icon: Gauge, title: "Gentle by design", body: "At most one request per second to any site, plus your Crawl-delay if you set one. It backs off on errors and honours Retry-After." },
  { icon: ShieldCheck, title: "robots.txt is respected", body: "robots.txt is checked before fetching from a site. If it says no, the page is skipped." },
  { icon: Building2, title: "A few pages of a company's own site", body: "When a business shows up as a lead, the bot may read its homepage and its public contact, about and team pages (usually 3–5 pages, once) to note the business email, phone, address and social links it publishes." },
  { icon: Ban, title: "Business information only", body: "Only public business posts and business contact details are kept. No home addresses or private data, and nothing is inferred about anyone beyond their published job title." },
];

export default function BotPage() {
  const ua = botUserAgent();
  const contact = process.env.BOT_CONTACT_EMAIL?.trim();
  return (
    <main className="app-backdrop min-h-dvh px-4 py-12">
      <article className="glass mx-auto max-w-3xl space-y-8 rounded-[28px] p-8 shadow-glass-lg sm:p-10">
        <BrandWordmark className="max-w-[260px]" />
        <header className="space-y-2">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">About our bot</h1>
          <p className="text-[15px] text-muted-foreground">
            {APP.name} uses a small bot to find businesses that publicly ask for help with leads, ads or marketing. If you saw it in your logs, here
            is what it does and how to stop it.
          </p>
        </header>

        <section className="space-y-2">
          <h2 className="font-semibold">How it identifies itself</h2>
          <pre className="overflow-x-auto rounded-xl bg-ink/[0.04] p-4 font-mono text-[13px]">User-Agent: {ua}</pre>
        </section>

        <ul className="grid gap-5 sm:grid-cols-2">
          {RULES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand shadow-sm ring-1 ring-border">
                <Icon className="size-[18px]" />
              </span>
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="text-[13.5px] text-muted-foreground">{body}</span>
              </span>
            </li>
          ))}
        </ul>

        <section className="space-y-2">
          <h2 className="font-semibold">How to block it</h2>
          <p className="text-[14px] text-muted-foreground">Add this to your site&apos;s robots.txt. It takes effect on the bot&apos;s next visit.</p>
          <pre className="overflow-x-auto rounded-xl bg-ink/[0.04] p-4 font-mono text-[13px]">{`User-agent: ${APP.botProductToken}\nDisallow: /`}</pre>
          {contact ? (
            <p className="text-[14px] text-muted-foreground">
              Questions or removal requests:{" "}
              <a className="font-medium text-brand hover:underline" href={`mailto:${contact}`}>
                {contact}
              </a>
            </p>
          ) : null}
        </section>
      </article>
    </main>
  );
}
