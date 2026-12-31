// Per-department numbers for the dashboard. Display only: what a person can actually read is decided
// by the database (RLS), so these figures cover only the rows already loaded for them.
import type { Project, Task, Team, TeamMember, User } from "@/lib/types";
import { teamRank } from "@/lib/discipline";
import { scopeWorkspaceToTeam } from "@/lib/team-scope";
import { dueState, isTaskActive, taskStatus } from "@/lib/task-focus";
import { isProjectLate, normalizeProjectStatus } from "@/lib/utils";

export type TaskFlag = "overdue" | "blocked" | "changes" | "review" | "today" | "open";

/** The one label a task needs most. */
export function taskFlag(task: Task, now: number): TaskFlag {
  const status = taskStatus(task);
  const due = dueState(task.due_at, now);
  if (status === "in_review") return "review";
  if (status === "in_revision") return "changes";
  if (task.blocked_reason) return "blocked";
  if (due === "overdue" || due === "today") return due;
  return "open";
}

const flagRank: Record<TaskFlag, number> = { overdue: 0, blocked: 1, changes: 2, today: 3, review: 4, open: 5 };

/** Active tasks, most urgent first, then by due date (undated last). */
export function workQueue(tasks: Task[], now: number) {
  const due = (t: Task) => (t.due_at ? Date.parse(t.due_at) : Number.MAX_SAFE_INTEGER);
  return tasks.filter(isTaskActive).sort((a, b) => flagRank[taskFlag(a, now)] - flagRank[taskFlag(b, now)] || due(a) - due(b));
}

export function countFlags(tasks: Task[], now: number) {
  const counts: Record<TaskFlag, number> = { overdue: 0, blocked: 0, changes: 0, today: 0, review: 0, open: 0 };
  for (const task of tasks) if (isTaskActive(task)) counts[taskFlag(task, now)] += 1;
  return counts;
}

/** One summary for every configured team, including empty and newly added ones. */
export function summarizeDepartments(teams: Team[], memberships: TeamMember[], projects: Project[], tasks: Task[], people: User[], now: number) {
  return [...teams]
    .sort((a, b) => teamRank(a.name) - teamRank(b.name) || a.name.localeCompare(b.name))
    .map((team) => {
      const scope = scopeWorkspaceToTeam(team, memberships, tasks, projects, people, teams);
      const live = scope.projects.filter((p) => !["delivered", "closed", "cancelled"].includes(normalizeProjectStatus(p.status)));
      const flags = countFlags(scope.tasks, now);
      return {
        team,
        members: memberships.filter((m) => m.team_id === team.id).length,
        tasks: scope.tasks.filter(isTaskActive).length,
        overdue: flags.overdue,
        blocked: flags.blocked,
        review: flags.review,
        projects: live.length,
        lateProjects: live.filter((p) => isProjectLate(p.deadline, p.project_type)).length,
        revisions: live.filter((p) => normalizeProjectStatus(p.status) === "revisions").length,
      };
    });
}

/** Optional starting titles for a new task. Hints only: any department works without them. */
export function taskSuggestions(teamName: string): string[] {
  if (/market/i.test(teamName)) return ["Lead research: ", "Outreach draft (do not send): ", "Follow-up: ", "Content: "];
  if (/house\s*keep/i.test(teamName)) return ["Daily office cleaning checklist", "Kitchen and supplies check", "End-of-day check: "];
  if (/^hr\b|human resource/i.test(teamName)) return ["Onboarding step: ", "Office policy task: "];
  return ["Task: "];
}
