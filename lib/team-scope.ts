import type { Project, Role, Task, Team, TeamMember, User } from "@/lib/types";
import { categoryTeamId } from "@/lib/discipline";

/** Use the selected department first, then project staff and finally task assignees. */
export function projectDepartmentIds(project: Project, teams: Team[], memberships: TeamMember[], tasks: Task[] = []) {
  if (project.team_id) return new Set([project.team_id]);
  // No team set: the category decides (Electronics → PCB, Render/Animation → Render, else Mechanical).
  const byCategory = categoryTeamId(project, teams);
  if (byCategory) return new Set([byCategory]);
  const assignedUserIds = new Set([
    project.leader_id,
    ...(project.project_members ?? []).map(member => member.user_id),
    ...(project.members ?? []).map(member => member.user_id),
  ].filter((id): id is string => Boolean(id)));
  const assignedTeamIds = new Set(memberships.filter(member => assignedUserIds.has(member.user_id)).map(member => member.team_id));
  if (assignedTeamIds.size) return assignedTeamIds;
  // A company-wide lead alone cannot determine the department.
  const led = teams.filter(team => team.leader_id && assignedUserIds.has(team.leader_id));
  if (led.length === 1) assignedTeamIds.add(led[0].id);
  if (assignedTeamIds.size) return assignedTeamIds;

  const taskAssigneeIds = new Set(
    tasks
      .filter(task => task.project_id === project.id)
      .map(task => task.assignee_id)
      .filter((id): id is string => Boolean(id)),
  );
  const taskTeamIds = new Set(memberships.filter(member => taskAssigneeIds.has(member.user_id)).map(member => member.team_id));
  if (!taskTeamIds.size) {
    const assigneeTeams = teams.filter(t => t.leader_id && taskAssigneeIds.has(t.leader_id));
    if (assigneeTeams.length === 1) taskTeamIds.add(assigneeTeams[0].id);
  }
  return taskTeamIds;
}

/** Explicitly assigned projects include all their tasks; inferred projects follow each task's assignee. */
export function scopeWorkspaceToTeam(
  team: Team | undefined,
  memberships: TeamMember[],
  tasks: Task[],
  projects: Project[],
  people: User[],
  teams: Team[] = team ? [team] : [],
) {
  if (!team) return { tasks, projects, people, teamPeople: people };
  const memberIds = new Set(memberships.filter(item => item.team_id === team.id).map(item => item.user_id));
  if (team.leader_id) memberIds.add(team.leader_id);
  const teamProjects = projects.filter(project => projectDepartmentIds(project, teams, memberships, tasks).has(team.id));
  const projectIds = new Set(teamProjects.map(project => project.id));
  const explicitlyAssignedProjectIds = new Set(
    teamProjects
      .filter(project => {
        const assignedUserIds = [
          project.leader_id,
          ...(project.project_members ?? []).map(member => member.user_id),
          ...(project.members ?? []).map(member => member.user_id),
        ];
        return project.team_id === team.id || assignedUserIds.some(id => id && memberIds.has(id));
      })
      .map(project => project.id),
  );
  // A task without a project belongs to its assignee's department (membership only: one person
  // can lead several departments, so leading must not copy their tasks into all of them).
  const departmentMemberIds = new Set(memberships.filter(item => item.team_id === team.id).map(item => item.user_id));
  const teamTasks = tasks.filter(task => {
    if (!task.project_id) return Boolean(task.assignee_id && departmentMemberIds.has(task.assignee_id));
    if (!projectIds.has(task.project_id)) return false;
    return explicitlyAssignedProjectIds.has(task.project_id)
      || Boolean(task.assignee_id && memberIds.has(task.assignee_id));
  });
  const relatedIds = new Set(memberIds);
  for (const project of teamProjects) {
    if (project.leader_id) relatedIds.add(project.leader_id);
    for (const member of project.project_members ?? []) relatedIds.add(member.user_id);
  }
  return {
    tasks: teamTasks,
    projects: teamProjects,
    people: people.filter(person => relatedIds.has(person.id)),
    teamPeople: people.filter(person => memberIds.has(person.id)),
  };
}

/** The department a person's portal opens on. Admins / operations leads and people in several (or no) departments start on "all". */
export function ownDepartmentId(role: Role, profileId: string, teams: Team[], memberships: TeamMember[]) {
  if (role === "Admin" || role === "Operations Lead") return "all";
  const mine = teams.filter(team => memberships.some(item => item.team_id === team.id && item.user_id === profileId));
  return mine.length === 1 ? mine[0].id : "all";
}

/** Department access is personal membership or leadership, never a display-name match. */
export function accessibleTeamDirectory(role: Role, profileId: string, teams: Team[], memberships: TeamMember[]) {
  const ownTeamIds = new Set(memberships.filter(item => item.user_id === profileId).map(item => item.team_id));
  const visibleTeams = role === "Admin" || role==="Operations Lead" ? teams : teams.filter(team => team.leader_id === profileId || ownTeamIds.has(team.id));
  const visibleIds = new Set(visibleTeams.map(team => team.id));
  const visibleMemberships = memberships.filter(item => visibleIds.has(item.team_id));
  const personIds = new Set([profileId, ...visibleMemberships.map(item => item.user_id), ...visibleTeams.map(team => team.leader_id).filter((id): id is string => Boolean(id))]);
  return { teams: visibleTeams, memberships: visibleMemberships, personIds };
}
