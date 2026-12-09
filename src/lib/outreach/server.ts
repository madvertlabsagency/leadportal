import "server-only";

import { cache } from "react";
import { DemoOutreachRepo } from "@/lib/demo/outreach-store";
import { isDemoMode } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { OutreachRepo } from "./repo";
import { SupabaseOutreachRepo } from "./supabase-repo";

/** The data source for this request: Supabase as the signed-in user, or demo mode's in-memory store. */
export const getOutreachRepo = cache(async (): Promise<OutreachRepo> => {
  if (isDemoMode) return new DemoOutreachRepo();
  return new SupabaseOutreachRepo(await createSupabaseServerClient());
});
