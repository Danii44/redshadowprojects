import { ArrowUpRight, AlertCircle, CalendarDays } from "lucide-react";
import type { Project, Task, User } from "@/lib/types";
import { AvatarGroup } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { Panel, EmptyState } from "./panel";
import { dueState, isTaskActive, taskStatus, STUDIO_TIME_ZONE } from "@/lib/task-focus";
import { taskFlag, workQueue } from "@/lib/department-summary";
import { attentionProjects, daysLeft, upcomingProjects } from "./data";

export function AttentionList({
  projects,
  people,
  now,
  onSelect,
  tasks = [],
  onOpenTask,
}: {
  projects: Project[];
  people: User[];
  now: number;
  onSelect: (id: string) => void;
  tasks?: Task[];
  onOpenTask?: (task: Task) => void;
}) {
  const urgent = attentionProjects(projects, now);
  // The same labels the department cards count, so the two always agree.
  const late = workQueue(tasks, now).filter((task) => ["overdue", "blocked", "changes"].includes(taskFlag(task, now)));
  return (
    <Panel
      title="Needs attention"
      subtitle="Projects due within 2 days · tasks overdue, blocked or sent back"
      action={<span className="studio-count">{urgent.length + late.length}</span>}
    >
      <div className="studio-panel-scroll">
        {late.map((task) => (
          <button key={task.id} type="button" onClick={() => onOpenTask?.(task)} className="studio-list-row studio-deadline-row w-full text-left">
            <span className="studio-urgency-dot studio-urgency-dot--late" />
            <div className="min-w-0 flex-1">
              <p className="studio-row-title">{task.title}</p>
              <p className="studio-meta">Task · {{ overdue: "Overdue", blocked: "Blocked", changes: "Changes requested" }[taskFlag(task, now) as "overdue" | "blocked" | "changes"]}</p>
            </div>
          </button>
        ))}
        {!urgent.length && !late.length && (
          <EmptyState>
            <AlertCircle size={24} />
            <strong>No urgent deadlines</strong>
            <span>Your upcoming work is on track.</span>
          </EmptyState>
        )}
        {urgent.map((project) => {
          const due = daysLeft(project, now);
          return (
            <button
              key={project.id}
              onClick={() => onSelect(project.id)}
              className="studio-list-row studio-deadline-row w-full text-left"
            >
              <span
                className={`studio-urgency-dot ${due.urgent ? "studio-urgency-dot--late" : ""}`}
              />
              <div className="min-w-0 flex-1">
                <p className="studio-row-title">{project.name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={project.status} />
                  <span
                    className={`studio-deadline-label ${due.urgent ? "is-overdue" : ""}`}
                  >
                    {due.label}
                  </span>
                </div>
              </div>
              <AvatarGroup project={project} people={people} limit={2} />
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

export function DeadlineList({ projects, tasks = [], now, onSelect, onCalendar, onOpenTask }: {
  projects: Project[]; tasks?: Task[]; people: User[]; now: number;
  onSelect: (id: string) => void; onCalendar: () => void; onOpenTask?: (task: Task) => void;
}) {
  const upcoming = [
    ...upcomingProjects(projects, now).map(project => ({ id: `project-${project.id}`, title: project.name, owner: project.leader || "No project leader", kind: "Project delivery", date: project.deadline!, open: () => onSelect(project.id) })),
    ...tasks.filter(task => isTaskActive(task) && taskStatus(task) !== "in_review" && ["today", "upcoming"].includes(dueState(task.due_at, now) ?? "") && Date.parse(task.due_at!) <= now + 7 * 86400000)
      .map(task => ({ id: `task-${task.id}`, title: task.title, owner: task.owner || "Unassigned", kind: "Task deadline", date: task.due_at!, open: () => onOpenTask ? onOpenTask(task) : onCalendar() })),
  ].sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime() || a.title.localeCompare(b.title));
  return <Panel title="Upcoming deadlines" subtitle="Tasks and project deliveries in the next 7 days"
    action={<button className="studio-link" onClick={onCalendar}>Calendar <ArrowUpRight size={14}/></button>}>
    {!upcoming.length && <EmptyState><CalendarDays size={24}/><strong>A clear week ahead</strong><span>No upcoming task or project deadlines in the next 7 days.</span></EmptyState>}
    {upcoming.slice(0,6).map(item => {
      const date = new Date(item.date);
      return <button key={item.id} type="button" className="studio-list-row studio-deadline-row w-full text-left" onClick={item.open}>
        <span className="studio-date-block"><strong>{date.toLocaleDateString("en-GB", {day:"numeric", timeZone: STUDIO_TIME_ZONE})}</strong><span>{date.toLocaleDateString("en-GB", {month:"short", timeZone: STUDIO_TIME_ZONE})}</span></span>
        <div className="min-w-0 flex-1"><p className="studio-row-title">{item.title}</p><p className="studio-meta">{item.kind} / {item.owner}</p></div>
      </button>;
    })}
    {upcoming.length > 6 && <p className="studio-meta px-5 py-3">Showing the next 6 deadlines. Open Calendar for all scheduled work.</p>}
  </Panel>;
}
