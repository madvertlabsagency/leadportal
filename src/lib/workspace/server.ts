import "server-only";

import { cache } from "react";
import { isDemoMode } from "@/lib/env";
import { createSupabaseAdminClient, hasAdminCredentials } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoWorkspaceRepo } from "./demo-repo";
import type { WorkspaceRepo } from "./repo";
import { SupabaseWorkspaceRepo } from "./supabase-repo";

/** Settings + Compliance data for this request: Supabase as the signed-in user, or the demo store. */
export const getWorkspaceRepo = cache(async (): Promise<WorkspaceRepo> => {
  if (isDemoMode) return new DemoWorkspaceRepo();
  return new SupabaseWorkspaceRepo(await createSupabaseServerClient(), hasAdminCredentials() ? createSupabaseAdminClient() : null);
});

/** For the public opt-out page, which has no signed-in user: needs the secret key when live. */
export function getPublicWorkspaceRepo(): WorkspaceRepo | null {
  if (isDemoMode) return new DemoWorkspaceRepo();
  if (!hasAdminCredentials()) return null;
  const admin = createSupabaseAdminClient();
  return new SupabaseWorkspaceRepo(admin, admin);
}
