import { z } from "zod";

/**
 * Automatic lead assignment (settings.assignment). "manual": new leads stay unassigned until
 * someone claims or assigns them. "round_robin": each new lead goes to the active rep with the
 * fewest open leads, optionally limited to the reps listed for its ICP.
 */
export const assignmentSettingsSchema = z.object({
  mode: z.enum(["manual", "round_robin"]).catch("manual"),
  lock_minutes: z.number().int().min(0).max(1440).catch(120),
  /** ICP id → member ids who take that ICP's leads. Missing/empty = everyone in the pool. */
  by_icp: z.record(z.string(), z.array(z.string())).catch({}),
});
export type AssignmentSettings = z.infer<typeof assignmentSettingsSchema>;

export function parseAssignmentSettings(value: unknown): AssignmentSettings {
  const parsed = assignmentSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : { mode: "manual", lock_minutes: 120, by_icp: {} };
}

export type AssignmentState = {
  mode: AssignmentSettings["mode"];
  /** Active reps who take new leads, in a stable order. */
  pool: string[];
  byIcp: Record<string, string[]>;
  /** Open leads per rep; updated as leads are handed out during a run. */
  load: Map<string, number>;
};

export function buildAssignmentState(
  settings: AssignmentSettings,
  members: { id: string; role: string; is_active: boolean }[],
  openOwners: (string | null)[],
): AssignmentState {
  const active = members.filter((m) => m.is_active);
  const sdrs = active.filter((m) => m.role === "sdr").map((m) => m.id);
  const pool = (sdrs.length ? sdrs : active.map((m) => m.id)).sort();
  const load = new Map<string, number>(pool.map((id) => [id, 0]));
  for (const owner of openOwners) if (owner && load.has(owner)) load.set(owner, (load.get(owner) ?? 0) + 1);
  const activeIds = new Set(active.map((m) => m.id));
  const byIcp: Record<string, string[]> = {};
  for (const [icp, ids] of Object.entries(settings.by_icp)) {
    const valid = ids.filter((id) => activeIds.has(id));
    if (valid.length) byIcp[icp] = valid;
  }
  for (const ids of Object.values(byIcp)) for (const id of ids) if (!load.has(id)) load.set(id, 0);
  return { mode: settings.mode, pool, byIcp, load };
}

/** The rep a new lead goes to (null in manual mode or with nobody to assign). Updates the load. */
export function pickOwner(state: AssignmentState | null, icpId: string | null): string | null {
  if (!state || state.mode !== "round_robin") return null;
  const candidates = (icpId && state.byIcp[icpId]) || state.pool;
  if (candidates.length === 0) return null;
  let best: string | null = null;
  for (const id of candidates) {
    if (best === null || (state.load.get(id) ?? 0) < (state.load.get(best) ?? 0)) best = id;
  }
  if (best) state.load.set(best, (state.load.get(best) ?? 0) + 1);
  return best;
}
