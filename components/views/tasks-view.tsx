import { StatusBadge } from "@/components/ui/status-badge";
import { PriorityBadge } from "@/components/ui/priority-badge";
import { PersonIdentity } from "@/components/ui/person-identity";
import { Modal } from "@/components/ui/modal";
import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  FileText,
  Layers,
  List,
  Columns3,
  Plus,
  Search,
  Clock,
  Send,
  X,
  Pencil,
} from "lucide-react";
import { matchesTaskFocus, TASK_FOCUS_LABELS, type TaskFocus } from "@/lib/task-focus";
import { scopeWorkspaceToTeam } from "@/lib/team-scope";
import { isActiveProject } from "@/components/dashboard/data";
import { TaskDeadlineEditor } from "@/components/tasks/task-deadline-editor";
import { TaskCard } from "@/components/task-card";
import type { Project, Role, Task, User, Team, TeamMember } from "@/lib/types";
import { canEdit, updateTaskWithFallback } from "@/lib/utils";
import { supabase } from "@/lib/supabase";

function localDateInput(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

interface TasksViewProps {
  initialFocus?: TaskFocus;
  teams?: Team[];
  teamMembers?: TeamMember[];
  selectedTeamId?: string;
  onTeamChange?: (id: string) => void;
  tasks: Task[];
  projects: Project[];
  people: User[];
  profileId: string;
  role: Role;
  updateTask: (id: string | number, state: string) => void;
  notify: (message: string) => void;
  onRefresh?: () => void;
  initialSearch?: string;
  initialTaskId?: string | null;
  title?: string;
  detailOnly?: boolean;
  onOpenTask?: (task: Task) => void;
}

export function TasksView({
  tasks: allTasks,
  initialFocus = "active",
  teams = [],
  teamMembers = [],
  selectedTeamId = "all",
  onTeamChange,
  projects,
  people,
  profileId,
  role,
  updateTask,
  notify,
  onRefresh,
  initialSearch = "",
  initialTaskId = null,
  title = "Tasks",
  detailOnly = false,
  onOpenTask,
}: TasksViewProps) {
  const teamScope = scopeWorkspaceToTeam(teams.find(team => team.id === selectedTeamId), teamMembers, allTasks, projects, people);
  const activeProjects = projects.filter(isActiveProject);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(timer); }, []);
  const [focus, setFocus] = useState<TaskFocus>(initialFocus);
  const tasks = teamScope.tasks;
  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [loggingProgressTask, setLoggingProgressTask] = useState<Task | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [progressForm, setProgressForm] = useState({
    notes: "",
    completionPct: 50,
    hoursSpent: "4",
    blocker: "",
    taskState: "In Progress",
  });
  const [selectedPersonId, setSelectedPersonId] = useState<string>("all");
  const [taskStatusFilter, setTaskStatusFilter] = useState<
    "all" | "any" | "open" | "in_progress" | "in_review" | "completed"
  >("all");
  const [urgency, setUrgency] = useState("all");
  const [sort, setSort] = useState("deadline");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [taskProjectSearch, setTaskProjectSearch] = useState("");
  const [taskAssigneeSearch, setTaskAssigneeSearch] = useState("");
  const [editProjectSearch, setEditProjectSearch] = useState("");
  const [editAssigneeSearch, setEditAssigneeSearch] = useState("");
  const [taskForm, setTaskForm] = useState({
    title: "",
    projectId: "",
    assigneeId: "",
    deadline: "",
  });
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editTaskForm, setEditTaskForm] = useState({
    title: "",
    description: "",
    projectId: "",
    assigneeId: "",
    priority: "normal",
    status: "open",
    deadline: "",
  });
  const [savingTaskEdit, setSavingTaskEdit] = useState(false);

  const taskProjectOptions = activeProjects.filter((project) =>
    `${project.name} ${project.code ?? ""} ${project.client ?? ""}`
      .toLowerCase()
      .includes(taskProjectSearch.trim().toLowerCase()),
  );
  const selectedEditProject = projects.find(
    (project) => project.id === editTaskForm.projectId,
  );
  const editProjectOptions = [
    ...activeProjects,
    ...(selectedEditProject && !activeProjects.some((project) => project.id === selectedEditProject.id)
      ? [selectedEditProject]
      : []),
  ].filter((project) =>
    `${project.name} ${project.code ?? ""} ${project.client ?? ""}`
      .toLowerCase()
      .includes(editProjectSearch.trim().toLowerCase()),
  );
  const taskAssigneeOptions = people.filter((person) =>
    `${person.name} ${person.role}`.toLowerCase().includes(taskAssigneeSearch.trim().toLowerCase()),
  ).sort((a, b) => a.name.localeCompare(b.name));
  const editAssigneeOptions = people.filter((person) =>
    `${person.name} ${person.role}`.toLowerCase().includes(editAssigneeSearch.trim().toLowerCase()),
  ).sort((a, b) => a.name.localeCompare(b.name));

  const userCanEdit = canEdit(role);
  const isManagerRole = role !== "Team Member";
  const selectedPerson = people.find(
    (person) => person.id === selectedPersonId,
  );
  const memberProfile = people.find((person) => person.id === profileId);
  const completedTaskStates = ["Completed", "Closed", "Cancelled"];

  const isCompletedTask = (task: Task) =>
    completedTaskStates.includes(task.state);

  const canMemberLogWork = (task: Task) =>
    role === "Team Member" &&
    (task.assignee_id === profileId || task.owner === memberProfile?.name) &&
    !["In Review", "Completed", "Closed", "Cancelled"].includes(task.state);

  const startProgressLog = (task: Task) => {
    setLoggingProgressTask(task);
    setProgressForm({
      notes: "",
      completionPct: task.completion_percentage ?? 25,
      hoursSpent: "4",
      blocker: task.blocked_reason ?? "",
      taskState: task.state || "In Progress",
    });
  };

  const memberTaskSet = tasks.filter(
    (task) =>
      task.assignee_id === profileId || task.owner === memberProfile?.name,
  );

  const personTaskSet =
    (selectedPersonId === "all" || !teamScope.people.some(person => person.id === selectedPersonId))
      ? tasks
      : tasks.filter(
          (task) =>
            task.assignee_id === selectedPersonId ||
            task.owner === selectedPerson?.name,
        );

  const matchesTaskStatus = (task: Task) => {
    switch (taskStatusFilter) {
      case "any":
        return true;
      case "open":
        return task.state === "Open";
      case "in_progress":
        return task.state === "In Progress";
      case "in_review":
        return ["In Review", "In Revision"].includes(task.state);
      case "completed":
        return isCompletedTask(task);
      case "all":
      default:
        return (
          detailOnly || Boolean(initialSearch) || !isCompletedTask(task)
        );
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const matchesDeadline = (task: Task) => {
    if (urgency === "all") return true;
    if (isCompletedTask(task) || !task.due_at) return false;
    const delta = new Date(task.due_at).getTime() - now;
    return urgency === "overdue" ? delta < 0 : delta >= 0 && delta <= 7 * 86400000;
  };
  // Counts and both layouts share every filter except the selected status tab.
  const scopedTasks = (isManagerRole ? personTaskSet : memberTaskSet).filter(task => {
    if (initialTaskId && searchQuery === initialSearch && searchQuery && String(task.id) !== initialTaskId) return false;
    const matchesSearch = [task.title, task.owner, task.project, task.description]
      .some(value => (value ?? "").toLowerCase().includes(query));
    return matchesSearch && (detailOnly || matchesTaskFocus(task, focus, now)) && matchesDeadline(task);
  });
  const visibleTasks = scopedTasks.filter(matchesTaskStatus).sort((a, b) => {
    if (sort === "name") return a.title.localeCompare(b.title);
    const deadline = (task: Task) => {
      const time = task.due_at ? new Date(task.due_at).getTime() : NaN;
      return Number.isFinite(time) ? time : Infinity;
    };
    const left = deadline(a), right = deadline(b);
    return left === right ? a.title.localeCompare(b.title) : left - right;
  });
  const pageCount = Math.max(1, Math.ceil(visibleTasks.length / 12));
  const currentPage = Math.min(page, pageCount);
  const pageTasks = visibleTasks.slice((currentPage - 1) * 12, currentPage * 12);

  const resetFilters = () => {
    setFocus("active"); setSearchQuery(""); setSelectedPersonId("all"); setUrgency("all"); setTaskStatusFilter("all"); setSort("deadline"); setPage(1); onTeamChange?.("all");
  };

  const refresh = () => {
    onRefresh?.();
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskForm.title.trim()) return notify("Please enter a task title");

    if (!supabase) return notify("Database connection is unavailable.");
    {
      const { error } = await supabase.from("tasks").insert([
        {
          title: taskForm.title.trim(),
          project_id: taskForm.projectId || null,
          assignee_id: taskForm.assigneeId || null,
          created_by: profileId || null,
          due_at: taskForm.deadline
            ? new Date(taskForm.deadline).toISOString()
            : null,
          status: "open",
        },
      ]);

      if (error) return notify(`Error creating task: ${error.message}`);

      if (taskForm.assigneeId && taskForm.projectId) {
        const { error: membershipError } = await supabase
          .from("project_members")
          .upsert(
            { project_id: taskForm.projectId, user_id: taskForm.assigneeId },
            { onConflict: "project_id,user_id" },
          );
        if (membershipError) {
          notify(`Task created, but project membership could not be updated: ${membershipError.message}`);
          setCreating(false);
          setTaskForm({ title: "", projectId: "", assigneeId: "", deadline: "" });
          refresh();
          return;
        }
      }
    }

    notify("Task created successfully");
    setCreating(false);
    setTaskForm({ title: "", projectId: "", assigneeId: "", deadline: "" });
    setTaskProjectSearch("");
    setTaskAssigneeSearch("");
    refresh();
  };

  const startEditingTask = (task: Task) => {
    setEditingTask(task);
    setEditProjectSearch("");
    setEditAssigneeSearch("");
    setEditTaskForm({
      title: task.title,
      description: task.description ?? "",
      projectId: task.project_id ?? "",
      assigneeId: task.assignee_id ?? "",
      priority: task.priority ?? "normal",
      status: task.status ?? "open",
      deadline: localDateInput(task.due_at),
    });
  };

  const handleEditTask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingTask || !userCanEdit) return;
    if (!editTaskForm.title.trim()) return notify("Please enter a task title");
    if (!supabase) return notify("Database connection is unavailable.");

    setSavingTaskEdit(true);
    const dueAt = editTaskForm.deadline
      ? new Date(`${editTaskForm.deadline}T17:00:00`).toISOString()
      : null;
    const { error } = await supabase.from("tasks").update({
      title: editTaskForm.title.trim(),
      description: editTaskForm.description.trim() || null,
      project_id: editTaskForm.projectId || null,
      assignee_id: editTaskForm.assigneeId || null,
      priority: editTaskForm.priority,
      status: editTaskForm.status,
      due_at: dueAt,
      updated_at: new Date().toISOString(),
    }).eq("id", editingTask.id);

    if (error) {
      setSavingTaskEdit(false);
      return notify(`Could not update task: ${error.message}`);
    }

    if (editTaskForm.assigneeId && editTaskForm.projectId) {
      const { error: membershipError } = await supabase.from("project_members")
        .upsert(
          { project_id: editTaskForm.projectId, user_id: editTaskForm.assigneeId },
          { onConflict: "project_id,user_id" },
        );
      if (membershipError) {
        setSavingTaskEdit(false);
        setEditingTask(null);
        notify(`Task updated, but project membership could not be updated: ${membershipError.message}`);
        refresh();
        return;
      }
    }

    setSavingTaskEdit(false);
    setEditingTask(null);
    notify("Task updated successfully");
    refresh();
  };

  const updateAssignee = async (taskId: string, assigneeId: string) => {
    if (!supabase || !userCanEdit) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    const { error } = await supabase
      .from("tasks")
      .update({ assignee_id: assigneeId || null })
      .eq("id", taskId);

    if (error) return notify(error.message);

    if (assigneeId && task.project_id) {
      const { error: membershipError } = await supabase
        .from("project_members")
        .upsert(
          { project_id: task.project_id, user_id: assigneeId },
          { onConflict: "project_id,user_id" },
        );
      if (membershipError) {
        notify(`Assignee updated, but project membership could not be updated: ${membershipError.message}`);
        refresh();
        return;
      }
    }

    notify("Assignee updated");
    refresh();
  };

  const deleteTask = async (task: Task) => {
    if (
      !supabase ||
      !userCanEdit ||
      !window.confirm(`Delete task "${task.title}"?`)
    )
      return;

    const { error } = await supabase.from("tasks").delete().eq("id", task.id);
    if (error) return notify(error.message);
    notify("Task deleted");
    refresh();
  };

  const handleQuickCompleteTask = async (task: Task) => {
    if (!supabase || !canMemberLogWork(task)) return;

    setSubmitting(true);
    const { error } = await updateTaskWithFallback(supabase, task.id, {
      completion_percentage: 100,
      status: "in_review",
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    setSubmitting(false);

    if (error) {
      notify(`Could not send task to review: ${error.message}`);
      return;
    }

    const { error: commentError } = await supabase.from("task_comments").insert({
      task_id: task.id,
      author_id: profileId,
      body: JSON.stringify({
        type: "daily_progress",
        notes: "Task submitted for admin review.",
        completionPct: 100,
        hoursSpent: 0,
        blocker: null,
      }),
    });

    if (commentError) {
      notify(`Task sent to review, but its history could not be saved: ${commentError.message}`);
      refresh();
      return;
    }

    notify("Task sent to review");
    refresh();
  };

  const handleSubmitProgress = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !loggingProgressTask) return;

    if (!canMemberLogWork(loggingProgressTask)) {
      notify(
        "This task is already in review or completed and cannot be updated.",
      );
      setLoggingProgressTask(null);
      return;
    }

    setSubmitting(true);
    const databaseState = progressForm.taskState
      .toLowerCase()
      .replaceAll(" ", "_");

    const { error } = await updateTaskWithFallback(
      supabase,
      loggingProgressTask.id,
      {
        completion_percentage: progressForm.completionPct,
        blocked_reason: progressForm.blocker.trim() || null,
        blocked_at: progressForm.blocker.trim() ? (loggingProgressTask.blocked_at || new Date().toISOString()) : null,
        status: databaseState,
        submitted_at:
          databaseState === "in_review" ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      },
    );
    setSubmitting(false);

    if (error) {
      notify(`Could not update task progress: ${error.message}`);
      return;
    }

    const { error: dailyUpdateError } = await supabase.from("daily_updates").insert({
      user_id: profileId,
      project_id: loggingProgressTask.project_id || null,
      summary: progressForm.notes.trim(),
      blockers: progressForm.blocker.trim() || null,
      next_steps: `Completion: ${progressForm.completionPct}%, Hours: ${progressForm.hoursSpent}h`,
      update_date: new Date().toISOString().slice(0, 10),
    });
    const { error: commentError } = await supabase.from("task_comments").insert({
      task_id: loggingProgressTask.id,
      author_id: profileId,
      body: JSON.stringify({
        type: "daily_progress",
        notes: progressForm.notes.trim(),
        completionPct: progressForm.completionPct,
        hoursSpent: parseFloat(progressForm.hoursSpent) || 0,
        blocker: progressForm.blocker.trim() || null,
      }),
    });

    setLoggingProgressTask(null);
    setProgressForm({
      notes: "",
      completionPct: 50,
      hoursSpent: "4",
      blocker: "",
      taskState: "In Progress",
    });
    if (dailyUpdateError || commentError) {
      const failures = [
        dailyUpdateError && `daily update: ${dailyUpdateError.message}`,
        commentError && `task history: ${commentError.message}`,
      ].filter(Boolean);
      notify(`Task progress was updated, but ${failures.join(" and ")} could not be saved.`);
      refresh();
      return;
    }

    notify("Daily progress log recorded successfully!");
    refresh();
  };

  const taskBoardColumns = [
    {
      label: "To Do",
      states: ["Open"],
      color: "border-t-blue",
      badge: "bg-blue-soft text-blue",
    },
    {
      label: "In Progress",
      states: ["In Progress"],
      color: "border-t-blue",
      badge: "bg-blue-soft text-blue",
    },
    {
      label: "In Review",
      states: ["In Review", "In Revision"],
      color: "border-t-amber",
      badge: "bg-amber-soft text-amber",
    },
    {
      label: "Completed",
      states: ["Closed", "Completed", "Cancelled"],
      color: "border-t-green",
      badge: "bg-green-soft text-green",
    },
  ];

  return (
    <div className="task-workspace space-y-6">
      {!detailOnly && <>
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-red">
            {title === "My Tasks" ? "Your workspace" : "Task Management"}
          </p>
          <h1 className="mt-0.5 text-2xl sm:text-3xl font-semibold text-foreground">
            {title}
          </h1>
          <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
            {title === "My Tasks" ? "Your assignments, deadlines and progress in one place." : "Track assignments and keep studio work moving."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {/* View Mode Toggle */}
          <div className="flex items-center rounded-xl border border-border bg-card p-1 shadow-2xs">
            <button
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === "list"
                  ? "bg-strong text-on-strong"
                  : "text-secondary-foreground hover:bg-muted"
              }`}
            >
              <List size={14} />
              List
            </button>
            <button
              aria-pressed={viewMode === "board"}
              onClick={() => setViewMode("board")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === "board"
                  ? "bg-strong text-on-strong"
                  : "text-secondary-foreground hover:bg-muted"
              }`}
            >
              <Columns3 size={14} />
              Board
            </button>
          </div>

          {/* Create Task Button */}
          {userCanEdit && (
            <button
              onClick={() => {
                setTaskProjectSearch("");
                setTaskAssigneeSearch("");
                setCreating(true);
              }}
              className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-on-strong shadow-xs hover:bg-red-strong transition cursor-pointer"
            >
              <Plus size={16} />
              New Task
            </button>
          )}
        </div>
      </div>

      <section className="studio-panel task-filter-panel" aria-label="Task filters">
        <div className="task-primary-filters">
          {/* Search */}
          <div className="relative w-full sm:w-56 sm:flex-none">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              aria-label="Search tasks"
              placeholder="Search tasks or projects…"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
            />
          </div>

          {onTeamChange && <label className="task-team-filter">
            <span className="sr-only">Department team</span>
            <select aria-label="Filter tasks by department team" value={selectedTeamId}
              onChange={event => { onTeamChange(event.target.value); setSelectedPersonId("all"); setPage(1); }}
              className="h-11 max-w-full rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground">
              <option value="all">{role === "Admin" ? "All department teams" : "My department teams"}</option>
              {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </label>}
          <button type="button" className="studio-button" aria-expanded={filtersOpen} aria-controls="task-extra-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
            More filters{(focus !== "active" || selectedPersonId !== "all" || urgency !== "all" || sort !== "deadline") ? " (active)" : ""}
          </button>
        </div>
        {onTeamChange && isManagerRole && title !== "My Tasks" && selectedTeamId !== "all" && (
          <div className="task-team-members" role="group" aria-label="Filter tasks by team member">
            <span className="task-team-members__label">Team members</span>
            <div className="task-team-members__options">
              <button
                type="button"
                aria-pressed={selectedPersonId === "all"}
                onClick={() => { setSelectedPersonId("all"); setPage(1); }}
              >
                All members
              </button>
              {teamScope.teamPeople.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  aria-pressed={selectedPersonId === person.id}
                  onClick={() => {
                    setSelectedPersonId(selectedPersonId === person.id ? "all" : person.id);
                    setPage(1);
                  }}
                >
                  {person.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="task-status-tabs" role="group" aria-label="Filter tasks by status">
          {([
            ["any", "All", scopedTasks.length],
            ["all", "Active", scopedTasks.filter(t => !isCompletedTask(t)).length],
            ["open", "Open", scopedTasks.filter(t => t.state === "Open").length],
            ["in_progress", "In Progress", scopedTasks.filter(t => t.state === "In Progress").length],
            ["in_review", "Review / Revision", scopedTasks.filter(t => ["In Review", "In Revision"].includes(t.state)).length],
            ["completed", "Finished", scopedTasks.filter(isCompletedTask).length],
          ] as const).map(([key, label, count]) => <button key={key} type="button"
            aria-pressed={taskStatusFilter === key} onClick={() => { setTaskStatusFilter(key); if (key === "completed" || key === "any") { setFocus("active"); setUrgency("all"); } setPage(1); }}>
            {label}<span>{count}</span>
          </button>)}
        </div>
        <div className="task-secondary-filters">
          <span className="studio-meta" aria-live="polite">{visibleTasks.length} matching {visibleTasks.length === 1 ? "task" : "tasks"}</span>
          {(searchQuery || selectedTeamId !== "all" || focus !== "active" || selectedPersonId !== "all" || urgency !== "all" || taskStatusFilter !== "all" || sort !== "deadline") && <button type="button" className="studio-button" onClick={resetFilters}>Clear filters</button>}
        </div>
        {focus !== "active" && <div className="task-secondary-filters"><span className="studio-meta">{TASK_FOCUS_LABELS[focus]}</span><button type="button" className="studio-button" onClick={() => { setFocus("active"); setPage(1); }}>Clear work queue</button></div>}
        <div id="task-extra-filters" className="task-extra-filters" hidden={!filtersOpen}>
          <select aria-label="Filter work queue" value={focus} onChange={event => { setFocus(event.target.value as TaskFocus); setTaskStatusFilter("all"); setPage(1); }}>
            {Object.entries(TASK_FOCUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="Filter task deadlines" value={urgency} onChange={e => { setUrgency(e.target.value); setPage(1); }}>
            <option value="all">All deadlines</option><option value="overdue">Overdue</option><option value="soon">Due in 7 days</option>
          </select>
          <select aria-label="Sort tasks" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}>
            <option value="deadline">Deadline first</option><option value="name">Task name</option>
          </select>
        </div>
      </section>

      </>}
      {/* Main View: List or Board */}
      {viewMode === "list" ? (
        <div className={detailOnly ? "grid grid-cols-1 gap-3" : "task-list"}>
          {visibleTasks.length === 0 ? (
            <div className="col-span-full grid place-items-center rounded-2xl border border-dashed border-border bg-card p-12 text-center">
              <Layers className="h-10 w-10 text-muted-foreground mb-3" />
              <h3 className="text-sm font-semibold text-foreground">
                No tasks found
              </h3>
              <p className="mt-1 text-xs text-muted-foreground max-w-sm">
                {searchQuery || selectedTeamId !== "all" || focus !== "active" || selectedPersonId !== "all" || urgency !== "all" || taskStatusFilter !== "all" ? "Try another search or reset the filters." : "New assignments will appear here when work is assigned to you."}
              </p>
              {(searchQuery || selectedTeamId !== "all" || focus !== "active" || selectedPersonId !== "all" || urgency !== "all" || taskStatusFilter !== "all") && <button className="studio-button mt-4" onClick={resetFilters}>Reset filters</button>}
            </div>
          ) : (
            pageTasks.map((task) => (!detailOnly && onOpenTask ?
              <div className="task-list-entry" key={task.id}>
                <button type="button" className="task-list-row" onClick={() => onOpenTask(task)} aria-label={`Open ${task.title}`}>
                  <div className="task-list-title"><strong>{task.title}</strong><span>{task.project || "General work"}</span></div>
                  <div className="task-list-owner"><PersonIdentity name={task.owner} /></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={task.state} task />
                    <PriorityBadge priority={task.priority} />
                  </div>
                  <span className={`task-list-deadline ${task.due_at && new Date(task.due_at).getTime() < now && !isCompletedTask(task) ? "text-red" : "text-muted-foreground"}`}>
                    <Clock size={14}/>{task.due_at ? new Date(task.due_at).toLocaleDateString([], { month: "short", day: "numeric" }) : "No deadline"}
                  </span>
                </button>
                {userCanEdit && <button
                  type="button"
                  className="task-edit-button"
                  aria-label={`Edit ${task.title}`}
                  onClick={() => startEditingTask(task)}
                ><Pencil size={15} />Edit</button>}
              </div> : <TaskCard
                key={task.id}
                t={task}
                onOpen={onOpenTask ? () => onOpenTask(task) : undefined}
                onEdit={userCanEdit ? () => startEditingTask(task) : undefined}
                people={people}
                updateTask={updateTask}
                assignTask={updateAssignee}
                deleteTask={deleteTask}
                editable={userCanEdit}
                statusEditable={role !== "Team Member"}
                canLogWork={canMemberLogWork(task)}
                workSubmitting={submitting}
                onLogWork={() => startProgressLog(task)}
                onDone={() => handleQuickCompleteTask(task)}
                deadlineEditor={role === "Admin" ? <TaskDeadlineEditor task={task} role={role} notify={notify} onRefresh={refresh} /> : undefined}
                onDragStart={() => {}}
              />
            ))
          )}
        </div>
      ) : (
        /* Board View (Kanban) */
        <div
          role="region"
          aria-label="Task board"
          tabIndex={0}
          className="flex snap-x snap-proximity gap-4 overflow-x-auto pb-4"
        >
          {taskBoardColumns.map((col) => {
            const colTasks = visibleTasks.filter((t) =>
              col.states.some((s) => s.toLowerCase() === t.state.toLowerCase()),
            );

            return (
              <div
                key={col.label}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const taskId = e.dataTransfer.getData("text/plain");
                  if (taskId) {
                    updateTask(taskId, col.states[0]);
                  }
                }}
                className={`flex w-[min(18rem,85vw)] min-w-0 shrink-0 snap-start flex-col rounded-2xl border border-border bg-subtle p-3 border-t-2 ${col.color} min-h-[280px]`}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    {col.label}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${col.badge}`}
                  >
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-2.5 flex-1">
                  {colTasks.map((task) => (
                    <div
                      key={task.id}
                      draggable={isManagerRole}
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/plain", String(task.id))
                      }
                      className="group relative rounded-xl border border-border bg-card p-3.5 shadow-2xs hover:shadow-md transition cursor-grab active:cursor-grabbing"
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate max-w-[140px]">
                          {task.project || "General"}
                        </span>
                        {task.due && (
                          <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                            <Clock size={10} />
                            {task.due}
                          </span>
                        )}
                      </div>

                      <h4 className="text-base font-semibold text-foreground break-words">
                        {onOpenTask ? <button type="button" className="text-left hover:text-red" aria-label={`Open ${task.title} in ${task.project || "General work"}`} onClick={() => onOpenTask(task)}>{task.title}</button> : task.title}
                      </h4>
                      {userCanEdit && <button
                        type="button"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-secondary-foreground hover:bg-subtle"
                        aria-label={`Edit ${task.title}`}
                        onClick={() => startEditingTask(task)}
                      ><Pencil size={13} />Edit task</button>}

                      <div className="mt-3 flex flex-col items-start gap-3 border-t border-border pt-3">
                        <PersonIdentity name={task.owner} />

                        {/* Status selector */}
                        {isManagerRole && !onOpenTask ? (
                          <select
                            aria-label={`Status for ${task.title}`}
                            value={task.state}
                            onChange={(e) =>
                              updateTask(task.id, e.target.value)
                            }
                            className="h-6 rounded-md border border-border bg-subtle px-1.5 text-xs font-semibold text-foreground outline-none cursor-pointer"
                          >
                            <option value="Open">Open</option>
                            <option value="In Progress">In Progress</option>
                            <option value="In Review">In Review</option>
                            <option value="In Revision">In Revision</option>
                            <option value="Completed">Completed</option>
                          </select>
                        ) : (
                          <StatusBadge status={task.state} task />
                        )}
                      </div>

                      {role === "Admin" && !onOpenTask && <TaskDeadlineEditor task={task} role={role} notify={notify} onRefresh={refresh} />}
                      {!onOpenTask && canMemberLogWork(task) && (
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleQuickCompleteTask(task)}
                            disabled={submitting}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-green-border px-2 py-1.5 text-xs font-semibold text-green hover:bg-green-soft disabled:opacity-50"
                          >
                            <CheckCircle2 size={12} />
                            Submit for review
                          </button>
                          <button
                            type="button"
                            onClick={() => startProgressLog(task)}
                            disabled={submitting}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-strong px-2 py-1.5 text-xs font-semibold text-on-strong hover:bg-strong-hover disabled:opacity-50"
                          >
                            <FileText size={12} />
                            Log Work
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {colTasks.length === 0 && (
                    <div className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-border text-center">
                      <p className="text-xs font-semibold text-muted-foreground">
                        No tasks
                      </p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!detailOnly && viewMode === "list" && visibleTasks.length > 0 && <nav className="task-pagination" aria-label="Task pagination">
        <span className="studio-meta">Showing {(currentPage - 1) * 12 + 1}–{Math.min(currentPage * 12, visibleTasks.length)} of {visibleTasks.length} tasks</span>
        <div><button className="studio-button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span className="studio-meta">{currentPage} / {pageCount}</span>
        <button className="studio-button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>
      </nav>}
      {/* Create Task Modal */}
      {creating && (
        <Modal title="Create new task" onClose={() => setCreating(false)}>
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-foreground">
              Create New Task
            </h2>
            <p className="mt-1 text-xs font-medium text-muted-foreground">
              Add a new task and optionally link it to a project.
            </p>

            <form onSubmit={handleCreateTask} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Design homepage wireframe"
                  value={taskForm.title}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, title: e.target.value })
                  }
                  className="w-full rounded-xl border border-border p-2.5 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Project (optional)
                </label>
                <input
                  type="search"
                  aria-label="Search active projects"
                  placeholder="Search active projects..."
                  value={taskProjectSearch}
                  onChange={(e) => setTaskProjectSearch(e.target.value)}
                  className="mb-2 w-full rounded-xl border border-border bg-card p-2.5 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                />
                <select
                  aria-label="Project"
                  value={taskForm.projectId}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, projectId: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-card p-2.5 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                >
                  <option value="">No project (General work)</option>
                  {taskProjectOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {!taskProjectOptions.length && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    No active projects match this search.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Assignee
                </label>
                <input
                  type="search"
                  aria-label="Search assignees"
                  placeholder="Search people..."
                  value={taskAssigneeSearch}
                  onChange={(e) => setTaskAssigneeSearch(e.target.value)}
                  className="mb-2 w-full rounded-xl border border-border bg-card p-2.5 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                />
                <select
                  aria-label="Assignee"
                  value={taskForm.assigneeId}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, assigneeId: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-card p-2.5 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                >
                  <option value="">Unassigned</option>
                  {taskAssigneeOptions.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name} ({person.role})
                    </option>
                  ))}
                </select>
                {!taskAssigneeOptions.length && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    No people match this search.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Deadline
                </label>
                <input
                  type="date"
                  value={taskForm.deadline}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, deadline: e.target.value })
                  }
                  className="w-full rounded-xl border border-border p-2.5 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                />
              </div>

              <div className="mt-6 flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-secondary-foreground hover:bg-muted transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-on-strong shadow-xs hover:bg-red-strong transition cursor-pointer"
                >
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {editingTask && (
        <Modal title="Edit task" onClose={() => { if (!savingTaskEdit) setEditingTask(null); }}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <div className="mb-4 border-b border-border pb-3">
              <h2 className="text-lg font-semibold text-foreground">Edit Task</h2>
              <p className="mt-1 text-xs text-muted-foreground">Update the task details, assignment, or project.</p>
            </div>
            <form onSubmit={handleEditTask} className="space-y-4">
              <label className="block text-xs font-semibold text-foreground">
                Task Title *
                <input
                  type="text"
                  required
                  value={editTaskForm.title}
                  onChange={(event) => setEditTaskForm({ ...editTaskForm, title: event.target.value })}
                  className="mt-1.5 h-11 w-full rounded-xl border border-border px-3 text-sm font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                />
              </label>
              <label className="block text-xs font-semibold text-foreground">
                Description
                <textarea
                  rows={3}
                  value={editTaskForm.description}
                  onChange={(event) => setEditTaskForm({ ...editTaskForm, description: event.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border p-3 text-sm font-medium text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-foreground">
                  Project
                  <input
                    type="search"
                    aria-label="Search projects"
                    placeholder="Search active projects..."
                    value={editProjectSearch}
                    onChange={(event) => setEditProjectSearch(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                  />
                  <select
                    aria-label="Project"
                    value={editTaskForm.projectId}
                    onChange={(event) => setEditTaskForm({ ...editTaskForm, projectId: event.target.value })}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground"
                  >
                    <option value="">No project (General work)</option>
                    {editProjectOptions.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                        {!isActiveProject(project) ? " (Inactive)" : ""}
                      </option>
                    ))}
                  </select>
                  {!editProjectOptions.length && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      No projects match this search.
                    </p>
                  )}
                </label>
                <label className="block text-xs font-semibold text-foreground">
                  Assignee
                  <input
                    type="search"
                    aria-label="Search assignees"
                    placeholder="Search people..."
                    value={editAssigneeSearch}
                    onChange={(event) => setEditAssigneeSearch(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                  />
                  <select
                    aria-label="Assignee"
                    value={editTaskForm.assigneeId}
                    onChange={(event) => setEditTaskForm({ ...editTaskForm, assigneeId: event.target.value })}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground"
                  >
                    <option value="">Unassigned</option>
                    {editAssigneeOptions.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                  </select>
                  {!editAssigneeOptions.length && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      No people match this search.
                    </p>
                  )}
                </label>
                <label className="block text-xs font-semibold text-foreground">
                  Priority
                  <select
                    value={editTaskForm.priority}
                    onChange={(event) => setEditTaskForm({ ...editTaskForm, priority: event.target.value })}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground"
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-foreground">
                  Status
                  <select
                    value={editTaskForm.status}
                    onChange={(event) => setEditTaskForm({ ...editTaskForm, status: event.target.value })}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="in_review">In Review</option>
                    <option value="in_revision">In Revision</option>
                    <option value="completed">Completed</option>
                    <option value="closed">Closed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-foreground">
                  Deadline
                  <input
                    type="date"
                    value={editTaskForm.deadline}
                    onChange={(event) => setEditTaskForm({ ...editTaskForm, deadline: event.target.value })}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border px-3 text-sm font-semibold text-foreground"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button type="button" disabled={savingTaskEdit} className="studio-button" onClick={() => setEditingTask(null)}>Cancel</button>
                <button type="submit" disabled={savingTaskEdit} className="studio-button studio-button--primary">
                  {savingTaskEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {loggingProgressTask && (
        <Modal
          title="Log task progress"
          onClose={() => setLoggingProgressTask(null)}
        >
          <div className="w-full max-w-lg rounded-3xl bg-card p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-red">
                  {loggingProgressTask.project}
                </p>
                <h2 className="mt-0.5 text-xl font-semibold text-foreground">
                  Log Progress: {loggingProgressTask.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLoggingProgressTask(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                aria-label="Close progress log"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitProgress} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Task Status Update
                  <select
                    value={progressForm.taskState}
                    onChange={(event) =>
                      setProgressForm({
                        ...progressForm,
                        taskState: event.target.value,
                      })
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground"
                  >
                    <option value="In Progress">In Progress</option>
                    <option value="In Review">Submit for Review</option>
                    <option value="In Revision">In Revision</option>
                    <option value="Completed">Completed</option>
                  </select>
                </label>
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Hours Worked Today
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="24"
                    value={progressForm.hoursSpent}
                    onChange={(event) =>
                      setProgressForm({
                        ...progressForm,
                        hoursSpent: event.target.value,
                      })
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-border px-3.5 text-xs font-semibold text-foreground"
                  />
                </label>
              </div>

              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Completion: {progressForm.completionPct}%
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={progressForm.completionPct}
                  onChange={(event) =>
                    setProgressForm({
                      ...progressForm,
                      completionPct: Number.parseInt(event.target.value, 10),
                    })
                  }
                  className="mt-2 h-2 w-full accent-primary"
                />
              </label>

              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Work Accomplished Notes *
                <textarea
                  required
                  rows={3}
                  value={progressForm.notes}
                  onChange={(event) =>
                    setProgressForm({
                      ...progressForm,
                      notes: event.target.value,
                    })
                  }
                  className="mt-1.5 w-full rounded-xl border border-border p-3 text-xs font-semibold text-foreground"
                />
              </label>

              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Blockers / Help Needed (Optional)
                <input
                  value={progressForm.blocker}
                  onChange={(event) =>
                    setProgressForm({
                      ...progressForm,
                      blocker: event.target.value,
                    })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border px-3.5 text-xs font-semibold text-foreground"
                />
              </label>

              <div className="flex justify-end gap-3 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setLoggingProgressTask(null)}
                  className="h-10 rounded-xl border border-border px-4 text-xs font-semibold text-foreground"
                >
                  Cancel
                </button>
                <button
                  disabled={submitting || !progressForm.notes.trim()}
                  className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-on-strong disabled:opacity-50"
                >
                  <Send size={14} />
                  {submitting ? "Saving..." : "Save Progress Log"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
