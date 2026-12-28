import { StatusBadge } from "@/components/ui/status-badge";
import { PriorityBadge } from "@/components/ui/priority-badge";
import { PersonIdentity } from "@/components/ui/person-identity";
import { Modal } from "@/components/ui/modal";
import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  FileText,
  Layers,
  Plus,
  Search,
  Clock,
  Send,
  X,
  Pencil,
} from "lucide-react";
import { matchesTaskFocus, TASK_FOCUS_LABELS, type TaskFocus } from "@/lib/task-focus";
import { scopeWorkspaceToTeam } from "@/lib/team-scope";
import { teamRank, teamShortName, teamTone } from "@/lib/discipline";
import { canReviewTask } from "@/lib/workflow";
import { isActiveProject } from "@/components/dashboard/data";
import { TaskDeadlineEditor } from "@/components/tasks/task-deadline-editor";
import { TaskCard } from "@/components/task-card";
import { PromptToTaskBar } from "@/components/tasks/prompt-to-task-bar";
import { PersonalTasksView } from "@/components/views/personal-tasks-view";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type { Project, Role, Task, User, Team, TeamMember } from "@/lib/types";
import { canEdit, syncProjectStatusOnTaskAssignment, updateTaskWithFallback } from "@/lib/utils";
import { supabase } from "@/lib/supabase";

