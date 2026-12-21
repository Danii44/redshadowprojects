import type { Project, Role, Task } from "./types";

export function canReviewProject(
  role: Role,
  user: string,
  project?: Pick<Project, "leader_id">,
) {
  return (
    !!user &&
    (role === "Admin" || role==="Operations Lead" ||
      (role === "Project Leader" && project?.leader_id === user))
  );
}

export function canReviewTask(
  role: Role,
  user: string,
  task: Pick<Task, "project_id" | "assignee_id">,
  projects: Pick<Project, "id" | "leader_id">[],
) {
  return (
    role === "Admin" ||
    (task.assignee_id !== user &&
      !!task.project_id &&
      canReviewProject(
        role,
        user,
        projects.find((project) => project.id === task.project_id),
      ))
  );
}
