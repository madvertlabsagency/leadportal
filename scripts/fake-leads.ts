/**
 * Streams fictional sample leads into Supabase so you can watch the Live Feed update in
 * real time (Phase 1 test for Supabase Realtime). Uses the service-role key — run locally only.
 *
 *   npm run fake:leads                       # 8 leads, one every 4 seconds
 *   npm run fake:leads -- --count 20 --interval 2
 *   npm run fake:leads -- --clear            # delete every sample lead + sample company
 */
import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";
import { createRng, generateSampleLead, type IcpSlug } from "../src/lib/demo/generator";

const { values } = parseArgs({
  options: {
    count: { type: "string", default: "8" },
    interval: { type: "string", default: "4" },
    clear: { type: "boolean", default: false },
  },
});

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("✖ Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) in .env.local first.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

async function clear() {
  const leads = await supabase.from("leads").delete({ count: "exact" }).eq("is_sample", true);
  if (leads.error) throw leads.error;
  const companies = await supabase.from("companies").delete({ count: "exact" }).like("domain", "%.example");
  if (companies.error) throw companies.error;
  console.log(`✔ Removed ${leads.count ?? 0} sample leads and ${companies.count ?? 0} sample companies.`);
}

async function stream(count: number, intervalSeconds: number) {
  const { data: icps, error } = await supabase.from("icps").select("id, slug, countries");
  if (error) throw error;
  const icpIdBySlug = new Map((icps ?? []).map((i) => [i.slug as IcpSlug, i.id as string]));
  if (icpIdBySlug.size === 0) throw new Error("No ICPs found — run supabase/setup.sql first.");

  const rng = createRng(Date.now() % 1_000_000);
  for (let i = 0; i < count; i++) {
    const sample = generateSampleLead(rng, { now: new Date(), maxAgeHours: 6 });

    const company = await supabase
      .from("companies")
      .upsert(sample.company, { onConflict: "domain" })
      .select("id")
      .single();
    if (company.error) throw company.error;

    const contact = await supabase
      .from("contacts")
      .insert({ ...sample.contact, company_id: company.data.id })
      .select("id")
      .single();
    if (contact.error) throw contact.error;

    const lead = await supabase
      .from("leads")
      .insert({
        ...sample.lead,
        icp_id: icpIdBySlug.get(sample.icpSlug) ?? null,
        company_id: company.data.id,
        primary_contact_id: contact.data.id,
      })
      .select("id, lead_score, score_tier")
      .single();
    if (lead.error) throw lead.error;

    console.log(
      `${String(i + 1).padStart(2)}/${count}  ${sample.lead.score_tier.toUpperCase().padEnd(4)} ${String(sample.lead.lead_score).padStart(3)}  ${sample.lead.company_name} (${sample.icpSlug})`,
    );
    if (i < count - 1) await new Promise((r) => setTimeout(r, intervalSeconds * 1000));
  }
  console.log("✔ Done. Run with --clear to remove sample data.");
}

(values.clear ? clear() : stream(Math.max(1, Number(values.count) || 8), Math.max(0, Number(values.interval) || 0))).catch(
  (err: unknown) => {
    console.error("✖", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
