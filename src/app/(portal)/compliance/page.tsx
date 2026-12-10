import type { Metadata } from "next";
import { Suspense } from "react";
import { ComplianceCenter } from "@/components/compliance/compliance-center";
import { PageError, PanelsSkeleton } from "@/components/outreach/page-states";
import { PageHeader } from "@/components/shell/page-header";
import { attempt } from "@/lib/attempt";
import { loadCompliancePage } from "@/lib/compliance/load";

export const metadata: Metadata = { title: "Compliance" };

export default function CompliancePage() {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Workspace" title="Compliance" description="Who must never be contacted, opt-out links for cold emails, data requests and the rules we follow." />
      <Suspense fallback={<PanelsSkeleton rows={3} />}>
        <ComplianceSection />
      </Suspense>
    </div>
  );
}

async function ComplianceSection() {
  const result = await attempt(loadCompliancePage());
  return result.ok ? <ComplianceCenter data={result.data} /> : <PageError error={result.error} />;
}
