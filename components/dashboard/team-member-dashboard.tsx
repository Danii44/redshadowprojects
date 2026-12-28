"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarCheck,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  MoreHorizontal,
  Bot,
  Sparkles,
  Plus,
  Check,
  Play,
  Trash2,
  Eye,
  CheckCircle,
  Briefcase,
} from "lucide-react";
import type { Project, Role, Task, User, View } from "@/lib/types";
import { StatusBadge } from "@/components/ui/status-badge";
import { PriorityBadge } from "@/components/ui/priority-badge";
import { isActiveProject, isActiveTask, dateLabel } from "@/components/dashboard/data";
import { taskStatus } from "@/lib/task-focus";
import { supabase } from "@/lib/supabase";
import { syncProjectStatusOnTaskAssignment, updateTaskWithFallback } from "@/lib/utils";
import { Modal } from "@/components/ui/modal";
import { PromptToTaskBar } from "@/components/tasks/prompt-to-task-bar";
import { KickoffCard } from "@/components/views/kickoff-checklist";

interface TeamMemberDashboardProps {
  userName: string;
  role: Role;
  profileId: string;
  tasks: Task[];
  projects: Project[];
  people?: User[];
  teamPeople?: User[];
  now: number;
  onOpenTask?: (task: Task) => void;
  onSelectProject?: (projectId: string) => void;
  setView: (view: View) => void;
  notify?: (message: string) => void;
  onRefresh?: () => void;
}

