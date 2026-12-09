import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { TemplatesBoard } from "@/components/templates/templates-board";
import { attempt } from "@/lib/attempt";
import { loadTemplates } from "@/lib/outreach/load";

export const metadata: Metadata = { title: "Templates" };

export default function TemplatesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Outreach"
        title="Message templates"
        description="Save the messages that work and reuse them in one click. Every template gets a 0–100 score for how well it fits your business, with a better version when it can be improved."
      />
      <Suspense fallback={<PanelsSkeleton />}>
        <TemplatesLoader />
      </Suspense>
    </div>
  );
}

async function TemplatesLoader() {
  const result = await attempt(loadTemplates());
  if (!result.ok) return <PageError error={result.error} />;
  return <TemplatesBoard data={result.data} />;
}
