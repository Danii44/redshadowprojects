"use client";
import type { Project, Team } from "@/lib/types";
import { isProjectLate, normalizeProjectStatus } from "@/lib/utils";
import { projectTeamId, teamRank, teamShortName, teamTone } from "@/lib/discipline";

/**
 * Dashboard: one small card per department (Mechanical / Electrical-PCB / Render).
 * Shows active, late and due-this-week orders. Click a card to view only that department
 * across the dashboard and Tasks; click it again to go back to all departments.
 */
export function DepartmentCards({
  projects,
  teams,
  selectedTeamId,
  onTeamChange,
  now,
}: {
  projects: Project[];
  teams: Team[];
  selectedTeamId: string;
  onTeamChange?: (teamId: string) => void;
  now: number;
}) {
  const week = now + 7 * 86400000;
  const active = projects.filter((p) => !["delivered", "closed", "cancelled"].includes(normalizeProjectStatus(p.status)));
  const cards = teams
    .map((t) => {
      const mine = active.filter((p) => projectTeamId(p, teams) === t.id);
      return {
        team: t,
        active: mine.length,
        late: mine.filter((p) => isProjectLate(p.deadline, p.project_type)).length,
        week: mine.filter((p) => {
          if (!p.deadline || p.project_type === "hourly_ongoing" || isProjectLate(p.deadline, p.project_type)) return false;
          const d = Date.parse(p.deadline);
          return Number.isFinite(d) && d <= week;
        }).length,
        revisions: mine.filter((p) => normalizeProjectStatus(p.status) === "revisions").length,
      };
    })
    .filter((c) => c.active > 0)
    .sort((a, b) => teamRank(a.team.name) - teamRank(b.team.name));
  if (!cards.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((c) => {
        const selected = selectedTeamId === c.team.id;
        return (
          <button
            key={c.team.id}
            type="button"
            onClick={() => onTeamChange?.(selected ? "all" : c.team.id)}
            aria-pressed={selected}
            title={selected ? "Show all departments" : `Show only ${c.team.name}`}
            className={`rounded-2xl border p-4 text-left transition hover:shadow-sm ${
              selected ? teamTone(c.team.name) : "border-border bg-card"
            }`}
          >
            <div className="flex items-center justify-between">
              <b className="text-sm">{teamShortName(c.team.name)}</b>
              <span className="text-[11px] text-muted-foreground">{selected ? "Showing only this ✓" : "Click to focus"}</span>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              {[
                ["Active", c.active, ""],
                ["Late", c.late, c.late ? "text-red-500" : ""],
                ["Due 7 days", c.week, c.week ? "text-amber-500" : ""],
                ["Revisions", c.revisions, ""],
              ].map(([label, value, tone]) => (
                <div key={label as string}>
                  <div className={`text-xl font-bold ${tone}`}>{value}</div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}
