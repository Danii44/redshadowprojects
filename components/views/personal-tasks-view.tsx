"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  GripVertical,
  Plus,
  Search,
} from "lucide-react";
import { isActiveProject } from "@/components/dashboard/data";
import { matchesTaskFocus, TASK_FOCUS_LABELS, type TaskFocus } from "@/lib/task-focus";
import { canEdit, syncProjectStatusOnTaskAssignment, updateTaskWithFallback } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import type { MyTaskBucket, Project, Role, Task, User } from "@/lib/types";

interface PersonalTasksViewProps {
  tasks: Task[];
  projects: Project[];
  people: User[];
  profileId: string;
  role: Role;
  notify: (message: string) => void;
  onRefresh?: () => void;
  onOpenTask?: (task: Task) => void;
  updateTask: (id: string | number, state: string) => void;
  onSubmitProjectTask: (task: Task) => void;
  initialFocus: TaskFocus;
}

const buckets: { id: MyTaskBucket; title: string; caption: string }[] = [
  { id: "today", title: "Today", caption: "The next things to move forward" },
  { id: "upcoming", title: "Upcoming", caption: "Coming up after today" },
  { id: "later", title: "Later", caption: "No date yet" },
];

const finishedStates = ["Completed", "Closed", "Cancelled"];
const statusTabs = [
  ["all", "All"],
  ["active", "Active"],
  ["open", "Open"],
  ["in_progress", "In Progress"],
  ["in_review", "Review / Revision"],
  ["completed", "Finished"],
] as const;
type StatusTab = (typeof statusTabs)[number][0];

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateToIso(date: string, hour = 17) {
  if (!date) return null;
  const parsed = new Date(`${date}T${String(hour).padStart(2, "0")}:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function nextLocalDate(date: string) {
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + 1);
  return localDate(next);
}

function bucketFor(task: Task): MyTaskBucket {
  if (task.due_at) return localDate(new Date(task.due_at)) <= localDate() ? "today" : "upcoming";
  return task.my_tasks_bucket ?? "later";
}

function isFinished(task: Task) {
  return finishedStates.includes(task.state);
}

export function PersonalTasksView({
  tasks,
  projects,
  people,
  profileId,
  role,
  notify,
  onRefresh,
  onOpenTask,
  updateTask,
  onSubmitProjectTask,
  initialFocus,
}: PersonalTasksViewProps) {
  const [statusTab, setStatusTab] = useState<StatusTab>(initialFocus === "review" ? "in_review" : "active");
  const [focus, setFocus] = useState<TaskFocus>(initialFocus);
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    title: "",
    projectId: "",
    assigneeId: profileId,
    deadline: "",
    reminder: "none",
    priority: "normal",
    description: "",
  });
  const titleRef = useRef<HTMLInputElement>(null);
  const notifiedReminders = useRef(new Set<string>());
  const canAssignOthers = canEdit(role);
  const currentDate = localDate();
  const activeProjects = projects.filter(isActiveProject);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const todayLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  const filteredTasks = useMemo(() => {
    const text = query.trim().toLowerCase();
    return tasks.filter(task => {
      if (!matchesTaskFocus(task, focus, now)) return false;
      if (text && ![task.title, task.description, task.project, task.owner]
        .some(value => (value ?? "").toLowerCase().includes(text))) return false;
      switch (statusTab) {
        case "all": return true;
        case "active": return !isFinished(task);
        case "open": return task.state === "Open";
        case "in_progress": return task.state === "In Progress";
        case "in_review": return ["In Review", "In Revision"].includes(task.state);
        case "completed": return isFinished(task);
      }
    });
  }, [focus, now, query, statusTab, tasks]);

  const overdueTasks = filteredTasks.filter(task =>
    !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) < currentDate,
  );
  const tasksByBucket = (bucket: MyTaskBucket) => filteredTasks
    .filter(task => !isFinished(task) && !overdueTasks.some(item => item.id === task.id) && bucketFor(task) === bucket)
    .sort((a, b) => (a.my_tasks_position ?? 0) - (b.my_tasks_position ?? 0)
      || (a.due_at ?? "").localeCompare(b.due_at ?? "")
      || a.title.localeCompare(b.title));
  const completedTasks = filteredTasks.filter(isFinished);
  const activeCount = tasks.filter(task => !isFinished(task)).length;
  const dueTodayCount = tasks.filter(task => !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) === currentDate).length;
  const overdueCount = tasks.filter(task => !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) < currentDate).length;
  const completedTodayCount = tasks.filter(task => isFinished(task) && task.updated_at && localDate(new Date(task.updated_at)) === currentDate).length;

  useEffect(() => {
    if (!quickAddOpen) return;
    titleRef.current?.focus();
  }, [quickAddOpen]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName)
      )) return;
      event.preventDefault();
      setQuickAddOpen(true);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const checkReminders = () => {
      const now = Date.now();
      for (const task of tasks) {
        if (!task.reminder_at || isFinished(task) || notifiedReminders.current.has(task.id)) continue;
        if (new Date(task.reminder_at).getTime() <= now) {
          new Notification("Red Shadow Designs", { body: task.title });
          notifiedReminders.current.add(task.id);
        }
      }
    };
    checkReminders();
    const timer = window.setInterval(checkReminders, 30000);
    return () => window.clearInterval(timer);
  }, [tasks]);

  const reminderAt = (date: string, reminder: string) => {
    if (!date || reminder === "none") return null;
    const due = new Date(`${date}T17:00:00`);
    if (reminder === "morning") due.setHours(9, 0, 0, 0);
    else due.setHours(due.getHours() - 1);
    return due.toISOString();
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title) return;
    if (!supabase) return notify("Database connection is unavailable.");
    setSaving(true);
    const plannedReminder = reminderAt(draft.deadline, draft.reminder);
    let reminderNotice = "";
    if (plannedReminder) {
      if (!("Notification" in window)) {
        reminderNotice = " Browser reminders are not supported here.";
      } else {
        if (Notification.permission === "default") await Notification.requestPermission();
        if (Notification.permission !== "granted") reminderNotice = " Allow browser notifications to receive reminders.";
      }
    }

    const assigneeId = canAssignOthers ? draft.assigneeId || profileId : profileId;
    const initialStatus = assigneeId ? "in_progress" : "open";
    const { error } = await supabase.from("tasks").insert({
      title,
      project_id: draft.projectId || null,
      assignee_id: assigneeId,
      created_by: profileId,
      due_at: dateToIso(draft.deadline),
      reminder_at: plannedReminder,
      my_tasks_bucket: draft.deadline && draft.deadline > currentDate ? "upcoming" : "today",
      my_tasks_position: tasks.filter(task => bucketFor(task) === (draft.deadline && draft.deadline > currentDate ? "upcoming" : "today")).length,
      description: draft.description.trim() || null,
      priority: draft.priority,
      status: initialStatus,
    });

    if (error) {
      setSaving(false);
      return notify(`Could not create task: ${error.message}`);
    }

    if (draft.projectId && assigneeId) {
      await syncProjectStatusOnTaskAssignment(supabase, draft.projectId, assigneeId);
      const { error: membershipError } = await supabase.from("project_members")
        .upsert(
          { project_id: draft.projectId, user_id: assigneeId },
          { onConflict: "project_id,user_id" },
        );
      if (membershipError) {
        setSaving(false);
        setQuickAddOpen(false);
        notify(`Task created, but project membership could not be updated: ${membershipError.message}`);
        onRefresh?.();
        return;
      }
    }

    notify(`Task added${draft.deadline && draft.deadline > currentDate ? " to Upcoming" : " to Today"}.${reminderNotice}`);
    setDraft({
      title: "",
      projectId: "",
      assigneeId: profileId,
      deadline: "",
      reminder: "none",
      priority: "normal",
      description: "",
    });
    setDetailsOpen(false);
    setQuickAddOpen(false);
    setSaving(false);
    onRefresh?.();
  };

  const moveTask = async (task: Task, bucket: MyTaskBucket) => {
    if (!supabase) return notify("Database connection is unavailable.");
    const currentBucketTasks = tasksByBucket(bucket).filter(item => item.id !== task.id);
    const nextPosition = currentBucketTasks.length;
    const dueAt = bucket === "today"
      ? dateToIso(currentDate)
      : bucket === "upcoming"
        ? dateToIso(nextLocalDate(currentDate))
        : null;
    let nextReminder = null;
    if (task.reminder_at && dueAt) {
      const previousReminderHour = new Date(task.reminder_at).getHours();
      const movedReminder = new Date(dueAt);
      movedReminder.setHours(previousReminderHour === 9 ? 9 : 16, 0, 0, 0);
      nextReminder = movedReminder.toISOString();
    }
    const { error } = await supabase.from("tasks").update({
      my_tasks_bucket: bucket,
      my_tasks_position: nextPosition,
      due_at: dueAt,
      reminder_at: nextReminder,
      updated_at: new Date().toISOString(),
    }).eq("id", task.id);
    if (error) return notify(`Could not move task: ${error.message}`);
    onRefresh?.();
  };

  const reorderTask = async (task: Task, bucket: MyTaskBucket, beforeTaskId?: string) => {
    if (!supabase) return notify("Database connection is unavailable.");
    const client = supabase;
    const ordered = tasksByBucket(bucket).filter(item => item.id !== task.id);
    const targetIndex = beforeTaskId ? ordered.findIndex(item => item.id === beforeTaskId) : ordered.length;
    ordered.splice(targetIndex < 0 ? ordered.length : targetIndex, 0, task);
    const updates = await Promise.all(ordered.map((item, index) =>
      client.from("tasks").update({ my_tasks_bucket: bucket, my_tasks_position: index, updated_at: new Date().toISOString() }).eq("id", item.id),
    ));
    const failed = updates.find(result => result.error);
    if (failed?.error) return notify(`Could not reorder tasks: ${failed.error.message}`);
    onRefresh?.();
  };

  const toggleComplete = async (task: Task) => {
    if (isFinished(task)) {
      if (task.project_id && role === "Team Member") {
        return notify("Ask a project lead to reopen this task.");
      }
      if (task.project_id) {
        updateTask(task.id, "Open");
        return;
      }
      if (!supabase) return notify("Database connection is unavailable.");
      const { error } = await updateTaskWithFallback(supabase, task.id, {
        status: "open",
        completion_percentage: 0,
        updated_at: new Date().toISOString(),
      });
      if (error) return notify(`Could not reopen task: ${error.message}`);
      notify("Task reopened");
      onRefresh?.();
      return;
    }
    if (task.project_id && role === "Team Member") {
      onSubmitProjectTask(task);
      return;
    }
    if (task.project_id) {
      updateTask(task.id, "Completed");
      return;
    }
    if (!supabase) return notify("Database connection is unavailable.");
    const { error } = await updateTaskWithFallback(supabase, task.id, {
      status: "completed",
      completion_percentage: 100,
      updated_at: new Date().toISOString(),
    });
    if (error) return notify(`Could not complete task: ${error.message}`);
    notify("Task completed");
    onRefresh?.();
  };

  const previewSummary = async () => {
    const summary = `${dueTodayCount} due today, ${overdueCount} overdue, ${completedTodayCount} completed.`;
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Your daily task summary", { body: summary });
    } else {
      notify(summary);
    }
  };

  const renderTask = (task: Task, bucket?: MyTaskBucket) => {
    const overdue = !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) < currentDate;
    return (
      <article
        key={task.id}
        className={`personal-task-row ${isFinished(task) ? "is-complete" : ""} ${draggedTaskId === task.id ? "is-dragging" : ""}`}
        draggable={!isFinished(task)}
        onDragStart={event => {
          setDraggedTaskId(task.id);
          event.dataTransfer.setData("text/plain", task.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => setDraggedTaskId(null)}
        onDragOver={event => event.preventDefault()}
        onDrop={event => {
          event.preventDefault();
          event.stopPropagation();
          const draggedId = event.dataTransfer.getData("text/plain");
          const dragged = tasks.find(item => item.id === draggedId);
          if (dragged && bucket && dragged.id !== task.id && bucketFor(dragged) === bucket) {
            if (dragged.due_at && localDate(new Date(dragged.due_at)) < currentDate) void moveTask(dragged, bucket);
            else void reorderTask(dragged, bucket, task.id);
          } else if (dragged && bucket && dragged.id !== task.id) {
            void moveTask(dragged, bucket);
          }
          setDraggedTaskId(null);
        }}
      >
        <span className="personal-task-grip" aria-hidden="true"><GripVertical size={16} /></span>
        <button
          type="button"
          className="personal-task-check"
          aria-label={isFinished(task) ? `Reopen ${task.title}` : `Complete ${task.title}`}
          aria-pressed={isFinished(task)}
          disabled={Boolean(task.project_id && role === "Team Member" && (isFinished(task) || ["In Review", "In Revision"].includes(task.state)))}
          onClick={() => void toggleComplete(task)}
        >
          {isFinished(task) && <Check size={15} strokeWidth={3} />}
        </button>
        <div className="personal-task-copy">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {onOpenTask ? (
              <button type="button" className="personal-task-title" onClick={() => onOpenTask(task)}>{task.title}</button>
            ) : <span className="personal-task-title">{task.title}</span>}
            {task.project_id && <span className="personal-task-project">{task.project}</span>}
          </div>
          {task.description && <p className="personal-task-description">{task.description}</p>}
        </div>
        <div className="personal-task-meta">
          {task.due_at && <span className={overdue ? "personal-task-overdue" : ""}>
            <CalendarDays size={13} />
            {overdue ? "Overdue" : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(task.due_at))}
          </span>}
          {task.reminder_at && <span title="Reminder set"><Bell size={13} /></span>}
          {task.priority && task.priority !== "normal" && <span className={`personal-task-priority priority-${task.priority}`}>{task.priority}</span>}
          {task.project_id && role === "Team Member" && !isFinished(task) && (
            <button type="button" className="personal-task-submit" onClick={() => onSubmitProjectTask(task)}>Submit for review</button>
          )}
        </div>
      </article>
    );
  };

  return (
    <main className="personal-tasks">
      <header className="personal-tasks-header">
        <div>
          <p className="personal-tasks-date">{todayLabel}</p>
          <h1>My Tasks</h1>
          <p className="personal-tasks-subtitle">
            {activeCount
              ? `${activeCount} active ${activeCount === 1 ? "task" : "tasks"} to keep moving.`
              : "Your list is clear. Add a task when something comes up."}
          </p>
        </div>
        <div className="personal-tasks-actions">
          <button type="button" className="personal-new-task" onClick={() => setQuickAddOpen(true)}><Plus size={16} /> Add task <kbd>N</kbd></button>
        </div>
      </header>

      <section className="personal-summary" aria-label="Today's summary">
        <div className="personal-summary-content">
          <Clock3 size={16} aria-hidden="true" />
          <span><strong>{dueTodayCount}</strong> due today</span>
          <i aria-hidden="true" />
          <span className={overdueCount ? "has-overdue" : ""}><strong>{overdueCount}</strong> overdue</span>
          <i aria-hidden="true" />
          <span><strong>{completedTodayCount}</strong> completed today</span>
        </div>
        <button type="button" onClick={previewSummary}>Get daily summary</button>
      </section>

      {quickAddOpen && (
        <form className="personal-quick-add" onSubmit={handleCreate}>
          <div className="personal-quick-add-main">
            <Plus size={18} aria-hidden="true" />
            <input ref={titleRef} type="text" required maxLength={180} placeholder="What needs to get done?" aria-label="New task title" value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />
            <button type="submit" disabled={!draft.title.trim() || saving}>{saving ? "Adding…" : "Add task"}</button>
            <button type="button" className="personal-quick-cancel" aria-label="Close quick add" onClick={() => { setQuickAddOpen(false); setDraft({ ...draft, title: "" }); }}>×</button>
          </div>
          <button type="button" className="personal-add-details" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>
            {detailsOpen ? "Hide details" : "Add details"} <ChevronDown size={14} className={detailsOpen ? "rotate-180" : ""} />
          </button>
          {detailsOpen && <div className="personal-quick-fields">
            <label>Project
              <select value={draft.projectId} onChange={event => setDraft({ ...draft, projectId: event.target.value })}>
                <option value="">Personal task — no project</option>
                {activeProjects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label>
            {canAssignOthers ? <label>Assignee
              <select value={draft.assigneeId} onChange={event => setDraft({ ...draft, assigneeId: event.target.value })}>
                {people.filter(person => person.active).sort((a, b) => a.name.localeCompare(b.name)).map(person => <option key={person.id} value={person.id}>{person.id === profileId ? "Me" : person.name}</option>)}
              </select>
            </label> : <label>Assignee<input value="Me" readOnly /></label>}
            <label>Due date<input type="date" value={draft.deadline} onChange={event => setDraft({ ...draft, deadline: event.target.value, reminder: event.target.value ? draft.reminder : "none" })} /></label>
            <label>Reminder
              <select value={draft.reminder} disabled={!draft.deadline} onChange={event => setDraft({ ...draft, reminder: event.target.value })}>
                <option value="none">No reminder</option>
                <option value="morning">Morning of, 9:00</option>
                <option value="hour">1 hour before</option>
              </select>
            </label>
            <label>Priority
              <select value={draft.priority} onChange={event => setDraft({ ...draft, priority: event.target.value })}>
                <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="critical">Urgent</option>
              </select>
            </label>
            <label className="personal-description-field">Description<textarea rows={2} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
          </div>}
        </form>
      )}

      <section className="personal-task-controls" aria-label="Task filters">
        <div className="personal-search"><Search size={16} /><input type="search" placeholder="Find a task…" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search my tasks" /></div>
        <div className="personal-status-tabs" role="group" aria-label="Filter tasks by status">
          {statusTabs.map(([key, label]) => {
            const count = key === "all" ? tasks.length
              : key === "active" ? activeCount
                : key === "completed" ? tasks.filter(isFinished).length
                  : tasks.filter(task => key === "in_review"
                    ? ["In Review", "In Revision"].includes(task.state)
                    : task.state.toLowerCase().replaceAll(" ", "_") === key).length;
            return <button key={key} type="button" aria-pressed={statusTab === key} onClick={() => setStatusTab(key)}>{label}<span>{count}</span></button>;
          })}
        </div>
      </section>
      {focus !== "active" && <button type="button" className="personal-focus-filter" onClick={() => { setFocus("active"); setStatusTab("active"); }}>
        {TASK_FOCUS_LABELS[focus]} <span aria-hidden="true">×</span><span className="sr-only">Clear task focus filter</span>
      </button>}

      {filteredTasks.length > 0 && (
        <>
          {overdueTasks.length > 0 && statusTab !== "completed" && (
            <section className="personal-overdue" aria-labelledby="overdue-heading">
              <div className="personal-section-heading"><div><h2 id="overdue-heading">Overdue</h2><p>Reset the date or move it out of the way.</p></div><span>{overdueTasks.length}</span></div>
              {overdueTasks.map(task => renderTask(task, bucketFor(task)))}
            </section>
          )}

          {statusTab === "completed" ? (
            <section className="personal-task-section">
              <div className="personal-section-heading"><div><h2>Finished</h2><p>Done and out of your way.</p></div><span>{completedTasks.length}</span></div>
              {completedTasks.map(task => renderTask(task))}
            </section>
          ) : (
            <>
              {filteredTasks.some(task => !isFinished(task)) && (
                <div className="personal-task-sections is-list">
                  {buckets.map(bucket => {
                    const items = tasksByBucket(bucket.id);
                    return <section key={bucket.id} className="personal-task-section" onDragOver={event => event.preventDefault()} onDrop={event => {
                      event.preventDefault();
                      const draggedId = event.dataTransfer.getData("text/plain");
                      const dragged = tasks.find(task => task.id === draggedId);
                      if (!dragged) return;
                      if (bucketFor(dragged) === bucket.id && dragged.due_at && localDate(new Date(dragged.due_at)) < currentDate) void moveTask(dragged, bucket.id);
                      else if (bucketFor(dragged) === bucket.id) void reorderTask(dragged, bucket.id);
                      else void moveTask(dragged, bucket.id);
                      setDraggedTaskId(null);
                    }} data-bucket={bucket.id}>
                      <div className="personal-section-heading"><div><h2>{bucket.id === "today" ? "Today" : bucket.title}</h2><p>{bucket.id === "today" && dueTodayCount ? `${dueTodayCount} due today · ${bucket.caption}` : bucket.caption}</p></div><span>{items.length}</span></div>
                      {items.length ? items.map(task => renderTask(task, bucket.id)) : (
                        <div className="personal-drop-empty">
                          <span>{bucket.id === "today" ? "Nothing due today" : bucket.id === "upcoming" ? "No upcoming tasks" : "No tasks set aside"}</span>
                          {bucket.id === "today" && <button type="button" className="personal-empty-add" onClick={() => setQuickAddOpen(true)}><Plus size={15} /> Add a task</button>}
                        </div>
                      )}
                    </section>;
                  })}
                </div>
              )}
              {statusTab === "all" && completedTasks.length > 0 && (
                <section className="personal-task-section personal-finished-section">
                  <div className="personal-section-heading"><div><h2>Finished</h2><p>Done and out of your way.</p></div><span>{completedTasks.length}</span></div>
                  {completedTasks.map(task => renderTask(task))}
                </section>
              )}
            </>
          )}
        </>
      )}

      {filteredTasks.length === 0 && <div className="personal-empty-state">
        <Clock3 size={22} aria-hidden="true" />
        <h2>{query ? "No matching tasks" : statusTab === "completed" ? "Nothing finished yet" : "No tasks in this view"}</h2>
        <p>{query ? "Try a different search or clear it to see your tasks." : statusTab === "active" ? "Your list is clear. Add a task when something comes up." : "Try another status filter to find what you’re looking for."}</p>
        {query ? (
          <button type="button" onClick={() => setQuery("")}>Clear search</button>
        ) : statusTab === "active" ? (
          <button type="button" onClick={() => setQuickAddOpen(true)}><Plus size={15} /> Add a task</button>
        ) : (
          <button type="button" onClick={() => setStatusTab("active")}>Show active tasks</button>
        )}
      </div>}
    </main>
  );
}
