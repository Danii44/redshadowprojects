"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Clock3,
  Download,
  GripVertical,
  History,
  ListTodo,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { isActiveProject } from "@/components/dashboard/data";
import { matchesTaskFocus, TASK_FOCUS_LABELS, type TaskFocus } from "@/lib/task-focus";
import { canEdit, syncProjectStatusOnTaskAssignment, updateTaskWithFallback } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import type { MyTaskBucket, Project, Role, Task, User } from "@/lib/types";
import { PriorityBadge } from "@/components/ui/priority-badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { Modal } from "@/components/ui/modal";
import { PromptToTaskBar } from "@/components/tasks/prompt-to-task-bar";

interface PersonalTasksViewProps {
  tasks: Task[];
  teamTasks?: Task[];
  projects: Project[];
  people: User[];
  profileId: string;
  userName?: string;
  role: Role;
  notify: (message: string) => void;
  onRefresh?: () => void;
  onOpenTask?: (task: Task) => void;
  updateTask: (id: string | number, state: string) => void;
  onSubmitProjectTask: (task: Task) => void;
  initialFocus: TaskFocus;
  initialTab?: "today" | "all" | "team" | "history";
}

interface LogEntry {
  id: string;
  task_id: string;
  author_id: string;
  author_name?: string;
  task_title?: string;
  project_name?: string;
  notes: string;
  completionPct: number;
  hoursSpent: number;
  blocker?: string | null;
  created_at: string;
}

