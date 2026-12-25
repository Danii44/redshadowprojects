"use client";
import { currentMilestone, projectMilestones, shortDate, useMilestoneData } from "@/lib/milestones";

/** "M2/3 · CAD & drawings · 30 Dec" on milestone projects; nothing on normal projects. */
export function MilestoneTag({ projectId }: { projectId: string }) {
  const { milestones } = useMilestoneData();
  const list = projectMilestones(milestones, projectId).filter((m) => m.status !== "cancelled");
  if (!list.length) return null;
  const now = currentMilestone(list);
  const done = list.filter((m) => m.status === "delivered" || m.status === "approved").length;
  const label = now
    ? `M${now.seq}/${list.length} · ${now.title}${now.due_date ? " · " + shortDate(now.due_date) : ""}`
    : done === list.length
      ? `All ${list.length} milestones delivered`
      : `M${done}/${list.length} delivered · next not started`;
  return (
    <span
      title={list
        .map((m) => `M${m.seq} ${m.title} – ${m.status.replace("_", " ")}${m.due_date ? " (" + shortDate(m.due_date) + ")" : ""}`)
        .join("\n")}
      className="max-w-[220px] truncate rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-sky-600 dark:text-sky-400"
    >
      {label}
    </span>
  );
}
