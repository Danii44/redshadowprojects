// A milestone order is due when its current milestone is due, not when the whole order is.
import type { Milestone } from "@/lib/milestones";
import type { Project } from "@/lib/types";
import { deadlineTone, normalizeProjectStatus } from "@/lib/utils";

/** Same 17:00 local time the portal gives every date-only deadline. */
const endOfWorkDay = (date: string) => new Date(`${date.slice(0, 10)}T17:00:00`).toISOString();

/**
 * Replaces `deadline` on milestone projects with the running milestone's due date.
 * Once a milestone is delivered, the old date is never shown again: with no dated
 * running milestone the project has no deadline. Status is left as it is.
 */
export function applyMilestoneDeadlines(projects: Project[], milestones: Milestone[]): Project[] {
  if (!milestones.length) return projects;
  const byProject = new Map<string, Milestone[]>();
  for (const m of milestones) {
    if (m.status === "cancelled") continue;
    const list = byProject.get(m.project_id);
    if (list) list.push(m);
    else byProject.set(m.project_id, [m]);
  }
  return projects.map((project) => {
    const list = byProject.get(project.id);
    if (
      !list ||
      project.project_type === "hourly_ongoing" ||
      ["delivered", "closed", "cancelled"].includes(normalizeProjectStatus(project.status))
    )
      return project;
    const running = list.filter((m) => m.status === "in_progress").sort((a, b) => a.seq - b.seq)[0];
    const delivered = list.some((m) => m.status === "delivered" || m.status === "approved");
    if (!running?.due_date && !delivered) return project;
    const deadline = running?.due_date ? endOfWorkDay(running.due_date) : null;
    return {
      ...project,
      deadline,
      deadline_from_milestone: true,
      due: deadline ? new Date(deadline).toLocaleDateString() : "No deadline",
      deadlineTone: deadlineTone(deadline, project.project_type),
    };
  });
}

/** An open drawer holds a copy of the project; give it the live milestone deadline. */
export function withMilestoneDeadline(open: Project, live: Project[]): Project {
  const now = live.find((p) => p.id === open.id);
  if (!now?.deadline_from_milestone) return open;
  const { deadline, deadline_from_milestone, due, deadlineTone } = now;
  return { ...open, deadline, deadline_from_milestone, due, deadlineTone };
}