const buckets: { id: MyTaskBucket; title: string; caption: string }[] = [
  { id: "today", title: "Today", caption: "Immediate focus for today" },
  { id: "upcoming", title: "Upcoming", caption: "Scheduled after today" },
  { id: "later", title: "Later", caption: "Queued for later or unscheduled" },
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
  teamTasks = [],
  projects,
  people,
  profileId,
  userName = "Team Member",
  role,
  notify,
  onRefresh,
  onOpenTask,
  updateTask,
  onSubmitProjectTask,
  initialFocus,
  initialTab = "today",
}: PersonalTasksViewProps) {
  const [activeViewTab, setActiveViewTab] = useState<"today" | "all" | "team" | "history">(initialTab);
  const [statusTab, setStatusTab] = useState<StatusTab>(initialFocus === "review" ? "in_review" : "active");
  const [focus, setFocus] = useState<TaskFocus>(initialFocus);
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  // Progress Logger Modal State
  const [loggingProgressTask, setLoggingProgressTask] = useState<Task | null>(null);
  const [progressForm, setProgressForm] = useState({
    notes: "",
    completionPct: 50,
    hoursSpent: "4",
    blocker: "",
    taskState: "In Progress" as "In Progress" | "In Review" | "Completed",
  });
  const [submittingProgress, setSubmittingProgress] = useState(false);

  // Work History Logs
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Team Tasks filter
  const [teamProjectFilter, setTeamProjectFilter] = useState("all");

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

  // Fetch Work Logs
  const fetchLogs = useCallback(async () => {
    if (!supabase) return;
    setLoadingLogs(true);
    const { data, error } = await supabase
      .from("task_comments")
      .select("id, task_id, author_id, body, created_at")
      .order("created_at", { ascending: false })
      .limit(60);

    if (error) {
      setLoadingLogs(false);
      return;
    }

    const taskMap = new Map(tasks.map((t) => [String(t.id), t]));
    const projectMap = new Map(projects.map((p) => [p.id, p.name]));
    const peopleMap = new Map(people.map((p) => [p.id, p.name]));

    const parsed: LogEntry[] = (data || [])
      .map((item) => {
        const taskData = taskMap.get(String(item.task_id));
        let notesText = item.body;
        let comp = 50;
        let hours = 0;
        let block: string | null = null;

        try {
          if (item.body.startsWith("{")) {
            const json = JSON.parse(item.body);
            notesText = json.notes || item.body;
            comp = json.completionPct ?? 50;
            hours = json.hoursSpent ?? 0;
            block = json.blocker || null;
          }
        } catch {
          // fallback plain text
        }

        return {
          id: item.id,
          task_id: item.task_id,
          author_id: item.author_id,
          author_name: peopleMap.get(item.author_id) || userName,
          task_title: taskData?.title || "Assigned Task",
          project_name: projectMap.get(taskData?.project_id ?? "") || "General Work",
          notes: notesText,
          completionPct: comp,
          hoursSpent: hours,
          blocker: block,
          created_at: item.created_at,
        };
      })
      .filter((item) => role !== "Team Member" || item.author_id === profileId);

    setLogs(parsed);
    setLoadingLogs(false);
  }, [people, profileId, projects, role, tasks, userName]);

  useEffect(() => {
    if (activeViewTab === "history" || activeViewTab === "today") {
      const timer = window.setTimeout(() => {
        void fetchLogs();
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [activeViewTab, fetchLogs]);

  const filteredTasks = useMemo(() => {
    const text = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (!matchesTaskFocus(task, focus, now)) return false;
      if (
        text &&
        ![task.title, task.description, task.project, task.owner].some((value) =>
          (value ?? "").toLowerCase().includes(text),
        )
      ) {
        return false;
      }
      switch (statusTab) {
        case "all":
          return true;
        case "active":
          return !isFinished(task);
        case "open":
          return task.state === "Open";
        case "in_progress":
          return task.state === "In Progress";
        case "in_review":
          return ["In Review", "In Revision"].includes(task.state);
        case "completed":
          return isFinished(task);
      }
    });
  }, [focus, now, query, statusTab, tasks]);

  const overdueTasks = filteredTasks.filter(
    (task) => !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) < currentDate,
  );

  const todayTasksList = useMemo(() => {
    return tasks.filter((task) => {
      if (isFinished(task)) return false;
      if (!task.due_at) return task.state === "In Progress";
      return localDate(new Date(task.due_at)) <= currentDate;
    });
  }, [currentDate, tasks]);

  const tasksByBucket = (bucket: MyTaskBucket) =>
    filteredTasks
      .filter((task) => !isFinished(task) && !overdueTasks.some((item) => item.id === task.id) && bucketFor(task) === bucket)
      .sort(
        (a, b) =>
          (a.my_tasks_position ?? 0) - (b.my_tasks_position ?? 0) ||
          (a.due_at ?? "").localeCompare(b.due_at ?? "") ||
          a.title.localeCompare(b.title),
      );

  const completedTasks = filteredTasks.filter(isFinished);
  const activeCount = tasks.filter((task) => !isFinished(task)).length;
  const dueTodayCount = tasks.filter(
    (task) => !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) === currentDate,
  ).length;
  const overdueCount = tasks.filter(
    (task) => !isFinished(task) && task.due_at && localDate(new Date(task.due_at)) < currentDate,
  ).length;
  const completedTodayCount = tasks.filter(
    (task) => isFinished(task) && task.updated_at && localDate(new Date(task.updated_at)) === currentDate,
  ).length;

  useEffect(() => {
    if (!quickAddOpen) return;
    titleRef.current?.focus();
  }, [quickAddOpen]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      setQuickAddOpen(true);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const checkReminders = () => {
      const currentTime = Date.now();
      for (const task of tasks) {
        if (!task.reminder_at || isFinished(task) || notifiedReminders.current.has(task.id)) continue;
        if (new Date(task.reminder_at).getTime() <= currentTime) {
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
      my_tasks_position: tasks.filter(
        (task) => bucketFor(task) === (draft.deadline && draft.deadline > currentDate ? "upcoming" : "today"),
      ).length,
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
      const { error: membershipError } = await supabase.from("project_members").upsert(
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
    const currentBucketTasks = tasksByBucket(bucket).filter((item) => item.id !== task.id);
    const nextPosition = currentBucketTasks.length;
    const dueAt =
      bucket === "today"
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
    const { error } = await supabase
      .from("tasks")
      .update({
        my_tasks_bucket: bucket,
        my_tasks_position: nextPosition,
        due_at: dueAt,
        reminder_at: nextReminder,
        updated_at: new Date().toISOString(),
      })
      .eq("id", task.id);
    if (error) return notify(`Could not move task: ${error.message}`);
    onRefresh?.();
  };

  const reorderTask = async (task: Task, bucket: MyTaskBucket, beforeTaskId?: string) => {
    if (!supabase) return notify("Database connection is unavailable.");
    const client = supabase;
    const ordered = tasksByBucket(bucket).filter((item) => item.id !== task.id);
    const targetIndex = beforeTaskId ? ordered.findIndex((item) => item.id === beforeTaskId) : ordered.length;
    ordered.splice(targetIndex < 0 ? ordered.length : targetIndex, 0, task);
    const updates = await Promise.all(
      ordered.map((item, index) =>
        client
          .from("tasks")
          .update({ my_tasks_bucket: bucket, my_tasks_position: index, updated_at: new Date().toISOString() })
          .eq("id", item.id),
      ),
    );
    const failed = updates.find((result) => result.error);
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

  // Open Progress Logger
  const openProgressLogger = (task?: Task) => {
    const target = task || todayTasksList[0] || tasks[0];
    if (!target) {
      return notify("No tasks available to log progress against.");
    }
    setLoggingProgressTask(target);
    setProgressForm({
      notes: "",
      completionPct: target.completion_percentage ?? 50,
      hoursSpent: "4",
      blocker: target.blocked_reason || "",
      taskState: (target.state === "In Review" ? "In Review" : "In Progress") as "In Progress" | "In Review" | "Completed",
    });
  };

  // Submit Progress Log
  const handleSaveProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !loggingProgressTask) return;
    setSubmittingProgress(true);

    const payload = JSON.stringify({
      type: "daily_progress",
      notes: progressForm.notes.trim() || "Daily work progress update",
      completionPct: progressForm.completionPct,
      hoursSpent: parseFloat(progressForm.hoursSpent) || 0,
      blocker: progressForm.blocker.trim() || null,
    });

    // 1. Insert into daily_updates table
    await supabase.from("daily_updates").insert({
      user_id: profileId,
      project_id: loggingProgressTask.project_id || null,
      summary: progressForm.notes.trim() || "Daily work log",
      blockers: progressForm.blocker.trim() || null,
      next_steps: `Completion: ${progressForm.completionPct}%, Hours: ${progressForm.hoursSpent}h`,
      update_date: new Date().toISOString().slice(0, 10),
    });

    // 2. Insert into task_comments
    await supabase.from("task_comments").insert({
      task_id: loggingProgressTask.id,
      author_id: profileId,
      body: payload,
    });

    // 3. Update task
    const nextStatus =
      progressForm.completionPct === 100
        ? "completed"
        : progressForm.taskState === "In Review"
          ? "in_review"
          : "in_progress";

    const { error: taskError } = await updateTaskWithFallback(supabase, loggingProgressTask.id, {
      completion_percentage: progressForm.completionPct,
      blocked_reason: progressForm.blocker.trim() || null,
      blocked_at: progressForm.blocker.trim() ? new Date().toISOString() : null,
      status: nextStatus,
      submitted_at: nextStatus === "in_review" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    });

    setSubmittingProgress(false);
    if (taskError) {
      notify(`Progress logged, but task status update failed: ${taskError.message}`);
      return;
    }

    setLoggingProgressTask(null);
    notify("Daily progress logged successfully!");
    void fetchLogs();
    onRefresh?.();
  };

  // Export CSV
  const exportLogsCSV = () => {
    if (!logs.length) return notify("No logs available to export");
    const headers = ["Date", "Task", "Project", "Hours", "Progress", "Notes", "Blocker"];
    const rows = logs.map((log) => [
      new Date(log.created_at).toLocaleDateString(),
      `"${(log.task_title || "").replace(/"/g, '""')}"`,
      `"${(log.project_name || "").replace(/"/g, '""')}"`,
      log.hoursSpent,
      `${log.completionPct}%`,
      `"${(log.notes || "").replace(/"/g, '""')}"`,
      `"${(log.blocker || "").replace(/"/g, '""')}"`,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `my_work_logs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    notify("Work logs exported as CSV!");
  };

  // Render Individual Task Card
  const renderTask = (task: Task, bucket?: MyTaskBucket) => {
    const isCompleted = isFinished(task);
    const isOverdue = !isCompleted && task.due_at && localDate(new Date(task.due_at)) < currentDate;
    const isDueToday = !isCompleted && task.due_at && localDate(new Date(task.due_at)) === currentDate;

    return (
      <article
        key={task.id}
        draggable={!isCompleted}
        onDragStart={(event) => {
          setDraggedTaskId(task.id);
          event.dataTransfer.setData("text/plain", task.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => setDraggedTaskId(null)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const draggedId = event.dataTransfer.getData("text/plain");
          const dragged = tasks.find((item) => item.id === draggedId);
          if (dragged && bucket && dragged.id !== task.id && bucketFor(dragged) === bucket) {
            if (dragged.due_at && localDate(new Date(dragged.due_at)) < currentDate) {
              void moveTask(dragged, bucket);
            } else {
              void reorderTask(dragged, bucket, task.id);
            }
          } else if (dragged && bucket && dragged.id !== task.id) {
            void moveTask(dragged, bucket);
          }
          setDraggedTaskId(null);
        }}
        className={`group flex items-center justify-between gap-3 rounded-2xl border transition p-3.5 sm:p-4 ${
          draggedTaskId === task.id ? "opacity-50 ring-2 ring-primary" : ""
        } ${
          isCompleted
            ? "border-border/60 bg-subtle/30 opacity-75"
            : "border-border bg-card hover:border-primary/40 hover:shadow-xs"
        }`}
      >
        {/* Left Side: Drag handle, Checkbox, Title & Description */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {!isCompleted && (
            <span
              className="text-muted-foreground/40 group-hover:text-muted-foreground cursor-grab active:cursor-grabbing shrink-0"
              title="Drag to reorder"
            >
              <GripVertical size={16} />
            </span>
          )}

          <button
            type="button"
            aria-label={isCompleted ? `Reopen ${task.title}` : `Complete ${task.title}`}
            aria-pressed={isCompleted}
            disabled={Boolean(
              task.project_id &&
                role === "Team Member" &&
                (isCompleted || ["In Review", "In Revision"].includes(task.state)),
            )}
            onClick={() => void toggleComplete(task)}
            className={`grid h-6 w-6 place-items-center rounded-full border transition shrink-0 cursor-pointer ${
              isCompleted
                ? "bg-emerald-500 border-emerald-500 text-white"
                : "border-border hover:border-emerald-500 bg-subtle/40"
            }`}
          >
            {isCompleted && <Check size={13} strokeWidth={3} />}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {onOpenTask ? (
                <button
                  type="button"
                  onClick={() => onOpenTask(task)}
                  className={`text-xs sm:text-sm font-semibold transition text-left cursor-pointer truncate hover:text-primary ${
                    isCompleted ? "line-through text-muted-foreground" : "text-foreground"
                  }`}
                >
                  {task.title}
                </button>
              ) : (
                <span
                  className={`text-xs sm:text-sm font-semibold truncate ${
                    isCompleted ? "line-through text-muted-foreground" : "text-foreground"
                  }`}
                >
                  {task.title}
                </span>
              )}

              {task.project && (
                <span className="inline-flex items-center rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-muted-foreground border border-border shrink-0">
                  {task.project}
                </span>
              )}
            </div>

            {task.description && (
              <p className="text-xs text-muted-foreground truncate mt-0.5">{task.description}</p>
            )}
          </div>
        </div>

        {/* Right Side: Badges & Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {task.reminder_at && (
            <span
              className="grid h-6 w-6 place-items-center rounded-lg bg-amber-500/10 text-amber-500 text-xs"
              title="Reminder set"
            >
              <Bell size={12} />
            </span>
          )}

          {task.due_at && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                isOverdue
                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                  : isDueToday
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                    : "bg-subtle text-muted-foreground border-border"
              }`}
            >
              <Clock size={11} />
              <span>{isOverdue ? "Overdue" : isDueToday ? "Today" : task.due_at.slice(5, 10)}</span>
            </span>
          )}

          {task.priority && <PriorityBadge priority={task.priority} />}

          {!isCompleted && (
            <button
              type="button"
              onClick={() => openProgressLogger(task)}
              className="rounded-xl border border-border bg-subtle hover:bg-hover hover:border-primary/40 px-2.5 py-1 text-xs font-semibold text-foreground transition cursor-pointer"
            >
              Log Progress
            </button>
          )}

          {task.project_id && role === "Team Member" && !isCompleted && (
            <button
              type="button"
              onClick={() => onSubmitProjectTask(task)}
              className="rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 px-2.5 py-1 text-xs font-semibold transition cursor-pointer"
            >
              Submit for review
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-6 text-foreground font-sans">
      {/* 1. Header Section */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>My Work &amp; Daily Progress</span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            My Work
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {activeCount
              ? `${activeCount} active assignments in your queue · ${todayLabel}`
              : `All tasks clear for today · ${todayLabel}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openProgressLogger()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary-hover px-4 py-2 text-xs font-bold transition shadow-xs cursor-pointer"
          >
            <Clock size={14} />
            <span>Log Daily Progress</span>
          </button>

          <button
            type="button"
            onClick={previewSummary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-hover transition shadow-2xs cursor-pointer"
          >
            <Sparkles size={14} className="text-amber-500" />
            <span>Daily Summary</span>
          </button>

          <button
            type="button"
            onClick={() => setQuickAddOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card hover:bg-hover px-3.5 py-2 text-xs font-semibold text-foreground transition shadow-2xs cursor-pointer"
          >
            <Plus size={15} />
            <span>Add Task</span>
            <kbd className="hidden sm:inline-block rounded bg-subtle px-1 py-0.2 text-[10px] font-mono text-muted-foreground border border-border">
              N
            </kbd>
          </button>
        </div>
      </header>

      {/* 2. Top Metric Stat Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Task overview metrics">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Active Tasks</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{activeCount}</p>
          </div>
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-500/10 text-blue-500">
            <ListTodo size={20} />
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Due Today</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{dueTodayCount}</p>
          </div>
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-500">
            <Clock size={20} />
          </div>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-sm flex items-center justify-between ${
            overdueCount > 0 ? "border-rose-500/30 bg-rose-500/5" : "border-border bg-card"
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${overdueCount > 0 ? "text-rose-500" : "text-muted-foreground"}`}>
              Overdue
            </p>
            <p className={`mt-1 text-2xl font-bold ${overdueCount > 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"}`}>
              {overdueCount}
            </p>
          </div>
          <div
            className={`grid h-10 w-10 place-items-center rounded-xl ${
              overdueCount > 0 ? "bg-rose-500/10 text-rose-500" : "bg-subtle text-muted-foreground"
            }`}
          >
            <AlertCircle size={20} />
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Completed Today</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{completedTodayCount}</p>
          </div>
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500">
            <CheckCircle2 size={20} />
          </div>
        </div>
      </section>

      {/* Prompt to Task Quick Bar */}
      <PromptToTaskBar
        projects={projects}
        users={people}
        currentUserId={profileId}
        currentUserName={userName}
        currentUserRole={role}
        notify={notify}
        onTaskCreated={() => onRefresh?.()}
      />

      {/* 3. Sub-Navigation Tabs inside My Work */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
        <div className="inline-flex items-center gap-1 rounded-2xl bg-subtle p-1 border border-border text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveViewTab("today")}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 transition cursor-pointer ${
              activeViewTab === "today"
                ? "bg-card text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CalendarCheck size={14} className={activeViewTab === "today" ? "text-primary" : ""} />
            <span>Today &amp; Daily Log</span>
            <span className="rounded-full bg-subtle px-1.5 py-0.2 text-[10px] font-bold border border-border">
              {todayTasksList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveViewTab("all")}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 transition cursor-pointer ${
              activeViewTab === "all"
                ? "bg-card text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ListTodo size={14} className={activeViewTab === "all" ? "text-primary" : ""} />
            <span>All Assigned Tasks</span>
            <span className="rounded-full bg-subtle px-1.5 py-0.2 text-[10px] font-bold border border-border">
              {activeCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveViewTab("team")}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 transition cursor-pointer ${
              activeViewTab === "team"
                ? "bg-card text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Users size={14} className={activeViewTab === "team" ? "text-primary" : ""} />
            <span>Team Tasks</span>
            {teamTasks.length > 0 && (
              <span className="rounded-full bg-subtle px-1.5 py-0.2 text-[10px] font-bold border border-border">
                {teamTasks.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveViewTab("history")}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 transition cursor-pointer ${
              activeViewTab === "history"
                ? "bg-card text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <History size={14} className={activeViewTab === "history" ? "text-primary" : ""} />
            <span>Work History</span>
          </button>
        </div>

        {activeViewTab === "history" && (
          <button
            type="button"
            onClick={exportLogsCSV}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-hover transition cursor-pointer"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {/* 4. Quick Add Task Drawer / Form */}
      {quickAddOpen && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary/10 text-primary">
                <Plus size={16} />
              </span>
              <h2 className="text-sm font-bold text-foreground">Add New Personal Task</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuickAddOpen(false);
                setDraft({ ...draft, title: "" });
              }}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              ref={titleRef}
              type="text"
              required
              maxLength={180}
              placeholder="What needs to get done?"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              className="flex-1 rounded-xl border border-border bg-subtle/50 px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
            />
            <button
              type="submit"
              disabled={!draft.title.trim() || saving}
              className="rounded-xl bg-primary text-primary-foreground hover:bg-primary-hover px-4 py-2 text-xs font-bold transition disabled:opacity-40 cursor-pointer shrink-0"
            >
              {saving ? "Adding..." : "Add Task"}
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setDetailsOpen(!detailsOpen)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <span>{detailsOpen ? "Hide options" : "Add project, due date & priority"}</span>
              <ChevronDown size={14} className={detailsOpen ? "rotate-180 transition-transform" : "transition-transform"} />
            </button>

            {detailsOpen && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-border/60">
                <div>
                  <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                    Project
                  </label>
                  <select
                    value={draft.projectId}
                    onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                  >
                    <option value="">Personal task (No project)</option>
                    {activeProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                {canAssignOthers && (
                  <div>
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      Assignee
                    </label>
                    <select
                      value={draft.assigneeId}
                      onChange={(e) => setDraft({ ...draft, assigneeId: e.target.value })}
                      className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                    >
                      {people
                        .filter((p) => p.active)
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.id === profileId ? "Me" : p.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={draft.deadline}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        deadline: e.target.value,
                        reminder: e.target.value ? draft.reminder : "none",
                      })
                    }
                    className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                    Priority
                  </label>
                  <select
                    value={draft.priority}
                    onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                    Reminder
                  </label>
                  <select
                    value={draft.reminder}
                    disabled={!draft.deadline}
                    onChange={(e) => setDraft({ ...draft, reminder: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
                  >
                    <option value="none">No reminder</option>
                    <option value="morning">Morning of (9:00 AM)</option>
                    <option value="hour">1 hour before</option>
                  </select>
                </div>

                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                    Description / Notes
                  </label>
                  <textarea
                    rows={2}
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    placeholder="Brief notes, checklist or context..."
                    className="w-full rounded-xl border border-border bg-card px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>
            )}
          </div>
        </form>
      )}

      {/* 5. TAB 1: Today & Daily Log View */}
      {activeViewTab === "today" && (
        <div className="space-y-6">
          {/* Today Tasks Section */}
          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500">
                  <CalendarCheck size={18} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-foreground">Today&apos;s Active Work</h2>
                  <p className="text-xs text-muted-foreground">
                    Assignments queued for today. Log your progress as you work.
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-subtle text-muted-foreground border border-border">
                {todayTasksList.length} tasks
              </span>
            </div>

            {todayTasksList.length > 0 ? (
              <div className="space-y-2">
                {todayTasksList.map((task) => renderTask(task, "today"))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border/70 p-8 text-center space-y-2">
                <p className="text-xs text-muted-foreground italic">
                  No tasks due today. Select another view or add a task to get started!
                </p>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-subtle hover:bg-hover px-3 py-1.5 text-xs font-semibold text-primary border border-border transition cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add a task for today</span>
                </button>
              </div>
            )}
          </section>

          {/* Today's Logged Progress Stream */}
          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-cyan-500/10 text-cyan-500">
                  <Clock size={18} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-foreground">Recent Progress Logs</h2>
                  <p className="text-xs text-muted-foreground">
                    Work updates, hours recorded, and notes logged today.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openProgressLogger()}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                + New Log
              </button>
            </div>

            {logs.slice(0, 5).length > 0 ? (
              <div className="space-y-2.5">
                {logs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-2xl border border-border bg-subtle/30 p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">{log.task_title}</span>
                        <span className="text-[11px] font-normal text-muted-foreground">
                          · {log.project_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.2 text-[10px] font-bold">
                          {log.completionPct}% complete
                        </span>
                        {log.hoursSpent > 0 && (
                          <span className="rounded-full bg-subtle border border-border text-muted-foreground px-2 py-0.2 text-[10px] font-semibold">
                            {log.hoursSpent}h
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-muted-foreground">{log.notes}</p>
                    {log.blocker && (
                      <p className="text-rose-500 text-[11px] font-semibold">
                        ⚠️ Blocker: {log.blocker}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground italic text-center py-4">
                No progress logged yet today. Click &quot;Log Daily Progress&quot; to log your hours and work.
              </p>
            )}
          </section>
        </div>
      )}

      {/* 6. TAB 2: All My Tasks (Buckets: Today, Upcoming, Later + Status Tabs) */}
      {activeViewTab === "all" && (
        <div className="space-y-6">
          {/* Controls Bar: Search & Status Filter Tabs */}
          <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                placeholder="Search my tasks..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-xl border border-border bg-card pl-9 pr-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
              />
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl bg-subtle p-1 border border-border text-xs font-semibold">
              {statusTabs.map(([key, label]) => {
                const count =
                  key === "all"
                    ? tasks.length
                    : key === "active"
                      ? activeCount
                      : key === "completed"
                        ? tasks.filter(isFinished).length
                        : tasks.filter((task) =>
                            key === "in_review"
                              ? ["In Review", "In Revision"].includes(task.state)
                              : task.state.toLowerCase().replaceAll(" ", "_") === key,
                          ).length;
                const isSelected = statusTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setStatusTab(key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition cursor-pointer ${
                      isSelected
                        ? "bg-card text-foreground shadow-xs font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                        isSelected ? "bg-primary text-primary-foreground" : "bg-subtle text-muted-foreground"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Optional Focus Filter Reset */}
          {focus !== "active" && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFocus("active");
                  setStatusTab("active");
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition cursor-pointer"
              >
                <span>Focus: {TASK_FOCUS_LABELS[focus]}</span>
                <span aria-hidden="true">&times;</span>
              </button>
            </div>
          )}

          {filteredTasks.length > 0 ? (
            <div className="space-y-6">
              {/* Overdue Section */}
              {overdueTasks.length > 0 && statusTab !== "completed" && (
                <section className="rounded-3xl border border-rose-500/30 bg-rose-500/5 p-5 sm:p-6 shadow-sm space-y-3">
                  <div className="flex items-center justify-between pb-1">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-lg bg-rose-500/20 text-rose-500">
                        <AlertCircle size={16} />
                      </span>
                      <div>
                        <h2 className="text-sm font-bold text-rose-600 dark:text-rose-400">
                          Overdue ({overdueTasks.length})
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          Reset the deadline or take action to keep projects on track.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {overdueTasks.map((task) => renderTask(task, bucketFor(task)))}
                  </div>
                </section>
              )}

              {/* Finished View */}
              {statusTab === "completed" ? (
                <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500">
                        <CheckCircle2 size={16} />
                      </span>
                      <div>
                        <h2 className="text-base font-bold text-foreground">Finished Tasks</h2>
                        <p className="text-xs text-muted-foreground">Done and completed assignments.</p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-subtle text-muted-foreground border border-border">
                      {completedTasks.length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {completedTasks.map((task) => renderTask(task))}
                  </div>
                </section>
              ) : (
                /* Workflow Buckets: Today, Upcoming, Later */
                <div className="space-y-6">
                  {buckets.map((bucket) => {
                    const items = tasksByBucket(bucket.id);
                    return (
                      <section
                        key={bucket.id}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const draggedId = e.dataTransfer.getData("text/plain");
                          const dragged = tasks.find((t) => t.id === draggedId);
                          if (!dragged) return;
                          if (
                            bucketFor(dragged) === bucket.id &&
                            dragged.due_at &&
                            localDate(new Date(dragged.due_at)) < currentDate
                          ) {
                            void moveTask(dragged, bucket.id);
                          } else if (bucketFor(dragged) === bucket.id) {
                            void reorderTask(dragged, bucket.id);
                          } else {
                            void moveTask(dragged, bucket.id);
                          }
                          setDraggedTaskId(null);
                        }}
                        className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-3"
                      >
                        <div className="flex items-center justify-between pb-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`grid h-8 w-8 place-items-center rounded-xl ${
                                bucket.id === "today"
                              ? "bg-emerald-500/10 text-emerald-500"
                              : bucket.id === "upcoming"
                                ? "bg-cyan-500/10 text-cyan-500"
                                : "bg-purple-500/10 text-purple-500"
                              }`}
                            >
                              {bucket.id === "today" ? (
                                <CalendarCheck size={18} />
                              ) : bucket.id === "upcoming" ? (
                                <CalendarDays size={18} />
                              ) : (
                                <Clock3 size={18} />
                              )}
                            </span>
                            <div>
                              <h2 className="text-base font-bold text-foreground">
                                {bucket.title}
                              </h2>
                              <p className="text-xs text-muted-foreground">{bucket.caption}</p>
                            </div>
                          </div>

                          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-subtle text-muted-foreground border border-border">
                            {items.length}
                          </span>
                        </div>

                        {items.length > 0 ? (
                          <div className="space-y-2">
                            {items.map((task) => renderTask(task, bucket.id))}
                          </div>
                        ) : (
                          <div className="rounded-2xl border border-dashed border-border/70 p-6 text-center space-y-2">
                            <p className="text-xs text-muted-foreground italic">
                              {bucket.id === "today"
                                ? "Nothing due today"
                                : bucket.id === "upcoming"
                                  ? "No upcoming tasks"
                                  : "No tasks set aside for later"}
                            </p>
                            {bucket.id === "today" && (
                              <button
                                type="button"
                                onClick={() => setQuickAddOpen(true)}
                                className="inline-flex items-center gap-1 rounded-xl bg-subtle hover:bg-hover px-3 py-1.5 text-xs font-semibold text-primary border border-border transition cursor-pointer"
                              >
                                <Plus size={14} />
                                <span>Add a task</span>
                              </button>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}

                  {/* Also show Finished tasks at bottom if viewing 'All' */}
                  {statusTab === "all" && completedTasks.length > 0 && (
                    <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-3">
                      <div className="flex items-center justify-between border-b border-border pb-3">
                        <div className="flex items-center gap-2">
                          <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500">
                            <CheckCircle2 size={16} />
                          </span>
                          <div>
                            <h2 className="text-sm font-bold text-foreground">Finished Tasks</h2>
                            <p className="text-xs text-muted-foreground">Completed tasks.</p>
                          </div>
                        </div>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-subtle text-muted-foreground border border-border">
                          {completedTasks.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {completedTasks.map((task) => renderTask(task))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-3xl border border-border bg-card p-12 text-center shadow-sm space-y-3">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-subtle text-muted-foreground mx-auto">
                <Clock3 size={24} />
              </div>
              <h2 className="text-base font-bold text-foreground">
                {query
                  ? "No matching tasks found"
                  : statusTab === "completed"
                    ? "No finished tasks yet"
                    : "Your list is clear"}
              </h2>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                {query
                  ? "Try adjusting your search query or clear it to see all your tasks."
                  : statusTab === "active"
                    ? "You have no active tasks at the moment. Add a task to start tracking your work."
                    : "Try selecting another status tab above to view your tasks."}
              </p>
              <div>
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="rounded-xl border border-border bg-subtle hover:bg-hover px-4 py-2 text-xs font-semibold text-foreground transition cursor-pointer"
                  >
                    Clear Search
                  </button>
                ) : statusTab === "active" ? (
                  <button
                    type="button"
                    onClick={() => setQuickAddOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary-hover px-4 py-2 text-xs font-bold transition shadow-xs cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>Add a Task</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setStatusTab("active")}
                    className="rounded-xl border border-border bg-subtle hover:bg-hover px-4 py-2 text-xs font-semibold text-foreground transition cursor-pointer"
                  >
                    Show Active Tasks
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. TAB 3: Team Tasks (Department & Assigned Project Tasks) */}
      {activeViewTab === "team" && (
        <div className="space-y-6">
          <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                placeholder="Search team tasks..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-xl border border-border bg-card pl-9 pr-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
              />
            </div>

            <select
              value={teamProjectFilter}
              onChange={(e) => setTeamProjectFilter(e.target.value)}
              className="rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="all">All Assigned Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </section>

          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-blue-500/10 text-blue-500">
                  <Users size={18} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-foreground">Department &amp; Team Tasks</h2>
                  <p className="text-xs text-muted-foreground">
                    Tasks across your team and assigned projects.
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-subtle text-muted-foreground border border-border">
                {teamTasks.length} tasks
              </span>
            </div>

            {teamTasks.length > 0 ? (
              <div className="space-y-2">
                {teamTasks
                  .filter((t) => teamProjectFilter === "all" || t.project_id === teamProjectFilter)
                  .filter((t) => {
                    const q = query.toLowerCase();
                    return !q || (t.title?.toLowerCase().includes(q) || t.project?.toLowerCase().includes(q) || t.owner?.toLowerCase().includes(q));
                  })
                  .map((task) => (
                    <article
                      key={task.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card hover:border-primary/40 transition p-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {onOpenTask ? (
                              <button
                                type="button"
                                onClick={() => onOpenTask(task)}
                                className="text-xs sm:text-sm font-semibold hover:text-primary transition truncate text-left cursor-pointer"
                              >
                                {task.title}
                              </button>
                            ) : (
                              <span className="text-xs sm:text-sm font-semibold truncate">
                                {task.title}
                              </span>
                            )}
                            {task.project && (
                              <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-muted-foreground border border-border shrink-0">
                                {task.project}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Assigned to: <strong className="text-foreground">{task.owner || "Unassigned"}</strong>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={task.state} task />
                        <PriorityBadge priority={task.priority} />
                      </div>
                    </article>
                  ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground italic text-center py-6">
                No team tasks found for your assigned projects.
              </p>
            )}
          </section>
        </div>
      )}

      {/* 8. TAB 4: Work History / Logs */}
      {activeViewTab === "history" && (
        <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-purple-500/10 text-purple-500">
                <History size={18} />
              </span>
              <div>
                <h2 className="text-base font-bold text-foreground">My Work History</h2>
                <p className="text-xs text-muted-foreground">
                  Complete history of progress notes, hours, and status updates logged.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-subtle text-muted-foreground border border-border">
              {logs.length} entries
            </span>
          </div>

          {loadingLogs ? (
            <p className="text-xs text-muted-foreground text-center py-8">Loading work history...</p>
          ) : logs.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border/80 text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                    <th className="pb-3 pr-4">Date &amp; Time</th>
                    <th className="pb-3 pr-4">Task &amp; Project</th>
                    <th className="pb-3 pr-4">Hours</th>
                    <th className="pb-3 pr-4">Progress</th>
                    <th className="pb-3 pr-4">Work Notes</th>
                    <th className="pb-3">Blocker</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-subtle/30 transition">
                      <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {new Date(log.created_at).toLocaleDateString()}
                        </span>
                        <span className="block text-[10px]">
                          {new Date(log.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <span className="font-bold text-foreground">{log.task_title}</span>
                        <span className="block text-[11px] text-muted-foreground">{log.project_name}</span>
                      </td>
                      <td className="py-3 pr-4 font-semibold text-foreground whitespace-nowrap">
                        {log.hoursSpent > 0 ? `${log.hoursSpent}h` : "—"}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span className="rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-bold">
                          {log.completionPct}%
                        </span>
                      </td>
                      <td className="py-3 pr-4 max-w-xs text-foreground">
                        {log.notes}
                      </td>
                      <td className="py-3 text-rose-500 font-semibold whitespace-nowrap">
                        {log.blocker || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground italic text-center py-8">
              No historical work entries recorded yet.
            </p>
          )}
        </section>
      )}

      {/* 9. Progress Logging Modal */}
      {loggingProgressTask && (
        <Modal title="Log Daily Progress" onClose={() => setLoggingProgressTask(null)}>
          <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 className="text-lg font-bold text-foreground">Log Daily Progress</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Record hours spent, task progress, and work updates directly into the database.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLoggingProgressTask(null)}
                className="rounded-full p-2 text-muted-foreground hover:bg-hover hover:text-foreground transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveProgress} className="mt-5 space-y-4">
              {/* Task Selector */}
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Task *
                </label>
                <select
                  value={loggingProgressTask.id}
                  onChange={(e) => {
                    const chosen = tasks.find((t) => t.id === e.target.value);
                    if (chosen) setLoggingProgressTask(chosen);
                  }}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                >
                  {tasks
                    .filter((t) => !isFinished(t))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} {t.project ? `(${t.project})` : ""}
                      </option>
                    ))}
                </select>
              </div>

              {/* Hours Spent */}
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Hours Spent Today
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="24"
                    value={progressForm.hoursSpent}
                    onChange={(e) => setProgressForm({ ...progressForm, hoursSpent: e.target.value })}
                    className="w-24 rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                  />
                  <div className="flex items-center gap-1">
                    {["1", "2", "4", "8"].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setProgressForm({ ...progressForm, hoursSpent: h })}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold border transition cursor-pointer ${
                          progressForm.hoursSpent === h
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-subtle text-muted-foreground hover:text-foreground border-border"
                        }`}
                      >
                        {h}h
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Completion Percentage */}
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-foreground mb-1">
                  <span>Task Completion: {progressForm.completionPct}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={progressForm.completionPct}
                  onChange={(e) =>
                    setProgressForm({
                      ...progressForm,
                      completionPct: Number(e.target.value),
                      taskState: Number(e.target.value) === 100 ? "Completed" : progressForm.taskState,
                    })
                  }
                  className="w-full accent-primary cursor-pointer"
                />
                <div className="flex items-center justify-between text-[11px] text-muted-foreground mt-1">
                  <span>0%</span>
                  <span>25%</span>
                  <span>50%</span>
                  <span>75%</span>
                  <span>100% (Done)</span>
                </div>
              </div>

              {/* Work Notes */}
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Work Notes &amp; Accomplishments *
                </label>
                <textarea
                  required
                  rows={3}
                  value={progressForm.notes}
                  onChange={(e) => setProgressForm({ ...progressForm, notes: e.target.value })}
                  placeholder="Detail what was done, deliverables updated, or progress made..."
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>

              {/* Blockers */}
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Blockers / Impediments (Optional)
                </label>
                <input
                  type="text"
                  value={progressForm.blocker}
                  onChange={(e) => setProgressForm({ ...progressForm, blocker: e.target.value })}
                  placeholder="Any delays, missing assets, or blockers?"
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setLoggingProgressTask(null)}
                  className="rounded-xl border border-border bg-subtle hover:bg-hover px-4 py-2 text-xs font-semibold text-foreground transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingProgress || !progressForm.notes.trim()}
                  className="rounded-xl bg-primary text-primary-foreground hover:bg-primary-hover px-5 py-2 text-xs font-bold transition disabled:opacity-40 shadow-xs cursor-pointer"
                >
                  {submittingProgress ? "Saving Log..." : "Save Progress Log"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
