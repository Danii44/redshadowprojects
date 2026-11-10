import React from "react";
import { Info } from "lucide-react";
import type { Project, Role, Task } from "@/lib/types";
import { isActiveProject, daysLeft } from "@/components/dashboard/data";
import { isTaskActive, matchesTaskFocus } from "@/lib/task-focus";

export function dashboardGreeting(now: number) {
  const hour = new Date(now).getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export function DashboardGreeting({
  now,
  role,
  tasks,
  projects,
}: {
  now: number;
  role: Role;
  tasks: Task[];
  projects: Project[];
}) {
  const activeTasks = tasks.filter(isTaskActive);
  const overdue = tasks.filter(task => matchesTaskFocus(task, "overdue", now)).length;
  const dueToday = tasks.filter(task => matchesTaskFocus(task, "today", now)).length;
  const reviews = tasks.filter(task => matchesTaskFocus(task, "review", now)).length;
  const ongoingProjects = projects.filter(isActiveProject);
  const overdueProjects = ongoingProjects.filter(project => daysLeft(project, now).urgent).length;
  const count = (value: number, noun: string) =>
    `${value} ${noun}${value === 1 ? "" : "s"}`;
  const updates = [
    overdue ? `${count(overdue, "task")} overdue` : null,
    dueToday ? `${count(dueToday, "task")} due today` : null,
    reviews
      ? `${count(reviews, "task")} ${role === "Team Member" ? "awaiting feedback" : "awaiting review"}`
      : null,
    overdueProjects
      ? `${count(overdueProjects, "project")} past deadline`
      : null,
  ].filter(Boolean);

  return (
    <aside className="studio-briefing" aria-label="Operational status">
      <div className="studio-briefing-icon">
        <Info size={17} aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p>
          {activeTasks.length
            ? `You have ${count(activeTasks.length, "active task")} ${role === "Team Member" ? "assigned to you" : "across your workspace"}.`
            : "No active tasks right now."}
          {ongoingProjects.length
            ? ` ${count(ongoingProjects.length, "active project")}.`
            : ""}{" "}
          {updates.length
            ? `${updates.join(" · ")}.`
            : "All task deadlines and reviews are currently on schedule."}
        </p>
      </div>
    </aside>
  );
}
