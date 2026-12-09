import { BellRing, MessageCircleReply, Send, UserRoundPlus } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { DailyCounters } from "@/components/outreach/daily-counters";
import { Panel } from "@/components/outreach/controls";
import { OutreachLog } from "@/components/outreach/outreach-log";
import { OutsideOutreachForm } from "@/components/outreach/outside-outreach-form";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { PageHeader } from "@/components/shell/page-header";
import { OUTCOMES, type Outcome } from "@/lib/outreach/constants";
import { attempt } from "@/lib/attempt";
import { loadOutreachPage, platformFromParam } from "@/lib/outreach/load";

export const metadata: Metadata = { title: "Outreach" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function OutreachPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Outreach"
        title="Outreach tracking"
        description="Log everyone you pitch, including founders you message directly on LinkedIn. We remind you to follow up if they don't reply, and track who's interested, who said no, and who to stop contacting."
      />
      <Suspense fallback={<PanelsSkeleton rows={6} />}>
        {searchParams.then((params) => (
          <OutreachLoader params={params} />
        ))}
      </Suspense>
    </div>
  );
}

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function OutreachLoader({ params }: { params: Record<string, string | string[] | undefined> }) {
  const platform = platformFromParam(one(params.platform));
  const by = one(params.by);
  const sentBy = by && /^[A-Za-z0-9-]{1,64}$/.test(by) ? by : null;
  const outcomeParam = one(params.outcome);
  const outcome: Outcome | "waiting" | null =
    outcomeParam === "waiting" ? "waiting" : (OUTCOMES as readonly string[]).includes(outcomeParam ?? "") ? (outcomeParam as Outcome) : null;
  const result = await attempt(loadOutreachPage({ platform, sentBy, outcome, limit: 200 }));
  if (!result.ok) return <PageError error={result.error} />;
  const data = result.data;
  return (
    <div className="space-y-5">
      <DailyCounters limits={data.settings.dailyLimits} usage={data.usageToday} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel
          id="add"
          title="Add outreach you did outside the portal"
          icon={<UserRoundPlus />}
          description="Messaged a founder directly on LinkedIn, by email or on WhatsApp? Record it here: we create the lead if it's new."
        >
          <OutsideOutreachForm icps={data.icps} templates={data.templates} settings={data.settings} />
        </Panel>
        <HowItWorks days={data.settings.followUpDays} />
      </div>
      <OutreachLog items={data.log} filter={{ platform, sentBy, outcome }} team={data.team} meId={data.me.id} renderedAt={data.renderedAt} />
    </div>
  );
}

function HowItWorks({ days }: { days: number[] }) {
  const steps = [
    { icon: <Send />, title: "Log every message", text: "From a lead's page, or with this form for people you found yourself. Paste what you sent so the team sees it." },
    {
      icon: <BellRing />,
      title: `Reminders on day ${days.join(" and ")}`,
      text: "No reply? A follow-up task appears in Tasks (with a red counter in the menu) and on the lead. One last check after that, then it stops.",
    },
    {
      icon: <MessageCircleReply />,
      title: "Record how they responded",
      text: "Interested, meeting booked, not now, not interested, or stop. The lead moves to the right stage and follow-ups stop or reschedule.",
    },
  ];
  return (
    <aside className="glass space-y-4 rounded-[20px] p-5 lg:sticky lg:top-6" aria-label="How outreach tracking works">
      <p className="text-[15px] font-semibold tracking-tight">How tracking works</p>
      <ol className="space-y-4">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand [&_svg]:size-4">{step.icon}</span>
            <div>
              <p className="text-[13.5px] font-semibold">
                {i + 1}. {step.title}
              </p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="rounded-xl bg-muted/70 p-3 text-[12px] leading-relaxed text-muted-foreground">
        The portal never logs in to LinkedIn or sends messages for you. You send from your own account; the portal keeps the record and the reminders.
      </p>
    </aside>
  );
}
