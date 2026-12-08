import type { Metadata } from "next";
import { Suspense } from "react";
import { PasswordForm, ProfileForm } from "@/components/account/account-forms";
import { PageHeader } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMember } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { ROLE_INFO } from "@/lib/team/schemas";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage() {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Your account" title="Account" description="Your name and password." />
      <Suspense fallback={<Skeleton className="h-64 rounded-[20px]" />}>
        <AccountForms />
      </Suspense>
    </div>
  );
}

async function AccountForms() {
  const me = await requireMember();
  return (
    <div className="space-y-5">
      <ProfileForm key={me.fullName} fullName={me.fullName} email={me.email} roleLabel={ROLE_INFO[me.role].label} />
      <PasswordForm demo={isDemoMode} />
    </div>
  );
}
