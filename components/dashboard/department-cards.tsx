"use client";
import type { Project, Task, Team, TeamMember, User } from "@/lib/types";
import { teamShortName, teamTone } from "@/lib/discipline";
import { summarizeDepartments } from "@/lib/department-summary";

/**
 * Dashboard: one card per configured department team. Task figures are always shown; project figures
 * only where the department has active projects. Click a card to view only that department.
 */
export function DepartmentCards({
  projects,
  tasks,
  teams,
  memberships,
  people,
  selectedTeamId,
  onTeamChange,
  now,
}: {
  projects: Project[];
  tasks: Task[];
  teams: Team[];
  memberships: TeamMember[];
  people: User[];
  selectedTeamId: string;
  onTeamChange?: (teamId: string) => void;
  now: number;
}) {
  const cards = summarizeDepartments(teams, memberships, projects, tasks, people, now);
  if (!cards.length) return null;
  return (
    <ul className={`grid grid-cols-1 gap-2 ${cards.length > 1 ? "sm:grid-cols-2 xl:grid-cols-3" : "max-w-md"}`} aria-label="Departments">
      {cards.map((c) => {
        const selected = selectedTeamId === c.team.id;
        return (
          <li key={c.team.id}>
            <button
              type="button"
              onClick={() => onTeamChange?.(selected ? "all" : c.team.id)}
              aria-pressed={selected}
              title={selected ? "Show all departments" : `Show only ${c.team.name}`}
              className={`h-full w-full rounded-2xl border p-3 text-left transition hover:shadow-sm ${
                selected ? teamTone(c.team.name) : "border-border bg-card"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <b className="text-sm">{teamShortName(c.team.name)}</b>
                <span className="text-[11px] text-muted-foreground">{c.members} {c.members === 1 ? "person" : "people"}{selected ? " · showing ✓" : ""}</span>
              </span>
              <span className="mt-2 grid grid-cols-4 gap-2 text-center">
                {([
                  ["Tasks", c.tasks, ""],
                  ["Overdue", c.overdue, c.overdue ? "text-red-500" : ""],
                  ["Blocked", c.blocked, c.blocked ? "text-amber-500" : ""],
                  ["Review", c.review, ""],
                ] as const).map(([label, value, tone]) => (
                  <span key={label} className="block">
                    <span className={`block text-lg font-bold ${tone}`}>{value}</span>
                    <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
                  </span>
                ))}
              </span>
              {c.projects > 0 && (
                <span className="mt-2 block border-t border-border pt-2 text-[11px] text-muted-foreground">
                  {c.projects} active {c.projects === 1 ? "project" : "projects"}
                  {c.lateProjects ? ` · ${c.lateProjects} late` : ""}
                  {c.revisions ? ` · ${c.revisions} in revision` : ""}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Small row of department buttons, so the chosen department's queue can sit at the top. */
export function DepartmentSwitcher({ teams, selectedTeamId, onTeamChange }: { teams: Team[]; selectedTeamId: string; onTeamChange?: (teamId: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Department">
      {[{ id: "all", name: "All departments" }, ...teams].map((team) => (
        <button
          key={team.id}
          type="button"
          aria-pressed={selectedTeamId === team.id}
          onClick={() => onTeamChange?.(team.id)}
          className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${selectedTeamId === team.id ? "border-primary bg-primary text-on-strong" : "border-border bg-card hover:bg-hover"}`}
        >
          {team.id === "all" ? team.name : teamShortName(team.name)}
        </button>
      ))}
    </div>
  );
}
