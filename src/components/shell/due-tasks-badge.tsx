import { unstable_rethrow } from "next/navigation";
import { loadDueTaskCount } from "@/lib/outreach/load";

/** Tasks due today or overdue for the signed-in rep. Renders nothing if there are none or the count fails. */
export async function DueTasksBadge() {
  let count = 0;
  try {
    count = await loadDueTaskCount();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
  if (count <= 0) return null;
  return (
    <span
      className="min-w-5 rounded-full bg-hot px-1.5 text-center text-[11px] leading-5 font-semibold text-white tabular-nums"
      aria-label={`${count} task${count === 1 ? "" : "s"} due`}
      data-testid="due-tasks-badge"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