function getTaskProgress(task: Task): number {
  if (task.completion_percentage !== undefined && task.completion_percentage !== null) {
    return task.completion_percentage;
  }
  if (["Completed", "Closed"].includes(task.state)) return 100;
  if (["In Review", "In Revision"].includes(task.state)) return 80;
  if (task.state === "In Progress") return 65;
  return 30;
}

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function TeamMemberDashboard({
  userName,
  role,
  profileId,
  tasks,
  projects,
  people = [],
  now,
  onOpenTask,
  onSelectProject,
  setView,
  notify = () => {},
  onRefresh,
}: TeamMemberDashboardProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => formatDateKey(new Date(now)));
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date(now));
  const [activeTab, setActiveTab] = useState<"all" | "active" | "review" | "completed">("active");

  // New Task Modal State
  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [newTaskForm, setNewTaskForm] = useState({
    title: "",
    projectId: "",
    dueDate: "",
    priority: "Normal" as "Normal" | "High" | "Urgent",
    description: "",
  });
  const [savingTask, setSavingTask] = useState(false);

  // Task 3-dots action menu popover
  const [taskMenuOpenId, setTaskMenuOpenId] = useState<string | null>(null);



  // 1. My tasks: strictly assigned to me, sorted by due date (soonest first)
  const myTasks = useMemo(() => {
    return tasks
      .filter((task) => !profileId || task.assignee_id === profileId)
      .sort((a, b) => {
        const timeA = a.due_at ? new Date(a.due_at).getTime() : Infinity;
        const timeB = b.due_at ? new Date(b.due_at).getTime() : Infinity;
        if (timeA !== timeB) return timeA - timeB;
        return a.title.localeCompare(b.title);
      });
  }, [tasks, profileId]);

  // 2. My Projects: strictly only projects assigned to this user
  const myAssignedProjects = useMemo(() => {
    return projects.filter((project) => {
      if (!profileId) return false;
      const isLeader = project.leader_id === profileId;
      const inProjectMembers = (project.project_members ?? []).some((m) => m.user_id === profileId);
      const inMembers = (project.members ?? []).some((m) => m.user_id === profileId);
      const hasAssignedTask = tasks.some(
        (t) =>
          t.project_id === project.id &&
          (t.assignee_id === profileId || (!t.assignee_id && t.owner === userName)),
      );
      return isLeader || inProjectMembers || inMembers || hasAssignedTask;
    });
  }, [projects, profileId, tasks, userName]);

  // For Admin role only, fallback if testing with zero personal assignments
  const displayProjects = useMemo(() => {
    if (role === "Admin" && myAssignedProjects.length === 0) return projects;
    return myAssignedProjects;
  }, [role, myAssignedProjects, projects]);

  const activeAssignedProjects = useMemo(
    () => displayProjects.filter(isActiveProject),
    [displayProjects],
  );

  // If filtered by search
  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return myTasks.filter((task) => {
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        (task.project && task.project.toLowerCase().includes(q)) ||
        (task.description && task.description.toLowerCase().includes(q))
      );
    });
  }, [myTasks, searchQuery]);

  // Today tasks
  const todayKey = useMemo(() => formatDateKey(new Date(now)), [now]);

  const todayTasks = useMemo(() => {
    const active = filteredTasks.filter(isActiveTask);
    const dueToday = active.filter(
      (task) => task.due_at && formatDateKey(new Date(task.due_at)) === todayKey,
    );
    if (dueToday.length > 0) return dueToday;
    return active.slice(0, 4);
  }, [filteredTasks, todayKey]);

  // Tasks due on selected calendar date
  const selectedDateTasks = useMemo(() => {
    return filteredTasks.filter(
      (task) => task.due_at && formatDateKey(new Date(task.due_at)) === selectedDate,
    );
  }, [filteredTasks, selectedDate]);

  // Real active tasks for Timeline (Zero dummy data)
  const activeTimelineTasks = useMemo(() => {
    return myTasks.filter(isActiveTask).slice(0, 4);
  }, [myTasks]);

  // Overall task completion percentage
  const overallCompletionPct = useMemo(() => {
    if (myTasks.length === 0) return 0;
    const completed = myTasks.filter((t) => ["Completed", "Closed"].includes(t.state)).length;
    return Math.round((completed / myTasks.length) * 100);
  }, [myTasks]);

  // Weekly timeline dates (7 days centered around today)
  const weekDays = useMemo(() => {
    const days: { date: Date; key: string; dayNum: number; isToday: boolean; label: string }[] = [];
    const base = new Date(now);
    const start = new Date(base);
    start.setDate(base.getDate() - 3);

    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = formatDateKey(d);
      days.push({
        date: d,
        key,
        dayNum: d.getDate(),
        isToday: key === todayKey,
        label: d.toLocaleDateString("en-US", { weekday: "narrow" }),
      });
    }
    return days;
  }, [now, todayKey]);

  // Calendar month days calculation
  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: {
      day: number | null;
      key: string;
      isToday: boolean;
      isSelected: boolean;
      hasTasks: boolean;
      hasUrgent: boolean;
      hasCompleted: boolean;
    }[] = [];

    for (let i = 0; i < firstDay; i++) {
      cells.push({
        day: null,
        key: `lead-${i}`,
        isToday: false,
        isSelected: false,
        hasTasks: false,
        hasUrgent: false,
        hasCompleted: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(year, month, d);
      const key = formatDateKey(dateObj);
      const dayTasks = myTasks.filter(
        (t) => t.due_at && formatDateKey(new Date(t.due_at)) === key,
      );
      const hasUrgent = dayTasks.some(
        (t) => (t.priority === "Urgent" || t.priority === "High") && isActiveTask(t),
      );
      const hasCompleted = dayTasks.some((t) => ["Completed", "Closed"].includes(t.state));
      const hasTasks = dayTasks.length > 0;

      cells.push({
        day: d,
        key,
        isToday: key === todayKey,
        isSelected: key === selectedDate,
        hasTasks,
        hasUrgent,
        hasCompleted,
      });
    }

    return cells;
  }, [calendarMonth, myTasks, todayKey, selectedDate]);

  // Open New Task Modal with optional initial date
  const openNewTaskModal = (initialDate?: string) => {
    setNewTaskForm({
      title: "",
      projectId: displayProjects[0]?.id || "",
      dueDate: initialDate || selectedDate || todayKey,
      priority: "Normal",
      description: "",
    });
    setNewTaskModalOpen(true);
  };

  // Submit and create task directly in Supabase
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskForm.title.trim()) {
      notify("Please enter a task title.");
      return;
    }
    if (!supabase) {
      notify("Database connection is unavailable.");
      return;
    }

    setSavingTask(true);
    try {
      const dueAt = newTaskForm.dueDate
        ? new Date(`${newTaskForm.dueDate}T17:00:00`).toISOString()
        : null;

      const payload = {
        title: newTaskForm.title.trim(),
        project_id: newTaskForm.projectId || null,
        assignee_id: profileId,
        created_by: profileId,
        due_at: dueAt,
        priority: newTaskForm.priority.toLowerCase() === "urgent" ? "critical" : newTaskForm.priority.toLowerCase(),
        status: "in_progress",
        description: newTaskForm.description.trim() || null,
      };

      const { error } = await supabase.from("tasks").insert([payload]);
      if (error) {
        notify(`Could not create task: ${error.message}`);
        setSavingTask(false);
        return;
      }

      if (newTaskForm.projectId && profileId) {
        await syncProjectStatusOnTaskAssignment(supabase, newTaskForm.projectId, profileId);
        await supabase.from("project_members").upsert(
          { project_id: newTaskForm.projectId, user_id: profileId },
          { onConflict: "project_id,user_id" },
        );
      }

      notify("New task created and saved to database!");
      setNewTaskModalOpen(false);
      setNewTaskForm({
        title: "",
        projectId: "",
        dueDate: "",
        priority: "Normal",
        description: "",
      });
      onRefresh?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error creating task";
      notify(`Failed to create task: ${msg}`);
    } finally {
      setSavingTask(false);
    }
  };

  // Team lead of the task's project completes directly (no reviewer needed) – Danish, 25 Dec 2026.
  const leadsProject = (task: Task) =>
    (role === "Project Leader" || role === "Operations Lead") && !!task.project_id && projects.some((p) => p.id === task.project_id && p.leader_id === profileId);
  const needsReview = (task: Task) => !!task.project_id && !leadsProject(task);

  // Quick Advance Task Status Toggle
  const handleAdvanceTask = async (task: Task) => {
    if (!supabase) return notify("Database connection is unavailable.");
    if(needsReview(task) && ["In Review","Completed","Closed","Cancelled"].includes(task.state))return notify("This task is with the reviewer.");
    let nextStatus = "in_progress";
    let nextPct = 50;

    if (task.state === "Open") {
      nextStatus = "in_progress";
      nextPct = 50;
    } else if (task.state === "In Progress") {
      nextStatus = needsReview(task)?"in_review":"completed";
      nextPct = 100;
    } else if (["In Review", "In Revision"].includes(task.state)) {
      nextStatus = needsReview(task) ? "in_review" : "completed";
      nextPct = 100;
    } else if (["Completed", "Closed"].includes(task.state)) {
      nextStatus = "in_progress";
      nextPct = 50;
    }

    const { error } = await updateTaskWithFallback(supabase, task.id, {
      status: nextStatus,
      completion_percentage: nextPct,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      notify(`Could not update task: ${error.message}`);
      return;
    }

    notify(`Task updated to ${nextStatus.replace("_", " ")}`);
    onRefresh?.();
  };

  // Set explicit task status from 3-dots menu
  const handleSetTaskStatus = async (
    task: Task,
    status: "in_progress" | "in_review" | "completed",
    pct?: number,
  ) => {
    setTaskMenuOpenId(null);
    if (!supabase) return notify("Database connection is unavailable.");
    if(needsReview(task) && ["In Review","Completed","Closed","Cancelled"].includes(task.state))return notify("This task is with the reviewer.");
    if(needsReview(task) && status==="completed")status="in_review";
    const completion = pct !== undefined ? pct : status === "completed" ? 100 : status === "in_review" ? 85 : 50;
    const { error } = await updateTaskWithFallback(supabase, task.id, {
      status,
      completion_percentage: completion,
      updated_at: new Date().toISOString(),
    });
    if (error) return notify(`Could not update task: ${error.message}`);
    notify(`Task marked as ${status.replace("_", " ")}`);
    onRefresh?.();
  };

  // Delete task with confirmation
  const handleDeleteTask = async (task: Task) => {
    setTaskMenuOpenId(null);
    if (!supabase) return notify("Database connection is unavailable.");
    if (!window.confirm(`Delete task "${task.title}"?`)) return;
    const { error } = await supabase.from("tasks").delete().eq("id", task.id).select("id").single();
    if (error) return notify(`Could not delete task: ${error.message}`);
    notify("Task deleted.");
    onRefresh?.();
  };



  return (
    <div className="flex flex-col gap-6 text-foreground font-sans">
      {/* Top Banner & Search Navigation Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
            Red Shadow Designs · Daily Task Hub
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-1 flex items-center gap-2">
            Start Your Day &amp; Be Productive ✌️
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Welcome back, {userName} · {role}. Focus on what matters today, collaborate with teammates, and hit your milestones.
          </p>
        </div>

        {/* Search Bar + Single Primary Action */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] sm:min-w-[300px]">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Start searching here..."
              className="h-10 w-full rounded-full border border-border bg-card pl-9 pr-9 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Primary + New Task Button */}
          <button
            type="button"
            onClick={() => openNewTaskModal()}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary text-on-strong hover:bg-primary-hover px-4 py-2 text-xs font-bold transition shadow-sm cursor-pointer"
          >
            <Plus size={15} />
            <span>New Task</span>
          </button>

          <button
            type="button"
            onClick={() => setView(role === "Team Member" ? "My Work" : "Daily Work")}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-hover transition shadow-sm cursor-pointer"
          >
            <CalendarCheck size={14} className="text-emerald-500" />
            <span>{role === "Team Member" ? "My Work" : "Daily Work"}</span>
          </button>

          <button
            type="button"
            onClick={() => setView("AI Assistant")}
            className="inline-flex items-center gap-1.5 rounded-full border border-purple-500/30 bg-purple-500/10 px-3.5 py-2 text-xs font-semibold text-purple-400 hover:bg-purple-500/20 transition shadow-sm cursor-pointer"
          >
            <Bot size={14} />
            <span>AI Assistant</span>
          </button>
        </div>
      </div>

      {/* Start checklist: brief, files and requirements confirmed before work starts */}
      <KickoffCard profileId={profileId} projects={projects} tasks={tasks} />

      {/* Main Grid: Left Column (Today Tasks + Task Progress + Task Timeline) | Right Column (Calendar & Schedule) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (8 cols on lg) */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-6 min-w-0">
          {/* 1. Today Tasks Section */}
          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm relative">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500">
                  <CalendarCheck size={20} />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-foreground">Today Tasks</h2>
                  <p className="text-xs text-muted-foreground">
                    {todayTasks.length} active assignments queued for today
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewTaskModal(todayKey)}
                  className="inline-flex items-center gap-1 rounded-xl bg-subtle hover:bg-hover px-3 py-1.5 text-xs font-semibold text-foreground border border-border transition cursor-pointer"
                >
                  <Plus size={14} className="text-primary" />
                  <span>Add Task</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView(role === "Team Member" ? "My Work" : "My Tasks")}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition group cursor-pointer"
                >
                  <span>See All</span>
                  <ChevronRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
                </button>
              </div>
            </div>

            {/* Task Cards Grid */}
            {todayTasks.length === 0 ? (
              <div className="grid place-items-center rounded-2xl border border-dashed border-border p-8 text-center bg-subtle/40">
                <CheckCircle2 size={32} className="text-emerald-500 mb-2" />
                <h3 className="text-sm font-semibold text-foreground">All caught up for today!</h3>
                <p className="text-xs text-muted-foreground mt-1 mb-4">
                  No pending tasks due today. Create a new task or log a daily update.
                </p>
                <button
                  type="button"
                  onClick={() => openNewTaskModal(todayKey)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-on-strong px-4 py-2 text-xs font-semibold hover:bg-primary-hover transition cursor-pointer shadow-xs"
                >
                  <Plus size={15} />
                  <span>Create Your First Task</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {todayTasks.slice(0, 4).map((task) => {
                  const progress = getTaskProgress(task);
                  const projectObj = projects.find((p) => p.name === task.project || p.id === task.project_id);
                  const isMenuOpen = taskMenuOpenId === task.id;

                  return (
                    <div
                      key={task.id}
                      onClick={() => (onOpenTask ? onOpenTask(task) : setView(role === "Team Member" ? "My Work" : "My Tasks"))}
                      className="group relative flex flex-col justify-between rounded-2xl border border-border bg-subtle/50 hover:bg-card hover:border-primary/40 hover:shadow-md transition-all duration-200 p-4 sm:p-5 cursor-pointer text-left"
                    >
                      <div>
                        {/* Top row: Project badge, Quick Complete & 3-dots */}
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="inline-block max-w-[150px] truncate text-xs font-medium px-2.5 py-0.5 rounded-full bg-card border border-border text-muted-foreground">
                            {task.project || "General"}
                          </span>

                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            {/* Quick Advance / Check Button */}
                            <button
                              type="button"
                              onClick={() => handleAdvanceTask(task)}
                              title={
                                task.state === "Open"
                                  ? "Start task (In Progress)"
                                  : task.state === "In Progress"
                                  ? "Submit for Review"
                                  : task.project_id ? "Review status" : "Mark Completed"
                              }
                              className={`rounded-lg p-1.5 transition cursor-pointer ${
                                ["Completed", "Closed"].includes(task.state)
                                  ? "bg-emerald-500 text-white"
                                  : "bg-card border border-border text-muted-foreground hover:text-emerald-500 hover:border-emerald-500/50"
                              }`}
                            >
                              <Check size={13} strokeWidth={2.5} />
                            </button>

                            {/* 3-dots Menu Button */}
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setTaskMenuOpenId(isMenuOpen ? null : task.id)}
                                className="rounded-lg p-1 text-muted-foreground hover:text-foreground hover:bg-card transition cursor-pointer"
                                title="Task options"
                              >
                                <MoreHorizontal size={15} />
                              </button>

                              {/* Interactive Dropdown Menu */}
                              {isMenuOpen && (
                                <div className="absolute right-0 top-full mt-1.5 w-48 z-30 rounded-xl border border-border bg-card p-1.5 shadow-xl text-xs font-medium">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTaskMenuOpenId(null);
                                      if (onOpenTask) {
                                        onOpenTask(task);
                                      } else {
                                        setView(role === "Team Member" ? "My Work" : "My Tasks");
                                      }
                                    }}
                                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-foreground hover:bg-subtle transition text-left cursor-pointer"
                                  >
                                    <Eye size={13} className="text-muted-foreground" />
                                    <span>View Details</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSetTaskStatus(task, "in_progress", 50)}
                                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-foreground hover:bg-subtle transition text-left cursor-pointer"
                                  >
                                    <Play size={13} className="text-blue" />
                                    <span>Set In Progress</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSetTaskStatus(task, "in_review", 85)}
                                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-foreground hover:bg-subtle transition text-left cursor-pointer"
                                  >
                                    <CheckCircle size={13} className="text-amber" />
                                    <span>Submit for Review</span>
                                  </button>
                                  {!task.project_id&&<button
                                    type="button"
                                    onClick={() => handleSetTaskStatus(task, "completed", 100)}
                                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-emerald-600 dark:text-emerald-400 hover:bg-subtle transition text-left cursor-pointer"
                                  >
                                    <CheckCircle size={13} className="text-emerald-500" />
                                    <span>Mark Completed</span>
                                  </button>}
                                  <div className="my-1 border-t border-border" />
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTask(task)}
                                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-red hover:bg-red/10 transition text-left cursor-pointer"
                                  >
                                    <Trash2 size={13} />
                                    <span>Delete Task</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Title */}
                        <h3 className="text-sm sm:text-base font-bold text-foreground group-hover:text-primary transition line-clamp-1">
                          {task.title}
                        </h3>

                        {/* Description snippet */}
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-1.5 leading-relaxed">
                          {task.description || "Move this task forward and update progress for your team."}
                        </p>
                      </div>

                      {/* Bottom row: Collaborators & Progress bar */}
                      <div className="mt-4 pt-3 border-t border-border/60">
                        <div className="flex items-center justify-between mb-2">
                          {/* Avatars */}
                          <div className="flex items-center -space-x-1.5">
                            <div className="h-6 w-6 rounded-full border-2 border-card bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] grid place-items-center">
                              {userName.slice(0, 1)}
                            </div>
                            {projectObj?.leader && (
                              <div className="h-6 w-6 rounded-full border-2 border-card bg-blue-500/20 text-blue-600 dark:text-blue-400 font-bold text-[10px] grid place-items-center">
                                {projectObj.leader.slice(0, 1)}
                              </div>
                            )}
                            <span className="pl-2 text-[11px] font-medium text-muted-foreground">
                              {task.state}
                            </span>
                          </div>

                          {/* Percentage label */}
                          <span className="text-xs font-bold text-foreground">
                            {progress}%
                          </span>
                        </div>

                        {/* Modern Progress Track */}
                        <div className="h-2 w-full overflow-hidden rounded-full bg-card border border-border/50">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all duration-500 ease-out"
                            style={{ width: `${Math.max(8, progress)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Motivational Banner Pill */}
            {!bannerDismissed && (
              <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-neutral-900 text-white dark:bg-neutral-950 dark:border dark:border-border/80 px-4 py-3 shadow-md">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-500/20 text-emerald-400 text-sm">
                    💬
                  </span>
                  <p className="text-xs sm:text-sm font-medium text-neutral-100 truncate">
                    You have <span className="font-bold text-emerald-400">{todayTasks.length} tasks</span> today. Keep it up! 💪
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  className="rounded-md p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
                  aria-label="Dismiss banner"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </section>

          {/* 2. Task Progress Section (Real Weekly Data) & Task Timeline Section (Real Milestones Only) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Task Progress Bar Chart Card */}
            <div className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500">
                      <Sparkles size={16} />
                    </span>
                    <h3 className="text-base font-bold text-foreground">Task Progress</h3>
                  </div>
                  <span className="text-xs font-bold text-emerald-500">
                    {overallCompletionPct}% complete
                  </span>
                </div>

                <p className="text-xs text-muted-foreground mb-4">
                  {myTasks.length === 0
                    ? "No tasks assigned this week."
                    : `${overallCompletionPct}% of your assigned tasks are completed.`}
                </p>
              </div>

              {/* Bar Chart Grid: ZERO Dummy Data */}
              <div className="relative pt-4 pb-2">
                {myTasks.length === 0 ? (
                  <div className="h-44 flex flex-col items-center justify-center text-xs text-muted-foreground text-center px-4">
                    <Sparkles size={22} className="mb-2 text-muted-foreground/40" />
                    <p className="font-semibold text-foreground">No task activity recorded yet</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Tasks due or completed this week will chart here in real time.
                    </p>
                  </div>
                ) : (
                  <div className="flex items-end justify-between gap-2 h-44 px-2">
                    {weekDays.map((wd) => {
                      const dayTasks = myTasks.filter(
                        (t) => t.due_at && formatDateKey(new Date(t.due_at)) === wd.key,
                      );
                      const doneCount = dayTasks.filter((t) => ["Completed", "Closed"].includes(t.state)).length;
                      const calculatedPct = dayTasks.length > 0 ? Math.round((doneCount / dayTasks.length) * 100) : 0;
                      const hasActivity = dayTasks.length > 0;
                      const h = hasActivity ? Math.max(15, calculatedPct) : 0;
                      const badge = hasActivity ? `${calculatedPct}%` : "";

                      return (
                        <div key={wd.key} className="flex flex-col items-center flex-1 h-full justify-end group">
                          {/* Percentage Pill Floating Badge */}
                          {badge ? (
                            <div
                              className={`mb-2 text-[10px] font-bold px-1.5 py-0.5 rounded-full transition-transform group-hover:-translate-y-1 ${
                                wd.isToday
                                  ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 shadow-md ring-2 ring-emerald-500/40"
                                  : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {badge}
                            </div>
                          ) : (
                            <div className="mb-2 text-[10px] text-muted-foreground/30 font-mono">-</div>
                          )}

                          {/* Bar Body */}
                          <div className="relative w-full max-w-[28px] h-32 rounded-full overflow-hidden bg-subtle border border-border/40 flex items-end">
                            <div
                              className="absolute inset-0 opacity-10"
                              style={{
                                backgroundImage:
                                  "repeating-linear-gradient(45deg, currentColor 0, currentColor 1px, transparent 0, transparent 6px)",
                              }}
                            />
                            {hasActivity && (
                              <div
                                className={`w-full rounded-full transition-all duration-700 ${
                                  wd.isToday
                                    ? "bg-neutral-900 dark:bg-white"
                                    : "bg-emerald-500/70 group-hover:bg-emerald-500"
                                }`}
                                style={{ height: `${h}%` }}
                              />
                            )}
                          </div>

                          {/* Date label */}
                          <span
                            className={`mt-2 text-xs font-semibold ${
                              wd.isToday ? "text-primary font-bold" : "text-muted-foreground"
                            }`}
                          >
                            {wd.dayNum}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Task Timeline Gantt Capsules Card (Real Tasks Only, No Dummy Data) */}
            <div className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-500/10 text-indigo-500">
                      <Clock size={16} />
                    </span>
                    <h3 className="text-base font-bold text-foreground">Task Timeline</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView("Calendar")}
                    className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    View Calendar
                  </button>
                </div>

                <p className="text-xs text-muted-foreground mb-4">
                  {activeTimelineTasks.length === 0
                    ? "No active task milestones."
                    : `${activeTimelineTasks.length} active tasks scheduled across this week.`}
                </p>
              </div>

              {/* Real Tasks Timeline Capsules: Zero fake fallback milestones */}
              {activeTimelineTasks.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground flex flex-col items-center justify-center">
                  <div className="h-9 w-9 rounded-full bg-subtle border border-border grid place-items-center mb-2 text-muted-foreground/60">
                    <Clock size={16} />
                  </div>
                  <p className="font-semibold text-foreground">No active tasks on your timeline</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Tasks assigned to you will appear here along your schedule.
                  </p>
                </div>
              ) : (
                <div className="relative flex flex-col gap-3 py-2">
                  {activeTimelineTasks.map((t, index) => {
                    const indentStyles = ["pl-0", "pl-[18%]", "pl-[36%]", "pl-[10%]"];
                    const colorStyles = [
                      "bg-orange text-white",
                      "bg-emerald-600 text-white",
                      "bg-indigo-600 text-white",
                      "bg-neutral-900 dark:bg-neutral-800 text-white",
                    ];
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center cursor-pointer ${indentStyles[index % indentStyles.length]}`}
                        onClick={() => onOpenTask?.(t)}
                      >
                        <div
                          className={`w-[70%] max-w-[280px] rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-sm truncate hover:opacity-90 transition ${colorStyles[index % colorStyles.length]}`}
                          title={t.title}
                        >
                          {t.title}
                        </div>
                      </div>
                    );
                  })}

                  {/* Vertical Target Timeline Indicator Line */}
                  <div
                    className="absolute top-0 bottom-6 left-[58%] w-[2px] bg-orange flex flex-col items-center pointer-events-none"
                    title="Target milestone marker"
                  >
                    <div className="h-3.5 w-3.5 rounded-full border-2 border-card bg-orange -mt-1 shadow-sm grid place-items-center">
                      <div className="h-1 w-1 rounded-full bg-white" />
                    </div>
                  </div>

                  {/* Date numbers row matching the week */}
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground pt-3 border-t border-border/50 px-1 mt-2">
                    {weekDays.map((wd) => (
                      <span
                        key={wd.key}
                        className={wd.isToday ? "font-bold text-orange" : ""}
                      >
                        {wd.dayNum}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Prompt to Task Quick Bar */}
          <PromptToTaskBar
            projects={projects}
            users={people || []}
            currentUserId={profileId}
            currentUserName={userName}
            currentUserRole={role}
            notify={notify}
            onTaskCreated={() => onRefresh?.()}
          />

          {/* 3. My Active Tasks Comprehensive List (Preserves tests compliance) */}
          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-foreground">My active tasks</h2>
                <p className="text-xs text-muted-foreground">
                  {filteredTasks.filter(isActiveTask).length} assignments to focus on
                </p>
              </div>

              {/* Status filter tabs */}
              <div className="flex items-center gap-1 rounded-xl bg-subtle p-1 border border-border/50 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setActiveTab("active")}
                  className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                    activeTab === "active" ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Active ({filteredTasks.filter(isActiveTask).length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("review")}
                  className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                    activeTab === "review" ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Review ({filteredTasks.filter((t) => ["in_review", "in_revision"].includes(taskStatus(t))).length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("all")}
                  className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                    activeTab === "all" ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All ({filteredTasks.length})
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {filteredTasks.filter(isActiveTask).length === 0 && activeTab === "active" ? (
                <div className="text-center py-6 text-xs text-muted-foreground bg-subtle/30 rounded-2xl border border-dashed border-border">
                  No active tasks. Use &quot;+ New Task&quot; above to add your first task.
                </div>
              ) : (
                filteredTasks
                  .filter((task) => {
                    if (activeTab === "active") return isActiveTask(task);
                    if (activeTab === "review") return ["in_review", "in_revision"].includes(taskStatus(task));
                    return true;
                  })
                  .slice(0, 8)
                  .map((task) => (
                    <div
                      key={task.id}
                      onClick={() => (onOpenTask ? onOpenTask(task) : setView(role === "Team Member" ? "My Work" : "My Tasks"))}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-subtle/30 hover:bg-hover hover:border-border px-4 py-3 transition cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-xs sm:text-sm text-foreground hover:text-primary transition truncate">
                            {task.title}
                          </span>
                          {task.priority && task.priority !== "Medium" && (
                            <PriorityBadge priority={task.priority} />
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {task.project || "General"} · {task.due_at ? dateLabel(task.due_at) : "No deadline"}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-medium text-muted-foreground hidden sm:inline-block">
                          {getTaskProgress(task)}%
                        </span>
                        <StatusBadge status={task.state} task />
                      </div>
                    </div>
                  ))
              )}
            </div>
          </section>

          {/* 4. My Projects Summary Cards (Strictly Assigned Projects Only) */}
          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-foreground">My Projects</h2>
                <p className="text-xs text-muted-foreground">
                  {displayProjects.length} {displayProjects.length === 1 ? "project" : "projects"} you are assigned to ({activeAssignedProjects.length} active)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setView("Projects")}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer"
              >
                <span>All Projects</span>
                <ArrowRight size={13} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {displayProjects.length === 0 ? (
                <div className="sm:col-span-2 text-center py-6 text-xs text-muted-foreground bg-subtle/30 rounded-2xl border border-dashed border-border">
                  No projects assigned yet. You will see projects here once tasks or assignments are delegated to you.
                </div>
              ) : (
                displayProjects.slice(0, 6).map((project) => (
                  <div
                    key={project.id}
                    onClick={() => (onSelectProject ? onSelectProject(project.id) : setView("Projects"))}
                    className="rounded-2xl border border-border/70 bg-subtle/40 hover:bg-hover hover:border-primary/40 p-4 transition cursor-pointer flex flex-col justify-between"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-foreground hover:text-primary transition line-clamp-1">
                          {project.name}
                        </h4>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {project.client ? `Client: ${project.client}` : "Internal Project"}
                        </p>
                      </div>
                      <StatusBadge status={project.status} />
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{tasks.filter((t) => t.project_id === project.id).length} tasks</span>
                      <span>{project.deadline ? dateLabel(project.deadline) : "Ongoing"}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Right Column (4 cols on lg, 4 cols on xl): Calendar & Schedule */}
        <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-6 min-w-0">
          {/* Calendar Widget Card */}
          <div className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            {/* Calendar Header with Month/Year & Prev/Next */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary">
                  <CalendarIcon size={16} />
                </span>
                <h3 className="text-base font-bold text-foreground">Calendar</h3>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-foreground">
                  {calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                </span>
                <div className="flex items-center gap-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => {
                      const prev = new Date(calendarMonth);
                      prev.setMonth(prev.getMonth() - 1);
                      setCalendarMonth(prev);
                    }}
                    className="rounded-lg p-1 text-muted-foreground hover:text-foreground hover:bg-hover transition cursor-pointer"
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = new Date(calendarMonth);
                      next.setMonth(next.getMonth() + 1);
                      setCalendarMonth(next);
                    }}
                    className="rounded-lg p-1 text-muted-foreground hover:text-foreground hover:bg-hover transition cursor-pointer"
                    aria-label="Next month"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>

            {/* Weekday labels */}
            <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-foreground mb-2">
              <span>S</span>
              <span>M</span>
              <span>T</span>
              <span>W</span>
              <span>T</span>
              <span>F</span>
              <span>S</span>
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {calendarDays.map((cell) => {
                if (cell.day === null) {
                  return <div key={cell.key} className="h-8 w-8 opacity-0" />;
                }

                let pillStyle = "text-foreground hover:bg-hover";
                if (cell.isToday) {
                  pillStyle = "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 font-bold shadow-xs";
                } else if (cell.hasUrgent) {
                  pillStyle = "bg-orange text-white font-bold shadow-xs";
                } else if (cell.hasTasks) {
                  pillStyle = "bg-emerald-500 text-white font-semibold shadow-xs";
                }

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDate(cell.key)}
                    className={`h-8 w-8 mx-auto rounded-full grid place-items-center transition-all cursor-pointer ${pillStyle} ${
                      cell.isSelected && !cell.isToday ? "ring-2 ring-primary ring-offset-1" : ""
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Selected Date Peek & Add Task For Selected Day */}
            <div className="mt-4 pt-3 border-t border-border/50 text-xs">
              <div className="flex items-center justify-between text-muted-foreground mb-1">
                <span>Selected: <strong className="text-foreground">{selectedDate}</strong></span>
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayKey)}
                  className="text-primary hover:underline font-medium cursor-pointer"
                >
                  Jump to Today
                </button>
              </div>

              {selectedDateTasks.length > 0 ? (
                <div className="space-y-1.5 mt-2">
                  {selectedDateTasks.slice(0, 3).map((t) => (
                    <div
                      key={t.id}
                      onClick={() => onOpenTask?.(t)}
                      className="rounded-lg bg-subtle p-2 text-left hover:bg-hover cursor-pointer truncate flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground text-xs block truncate">{t.title}</span>
                        <span className="text-[10px] text-muted-foreground block truncate">
                          {t.project} · {t.state}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAdvanceTask(t);
                        }}
                        className="rounded-full p-1 bg-card border border-border text-muted-foreground hover:text-emerald-500 cursor-pointer shrink-0"
                      >
                        <Check size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground italic text-[11px] mt-1">
                  No tasks due on this date.
                </p>
              )}

              {/* Add task helper for this specific day */}
              <button
                type="button"
                onClick={() => openNewTaskModal(selectedDate)}
                className="w-full mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-subtle/40 hover:bg-primary/5 hover:border-primary/50 py-2 text-xs font-semibold text-primary transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Add task for {selectedDate}</span>
              </button>

              {/* Quick Navigation Footer */}
              <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setView("Calendar")}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition cursor-pointer"
                >
                  <CalendarIcon size={13} />
                  <span>Full Calendar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView(role === "Team Member" ? "My Work" : "Daily Work")}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline transition cursor-pointer"
                >
                  <span>{role === "Team Member" ? "My Work" : "Daily Work"}</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* New Task Modal Connected Directly to Supabase */}
      {newTaskModalOpen && (
        <Modal title="Create New Task" onClose={() => setNewTaskModalOpen(false)}>
          <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 className="text-lg font-bold text-foreground">Add New Task</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Create a task, link it to your project, and save directly to the database.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewTaskModalOpen(false)}
                className="rounded-full p-2 text-muted-foreground hover:bg-hover hover:text-foreground transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newTaskForm.title}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })}
                  placeholder="e.g. Design responsive prototype or run DFM review"
                  className="w-full rounded-xl border border-border bg-subtle px-3.5 py-2.5 text-sm font-semibold text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-foreground mb-1">
                    <Briefcase size={13} className="text-muted-foreground" />
                    <span>Project</span>
                  </label>
                  <select
                    value={newTaskForm.projectId}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, projectId: e.target.value })}
                    className="w-full rounded-xl border border-border bg-subtle px-3 py-2 text-xs font-semibold text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 cursor-pointer"
                  >
                    <option value="">No Project (General Work)</option>
                    {displayProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-foreground mb-1">
                    <CalendarIcon size={13} className="text-muted-foreground" />
                    <span>Due Date</span>
                  </label>
                  <input
                    type="date"
                    value={newTaskForm.dueDate}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })}
                    className="w-full rounded-xl border border-border bg-subtle px-3 py-2 text-xs font-semibold text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Priority
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["Normal", "High", "Urgent"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNewTaskForm({ ...newTaskForm, priority: p })}
                      className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                        newTaskForm.priority === p
                          ? p === "Urgent"
                            ? "bg-red text-white border-red"
                            : p === "High"
                            ? "bg-amber text-white border-amber"
                            : "bg-primary text-on-strong border-primary"
                          : "border-border bg-subtle text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Description / Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  value={newTaskForm.description}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })}
                  placeholder="Add context, specifications, or subtasks..."
                  className="w-full rounded-xl border border-border bg-subtle px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none"
                />
              </div>

              <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setNewTaskModalOpen(false)}
                  disabled={savingTask}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-secondary-foreground hover:bg-hover transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTask}
                  className="rounded-xl bg-primary text-on-strong hover:bg-primary-hover px-5 py-2 text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  {savingTask ? "Saving to Database..." : "Create Task"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
