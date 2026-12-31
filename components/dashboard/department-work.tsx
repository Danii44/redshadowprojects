"use client";
// Task-based work surfaces: a department queue (where there is no project layout to show)
// and a short "my day" strip for members and project leaders.
import type { Task, User } from "@/lib/types";
import { countFlags, taskFlag, taskSuggestions, workQueue, type TaskFlag } from "@/lib/department-summary";
import { recordedProgress, STUDIO_TIME_ZONE } from "@/lib/task-focus";

const flagLabel: Record<TaskFlag, string> = { overdue: "Overdue", blocked: "Blocked", changes: "Changes requested", today: "Due today", review: "In review", open: "Open" };
const flagTone: Record<TaskFlag, string> = { overdue: "text-red-500", blocked: "text-amber-500", changes: "text-amber-500", today: "text-amber-500", review: "text-sky-500", open: "text-muted-foreground" };

export function DepartmentWorkPanel({
  teamName,
  tasks,
  members,
  now,
  onOpenTask,
  onViewAll,
  onAddTask,
  note,
}: {
  teamName: string;
  tasks: Task[];
  members: User[];
  now: number;
  onOpenTask?: (task: Task) => void;
  onViewAll: () => void;
  /** Only given to people the database lets assign tasks to others. */
  onAddTask?: (title: string) => void;
  note?: string;
}) {
  const queue = workQueue(tasks, now);
  const flags = countFlags(tasks, now);
  const shown = queue.slice(0, 12);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5" aria-labelledby="department-work-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="department-work-title" className="text-base font-bold text-foreground">{teamName} · work queue</h2>
        <button type="button" className="studio-button" onClick={onViewAll}>All tasks</button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {queue.length} active · <span className={flags.overdue ? flagTone.overdue : ""}>{flags.overdue} overdue</span> · {flags.today} due today · {flags.blocked} blocked · {flags.changes} to revise · {flags.review} in review
      </p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      {members.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={`People in ${teamName}`}>
          {members.map((m) => (
            <li key={m.id} className="rounded-full border border-border px-3 py-1 text-xs">
              <b>{m.name}</b> · {tasks.filter((t) => t.assignee_id === m.id && workQueue([t], now).length).length} active
            </li>
          ))}
        </ul>
      )}
      {shown.length ? (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
          {shown.map((task) => {
            const flag = taskFlag(task, now);
            return (
              <li key={task.id}>
                <button type="button" onClick={() => onOpenTask?.(task)} className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-hover">
                  <span className="min-w-0 break-words font-semibold text-foreground">{task.title}</span>
                  <span className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">{members.find((m) => m.id === task.assignee_id)?.name ?? "Unassigned"}</span>
                    <span className={`font-bold ${flagTone[flag]}`}>{flagLabel[flag]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          No active tasks for {teamName} yet.{onAddTask ? " Add the first one below." : ""}
        </p>
      )}
      {queue.length > shown.length && <p className="mt-2 text-xs text-muted-foreground">Showing {shown.length} of {queue.length}.</p>}
      {onAddTask && (
        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Add a task">
          <span className="text-xs text-muted-foreground">Add task:</span>
          {taskSuggestions(teamName).map((title) => (
            <button key={title} type="button" onClick={() => onAddTask(title)} className="min-h-9 rounded-full border border-dashed border-border px-3 text-xs font-semibold hover:bg-hover">
              {title.replace(/:\s*$/, "")}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function MyDayStrip({ tasks, now, onOpenTask, onLogProgress }: { tasks: Task[]; now: number; onOpenTask?: (task: Task) => void; onLogProgress: () => void }) {
  const flags = countFlags(tasks, now);
  const next = workQueue(tasks, now).find((t) => taskFlag(t, now) !== "review");
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3" aria-label="My day">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Next task</p>
        {next ? (
          <button type="button" onClick={() => onOpenTask?.(next)} className="break-words text-left text-sm font-bold text-foreground hover:underline">
            {next.title} <span className={flagTone[taskFlag(next, now)]}>· {flagLabel[taskFlag(next, now)]}</span>
          </button>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing waiting on you.</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className={flags.overdue ? flagTone.overdue : "text-muted-foreground"}><b>{flags.overdue}</b> overdue</span>
        <span className={flags.blocked ? flagTone.blocked : "text-muted-foreground"}><b>{flags.blocked}</b> blocked</span>
        <span className={flags.changes ? flagTone.changes : "text-muted-foreground"}><b>{flags.changes}</b> to revise</span>
        <span className="text-muted-foreground"><b>{flags.review}</b> in review</span>
        <button type="button" className="studio-button studio-button--primary" onClick={onLogProgress}>Log progress</button>
      </div>
    </section>
  );
}

const dueText = (task: Task) =>
  task.due_at ? new Date(task.due_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: STUDIO_TIME_ZONE }) : "No date";

const memberGroups: { flag: TaskFlag; title: string }[] = [
  { flag: "overdue", title: "Overdue" },
  { flag: "today", title: "Due today" },
  { flag: "changes", title: "Changes requested" },
  { flag: "blocked", title: "Blocked" },
  { flag: "open", title: "Next up" },
  { flag: "review", title: "Waiting for review" },
];

/** A member's whole day as one checklist: each task appears once, under the thing it needs. */
export function MemberWork({ tasks, now, onOpenTask }: { tasks: Task[]; now: number; onOpenTask?: (task: Task) => void }) {
  const queue = workQueue(tasks, now);
  // Blocked and submitted work is waiting on someone else, so it is never offered as the next task.
  const next = queue.find((task) => !["blocked", "review"].includes(taskFlag(task, now)));
  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-border bg-card p-4" aria-label="Next task">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Next task</p>
        {next ? (
          <button type="button" onClick={() => onOpenTask?.(next)} className="mt-1 min-h-9 break-words text-left text-base font-bold text-foreground hover:underline">
            {next.title} <span className={flagTone[taskFlag(next, now)]}>· {flagLabel[taskFlag(next, now)]}</span>
          </button>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">{queue.length ? "Nothing you can act on right now." : "Nothing assigned right now."}</p>
        )}
      </section>
      {memberGroups.map(({ flag, title }) => {
        const rows = queue.filter((task) => taskFlag(task, now) === flag);
        if (!rows.length && flag !== "today") return null;
        return (
          <section key={flag} className="rounded-2xl border border-border bg-card" aria-label={title}>
            <h2 className={`px-4 pt-3 text-sm font-bold ${flag === "open" ? "text-foreground" : flagTone[flag]}`}>{title} ({rows.length})</h2>
            {rows.length ? (
              <ul className="mt-2 divide-y divide-border">
                {rows.map((task) => (
                  <li key={task.id}>
                    <button type="button" onClick={() => onOpenTask?.(task)} className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-hover">
                      <span className="min-w-0 break-words font-semibold text-foreground">{task.title}</span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground">
                        {dueText(task)}{recordedProgress(task) === null ? "" : ` · ${recordedProgress(task)}%`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 pb-3 pt-1 text-sm text-muted-foreground">Nothing due today.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
