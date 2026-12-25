import type { Project, Team } from "@/lib/types";

// Mechanical / PCB / Render split (Danish, 26 Dec 2026).
// A project belongs to its Department team (projects.team_id). Projects without a team
// fall back to their category / name: Electronics or PCB work → PCB team,
// Render / Animation → Render team, everything else → Mechanical team.

const findTeam = (teams: Team[], re: RegExp) => teams.find((t) => re.test(t.name))?.id ?? null;

export function categoryTeamId(p: Pick<Project, "type" | "name">, teams: Team[]): string | null {
  const text = `${p.type ?? ""} ${p.name ?? ""}`;
  if (/electr|pcb|firmware|circuit|schematic/i.test(text)) return findTeam(teams, /pcb|electr/i);
  if (/render|animat/i.test(p.type ?? "")) return findTeam(teams, /render|anim/i);
  return findTeam(teams, /mechanic/i);
}

export function projectTeamId(p: Pick<Project, "team_id" | "type" | "name">, teams: Team[]): string | null {
  if (p.team_id && teams.some((t) => t.id === p.team_id)) return p.team_id;
  return categoryTeamId(p, teams);
}

/** Display order: Mechanical, Electrical / PCB, Render, others. */
export function teamRank(name: string) {
  return /mechanic/i.test(name) ? 0 : /pcb|electr/i.test(name) ? 1 : /render|anim/i.test(name) ? 2 : 3;
}

/** Short button label for a department team. */
export function teamShortName(name: string) {
  if (/pcb|electr/i.test(name)) return "Electrical / PCB";
  if (/mechanic/i.test(name)) return "Mechanical";
  if (/render|anim/i.test(name)) return "Render & Animation";
  return name.replace(/\s*team$/i, "");
}

/** Button colour per team (Mechanical = sky, PCB = amber, Render = violet). */
export function teamTone(name: string) {
  if (/pcb|electr/i.test(name)) return "border-amber-500 bg-amber-500/15 text-amber-500";
  if (/render|anim/i.test(name)) return "border-violet-500 bg-violet-500/15 text-violet-500";
  return "border-sky-500 bg-sky-500/15 text-sky-500";
}