import { localDateInput } from "@/lib/local-date";
import { useQueueField } from "@/hooks/use-workspace-view";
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
  const teamScope = scopeWorkspaceToTeam(teams.find(team => team.id === selectedTeamId), teamMembers, allTasks, projects, people, teams);
  const activeProjects = projects.filter(isActiveProject);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(timer); }, []);
  const [focus, setFocus] = useQueueField<TaskFocus>("Tasks","focus",initialFocus);
  const tasks = teamScope.tasks;
  const [searchQuery, setSearchQuery] = useQueueField("Tasks","search",initialSearch);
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
  const [taskStatusFilter, setTaskStatusFilter] = useQueueField<
    "all" | "any" | "open" | "in_progress" | "in_review" | "in_revision" | "completed"
  >("Tasks","status","all");
  const [urgency, setUrgency] = useState("all");
  const [sort, setSort] = useState("deadline");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);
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
  const editAssigneeOptions = people.filter((person) =>
    `${person.name} ${person.role}`.toLowerCase().includes(editAssigneeSearch.trim().toLowerCase()),
  ).sort((a, b) => a.name.localeCompare(b.name));

  const userCanEdit = canEdit(role);
  const isManagerRole = role !== "Team Member";
  const manage = (task:Task) => role==="Admin" || (role==="Operations Lead" && !!task.project_id) || (role==="Project Leader" && projects.some(p=>p.id===task.project_id && p.leader_id===profileId));
  // Team lead of the task's project: may complete tasks there directly, including his own.
  const leadsProject = (task:Task) => (role==="Project Leader" || role==="Operations Lead") && projects.some(p=>p.id===task.project_id && p.leader_id===profileId);
  const completedTaskStates = ["Completed", "Closed", "Cancelled"];

  const isCompletedTask = (task: Task) =>
    completedTaskStates.includes(task.state);

  const canMemberLogWork = (task: Task) =>
    role !== "Admin" &&
    task.assignee_id === profileId &&
    !["In Review", "Completed", "Closed", "Cancelled"].includes(task.state);

  const startProgressLog = (task: Task) => {
    setLoggingProgressTask(task);
    setProgressForm({
      notes: "",
      completionPct: task.completion_percentage ?? 25,
      hoursSpent: "4",
      blocker: task.blocked_reason ?? "",
      taskState: "In Progress",
    });
  };

  const memberTaskSet = tasks.filter(
    (task) =>
      task.assignee_id === profileId,
  );

  const personTaskSet =
    (selectedPersonId === "all" || !teamScope.people.some(person => person.id === selectedPersonId))
      ? tasks
      : tasks.filter(
          (task) =>
            task.assignee_id === selectedPersonId,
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
        return task.state === "In Review";
      case "in_revision":
        return task.state === "In Revision";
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
    if (role !== "Admin" && !taskForm.projectId && taskForm.assigneeId !== profileId) return notify("Choose a project to assign team work, or select yourself for a personal task.");
    {
      const initialStatus = taskForm.assigneeId ? "in_progress" : "open";
      const { error } = await supabase.from("tasks").insert([
        {
          title: taskForm.title.trim(),
          project_id: taskForm.projectId || null,
          assignee_id: taskForm.assigneeId || null,
          created_by: profileId || null,
          due_at: taskForm.deadline
            ? new Date(taskForm.deadline+"T17:00:00").toISOString()
            : null,
          status: initialStatus,
        },
      ]);

      if (error) return notify(`Error creating task: ${error.message}`);

      if (taskForm.assigneeId && taskForm.projectId) {
        await syncProjectStatusOnTaskAssignment(
          supabase,
          taskForm.projectId,
          taskForm.assigneeId,
        );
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
    if (!editingTask || !manage(editingTask)) return;
    if (!editTaskForm.title.trim()) return notify("Please enter a task title");
    if (!supabase) return notify("Database connection is unavailable.");

    setSavingTaskEdit(true);
    const dateChanged = editTaskForm.deadline !== localDateInput(editingTask.due_at);
    const dueAt = editTaskForm.deadline
      ? new Date(`${editTaskForm.deadline}T17:00:00`).toISOString()
      : null;
    let reminderAt = null;
    if (editTaskForm.deadline && editingTask.reminder_at) {
      reminderAt = new Date(`${editTaskForm.deadline}T17:00:00`);
      if (new Date(editingTask.reminder_at).getHours() === 9) {
        reminderAt.setHours(9, 0, 0, 0);
      } else {
        reminderAt.setHours(16, 0, 0, 0);
      }
    }
    const nextStatus =
      editTaskForm.assigneeId !== editingTask.assignee_id && editTaskForm.assigneeId && editTaskForm.status === "open"
        ? "in_progress"
        : editTaskForm.status;

    const { error } = await supabase.from("tasks").update({
      title: editTaskForm.title.trim(),
      description: editTaskForm.description.trim() || null,
      project_id: editTaskForm.projectId || null,
      assignee_id: editTaskForm.assigneeId || null,
      priority: editTaskForm.priority,
      status: nextStatus,
      ...(dateChanged ? {
      due_at: dueAt,
      my_tasks_bucket: !editTaskForm.deadline
        ? "later"
        : editTaskForm.deadline <= localDateInput(new Date().toISOString())
          ? "today"
          : "upcoming",
      reminder_at: reminderAt?.toISOString() ?? null,
      } : {}),
      updated_at: new Date().toISOString(),
    }).eq("id", editingTask.id).select("id").single();

    if (error) {
      setSavingTaskEdit(false);
      return notify(`Could not update task: ${error.message}`);
    }

    if (editTaskForm.assigneeId && editTaskForm.projectId && (editTaskForm.assigneeId !== editingTask.assignee_id || editTaskForm.projectId !== editingTask.project_id)) {
      await syncProjectStatusOnTaskAssignment(
        supabase,
        editTaskForm.projectId,
        editTaskForm.assigneeId,
      );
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
    if (!task || !manage(task)) return;

    const shouldAdvanceTask =
      Boolean(assigneeId) &&
      (task.state?.toLowerCase() === "open" || task.status?.toLowerCase() === "open");

    const updates: Record<string, unknown> = {
      assignee_id: assigneeId || null,
      updated_at: new Date().toISOString(),
    };
    if (shouldAdvanceTask) {
      updates.status = "in_progress";
    }

    const { error } = await supabase
      .from("tasks")
      .update(updates)
      .eq("id", taskId).select("id").single();

    if (error) return notify(error.message);

    if (assigneeId && task.project_id) {
      await syncProjectStatusOnTaskAssignment(
        supabase,
        task.project_id,
        assigneeId,
      );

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
      !manage(task) ||
      !window.confirm(`Delete task "${task.title}"?`)
    )
      return;

    const { error } = await supabase.from("tasks").delete().eq("id", task.id).select("id").single();
    if (error) return notify(error.message);
    notify("Task deleted");
    refresh();
  };

  const handleQuickCompleteTask = async (task: Task) => {
    if (!supabase || !canMemberLogWork(task)) return;

    setSubmitting(true);
    const { error } = await updateTaskWithFallback(supabase, task.id, {
      completion_percentage: 100,
      status: task.project_id && !leadsProject(task)?"in_review":"completed",
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    setSubmitting(false);

    if (error) {
      notify(`Could not update the task: ${error.message}`);
      return;
    }

    notify(task.project_id && !leadsProject(task)?"Task sent to review":"Task completed");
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
    const {error}=await supabase.rpc("log_task_progress",{
      tid:loggingProgressTask.id,pct:progressForm.completionPct,hours:parseFloat(progressForm.hoursSpent)||0,
      details:progressForm.notes.trim(),obstacle:progressForm.blocker.trim(),
      submit_review:progressForm.taskState==="In Review",expected_at:loggingProgressTask.updated_at
    });
    setSubmitting(false);
    if(error)return notify("Could not save progress: "+error.message);

    setLoggingProgressTask(null);
    setProgressForm({
      notes: "",
      completionPct: 50,
      hoursSpent: "4",
      blocker: "",
      taskState: "In Progress",
    });
    notify("Daily progress log recorded successfully!");
    refresh();
  };

  if (title === "My Tasks" && !detailOnly) {
    return (
      <PersonalTasksView
        tasks={tasks}
        projects={projects}
        people={people}
        profileId={profileId}
        role={role}
        notify={notify}
        onRefresh={refresh}
        onOpenTask={onOpenTask}
        updateTask={updateTask}
        onSubmitProjectTask={handleQuickCompleteTask}
        initialFocus={focus}
      />
    );
  }

  return (
    <div className="task-workspace space-y-6">
      {!detailOnly && <>
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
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
          {/* Create Task Button */}
          {userCanEdit && (
            <button
              onClick={() => {
                setCreating(true);
              }}
              className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary-hover transition cursor-pointer"
            >
              <Plus size={16} />
              New Task
            </button>
          )}
        </div>
      </div>

      {userCanEdit && (
        <PromptToTaskBar
          projects={projects}
          users={people}
          currentUserId={profileId}
          currentUserName="You"
          currentUserRole={role}
          notify={notify}
          onTaskCreated={() => onRefresh?.()}
          className="mb-4"
        />
      )}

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
              placeholder="Search tasks…"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-xs font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
            />
          </div>

          {onTeamChange && teams.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Department">
              {[{ id: "all", name: "All" }, ...[...teams].sort((a, b) => teamRank(a.name) - teamRank(b.name))].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={selectedTeamId === t.id}
                  onClick={() => { onTeamChange(t.id); setSelectedPersonId("all"); setPage(1); }}
                  className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    selectedTeamId === t.id
                      ? t.id === "all" ? "border-primary bg-primary/15 text-primary" : teamTone(t.name)
                      : "border-border text-muted-foreground hover:bg-hover"
                  }`}
                >
                  {t.id === "all" ? "All departments" : teamShortName(t.name)}
                </button>
              ))}
            </div>
          )}
          {onTeamChange && <label className="task-team-filter sr-only">
            <span className="sr-only">Department team</span>
            <select aria-label="Filter tasks by department team" value={selectedTeamId}
              onChange={event => { onTeamChange(event.target.value); setSelectedPersonId("all"); setPage(1); }}
              className="h-11 max-w-full rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground">
              <option value="all">{role === "Admin" || role==="Operations Lead" ? "All department teams" : "My department teams"}</option>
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
            ["in_review", "In Review", scopedTasks.filter(t => t.state === "In Review").length],
            ["in_revision", "Changes Requested", scopedTasks.filter(t => t.state === "In Revision").length],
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
      {/* Main View: Minimalist List */}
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
                <div className="task-list-title">
                  <strong>{task.title}</strong>
                  <span>{task.project || "General work"}</span>
                </div>
                <div className="task-list-owner">
                  <PersonIdentity name={task.owner} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={task.state} task />
                  <PriorityBadge priority={task.priority} />
                </div>
                <div className="task-list-progress-cell flex flex-col justify-center min-w-[90px]">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground mb-1">
                    <span>{task.completion_percentage ?? 0}%</span>
                    {task.blocked_reason && <span className="text-amber-500 text-[10px]" title={task.blocked_reason}>Blocked</span>}
                  </div>
                  <div className="w-full bg-subtle rounded-full h-1.5 overflow-hidden border border-border">
                    <div
                      className={`h-full rounded-full origin-left transition-transform duration-300 ${isCompletedTask(task) ? "bg-emerald-500" : (task.completion_percentage ?? 0) > 0 ? "bg-primary" : "bg-transparent"}`}
                      style={{ transform: `scaleX(${Math.min(100, Math.max(0, task.completion_percentage ?? 0))/100})` }}
                    />
                  </div>
                </div>
                <span className={`task-list-deadline ${task.due_at && new Date(task.due_at).getTime() < now && !isCompletedTask(task) ? "text-red" : "text-muted-foreground"}`}>
                  <Clock size={14}/>{task.due_at ? new Date(task.due_at).toLocaleDateString([], { month: "short", day: "numeric" }) : "No deadline"}
                </span>
              </button>
              <div className="task-list-actions">
                {canMemberLogWork(task) && (
                  <button
                    type="button"
                    className="task-action-btn task-progress-btn"
                    onClick={() => startProgressLog(task)}
                    title="Update progress and log work"
                  >
                    <FileText size={13} />
                    <span>Progress</span>
                  </button>
                )}
                {canMemberLogWork(task) && (
                  <button
                    type="button"
                    className="task-action-btn task-submit-btn"
                    onClick={() => handleQuickCompleteTask(task)}
                    disabled={submitting}
                    title="Submit task for review"
                  >
                    <CheckCircle2 size={13} />
                    <span>Submit</span>
                  </button>
                )}
                {manage(task) && <button
                  type="button"
                  className="task-edit-button"
                  aria-label={`Edit ${task.title}`}
                  onClick={() => startEditingTask(task)}
                ><Pencil size={15} />Edit</button>}
              </div>
            </div> : <TaskCard
              key={task.id}
              t={task}
              onOpen={onOpenTask ? () => onOpenTask(task) : undefined}
              onEdit={manage(task) ? () => startEditingTask(task) : undefined}
              people={people}
              updateTask={updateTask}
              assignTask={updateAssignee}
              deleteTask={role==="Admin" || projects.some(p=>p.id===task.project_id && p.leader_id===profileId) ? deleteTask : undefined}
              editable={manage(task)}
              statusEditable={manage(task) && (role==="Admin" || task.assignee_id!==profileId || leadsProject(task)) && (!["in_review","in_revision"].includes(task.status) || canReviewTask(role,profileId,task,projects))}
              canLogWork={canMemberLogWork(task)}
              workSubmitting={submitting}
              onLogWork={() => startProgressLog(task)}
              onDone={() => handleQuickCompleteTask(task)}
              deadlineEditor={role === "Admin" || (role==="Operations Lead"&&task.project_id&&task.assignee_id!==profileId) ? <TaskDeadlineEditor task={task} role={role} notify={notify} onRefresh={refresh} /> : undefined}
              onDragStart={() => {}}
            />
          ))
        )}
      </div>

      {!detailOnly && visibleTasks.length > 0 && <nav className="task-pagination" aria-label="Task pagination">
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
                <SearchableSelect
                  ariaLabel="Project"
                  placeholder="Select a project..."
                  resetLabel="No project (General work)"
                  value={taskForm.projectId}
                  onChange={(projectId) =>
                    setTaskForm({ ...taskForm, projectId })
                  }
                  options={activeProjects.map((project) => ({
                    value: project.id,
                    label: project.name,
                    keywords: `${project.code ?? ""} ${project.client ?? ""}`,
                  }))}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Assignee
                </label>
                <SearchableSelect
                  ariaLabel="Assignee"
                  placeholder="Search people..."
                  resetLabel="Unassigned"
                  value={taskForm.assigneeId}
                  onChange={(assigneeId) =>
                    setTaskForm({ ...taskForm, assigneeId })
                  }
                  options={people
                    .toSorted((a, b) => a.name.localeCompare(b.name))
                    .map((person) => ({
                      value: person.id,
                      label: person.name,
                      keywords: person.role,
                    }))}
                />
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
                    aria-label="Search projects" disabled={role!=="Admin"}
                    placeholder="Search active projects..."
                    value={editProjectSearch}
                    onChange={(event) => setEditProjectSearch(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground outline-none focus:border-red focus:ring-4 focus:ring-red-border"
                  />
                  <select
                    aria-label="Project"
                    value={editTaskForm.projectId} disabled={role!=="Admin"}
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
                    value={editTaskForm.status} disabled={(role!=="Admin" && editTaskForm.assigneeId===profileId && !leadsProject(editingTask)) || (["in_review","in_revision"].includes(editingTask.status) && !canReviewTask(role,profileId,editingTask,projects))}
                    onChange={(event) => setEditTaskForm({ ...editTaskForm, status: event.target.value })}
                    className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="in_review">In Review</option>
                    {editingTask.status==="in_revision"&&<option value="in_revision">Changes requested</option>}
                    <option value="completed">Completed</option>
                    <option value="closed">Closed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-foreground">
                  Deadline
                  <input
                    type="date"
                    value={editTaskForm.deadline} disabled={role!=="Admin" && editTaskForm.assigneeId===profileId}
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>Completion: {progressForm.completionPct}%</span>
                  <div className="flex items-center gap-1.5">
                    {[25, 50, 75, 100].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          setProgressForm((prev) => ({
                            ...prev,
                            completionPct: pct,
                            taskState: pct === 100 ? "In Review" : prev.taskState,
                          }));
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                          progressForm.completionPct === pct
                            ? "bg-primary text-primary-foreground"
                            : "bg-subtle text-muted-foreground hover:text-foreground border border-border"
                        }`}
                      >
                        {pct === 100 ? "100% (Done)" : `${pct}%`}
                      </button>
                    ))}
                  </div>
                </div>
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
              </div>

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
