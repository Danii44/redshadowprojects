"use client";

import React, { useState, useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Plus,
  Clock,
} from "lucide-react";
import type { Project, Task } from "@/lib/types";
import { getProjectTheme, type ProjectColorTheme } from "@/lib/utils";
import { supabase } from "@/lib/supabase";

type CalendarViewMode = "month" | "week" | "day" | "agenda";

interface CalendarViewProps {
  projects: Project[];
  tasks: Task[];
  onSelectProject: (id: string) => void;
  onTasks: () => void;
  onOpenTask?: (task: Task) => void;
  notify?: (msg: string) => void;
  onRefresh?: () => void;
}

export function CalendarView({
  projects,
  tasks,
  onSelectProject,
  onTasks,
  onOpenTask,
  notify = () => {},
  onRefresh,
}: CalendarViewProps) {
  const [now] = useState(() => Date.now());
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [showActiveOnly] = useState(true);

  // Quick Task Creation state on date click
  const [quickDateModal, setQuickDateModal] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskProjectId, setNewTaskProjectId] = useState("");
  const [isCreatingTask, setIsCreatingTask] = useState(false);

  // Filter projects & tasks
  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (selectedProjectId !== "all" && p.id !== selectedProjectId) return false;
      if (showActiveOnly && ["delivered", "closed", "cancelled"].includes(p.status || "")) {
        return false;
      }
      return Boolean(p.deadline);
    });
  }, [projects, selectedProjectId, showActiveOnly]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (selectedProjectId !== "all" && t.project_id !== selectedProjectId) return false;
      if (showActiveOnly && ["completed", "closed"].includes(t.status || "")) return false;
      return Boolean(t.due_at);
    });
  }, [tasks, selectedProjectId, showActiveOnly]);

  // Compute navigation
  const handlePrev = () => {
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (viewMode === "month") d.setMonth(d.getMonth() - 1);
      else if (viewMode === "week") d.setDate(d.getDate() - 7);
      else if (viewMode === "day") d.setDate(d.getDate() - 1);
      else d.setMonth(d.getMonth() - 1);
      return d;
    });
  };

  const handleNext = () => {
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (viewMode === "month") d.setMonth(d.getMonth() + 1);
      else if (viewMode === "week") d.setDate(d.getDate() + 7);
      else if (viewMode === "day") d.setDate(d.getDate() + 1);
      else d.setMonth(d.getMonth() + 1);
      return d;
    });
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const handleCreateTaskOnDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || !quickDateModal || !supabase) return;

    setIsCreatingTask(true);
    try {
      const { error } = await supabase.from("tasks").insert([
        {
          title: newTaskTitle.trim(),
          project_id: newTaskProjectId || null,
          due_at: new Date(`${quickDateModal}T17:00:00`).toISOString(),
          status: "open",
          priority: "normal",
        },
      ]);

      if (error) throw error;
      notify(`Task "${newTaskTitle}" scheduled for ${quickDateModal}`);
      setQuickDateModal(null);
      setNewTaskTitle("");
      setNewTaskProjectId("");
      onRefresh?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create task";
      notify(`Error: ${msg}`);
    } finally {
      setIsCreatingTask(false);
    }
  };

  // Helper date getters
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOffset = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0

  const todayStr = new Date().toISOString().slice(0, 10);

  // Month grid rendering data
  const monthCells = useMemo(() => {
    const cells: { dateStr: string; dayNum: number; isCurrentMonth: boolean }[] = [];
    // Previous month filler
    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstDayOffset - 1; i >= 0; i--) {
      const day = prevMonthDays - i;
      const d = new Date(year, month - 1, day);
      cells.push({ dateStr: d.toISOString().slice(0, 10), dayNum: day, isCurrentMonth: false });
    }
    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      cells.push({ dateStr: date.toISOString().slice(0, 10), dayNum: d, isCurrentMonth: true });
    }
    // Next month filler
    const remaining = (7 - (cells.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const date = new Date(year, month + 1, d);
      cells.push({ dateStr: date.toISOString().slice(0, 10), dayNum: d, isCurrentMonth: false });
    }
    return cells;
  }, [year, month, daysInMonth, firstDayOffset]);

  // Unique project colors map
  const projectThemeMap = useMemo(() => {
    const map = new Map<string, ProjectColorTheme>();
    projects.forEach((p) => {
      map.set(p.id, getProjectTheme(p.id));
    });
    return map;
  }, [projects]);

  return (
    <div className="space-y-4">
      {/* Linear Calendar Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-[#14151a] p-4 rounded-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7c6af2]/20 text-[#7c6af2]">
            <CalendarDays size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-foreground">
                {currentDate.toLocaleDateString(undefined, {
                  month: "long",
                  year: "numeric",
                })}
              </h1>
              <span className="rounded-md bg-[#262933] px-2 py-0.5 text-[11px] font-mono text-muted-foreground">
                {filteredProjects.length} Projects · {filteredTasks.length} Tasks
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Project deadlines, duration bars &amp; task milestones with persistent color coding.
            </p>
          </div>
        </div>

        {/* View Mode Switcher + Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Tabs */}
          <div className="flex items-center rounded-xl border border-border bg-[#1b1d24] p-1">
            {(["month", "week", "day", "agenda"] as CalendarViewMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize transition cursor-pointer ${
                  viewMode === mode
                    ? "bg-[#7c6af2] text-white shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Project Filter */}
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-xl border border-border bg-[#1b1d24] px-2.5 py-1.5 text-xs font-semibold text-foreground outline-none focus:border-[#7c6af2]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {/* Navigation Controls */}
          <div className="flex items-center gap-1">
            <button
              onClick={handlePrev}
              aria-label="Previous"
              className="rounded-lg border border-border bg-[#1b1d24] p-1.5 text-muted-foreground hover:bg-[#262933] hover:text-foreground cursor-pointer"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              onClick={handleToday}
              className="rounded-lg border border-border bg-[#1b1d24] px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
            >
              Today
            </button>
            <button
              onClick={handleNext}
              aria-label="Next"
              className="rounded-lg border border-border bg-[#1b1d24] p-1.5 text-muted-foreground hover:bg-[#262933] hover:text-foreground cursor-pointer"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* Calendar Legend Bar */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-[#14151a] px-4 py-2 text-xs">
        <span className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wider">
          Legend:
        </span>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-6 rounded-sm bg-[#7c6af2]/30 border-l-2 border-l-[#7c6af2]" />
          <span className="text-secondary-foreground text-[11px]">Project Duration</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-blue" />
          <span className="text-secondary-foreground text-[11px]">Task Due</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red" />
          <span className="text-secondary-foreground text-[11px]">Overdue Task</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-green" />
          <span className="text-secondary-foreground text-[11px]">Delivered / Completed</span>
        </div>
      </div>

      {/* View: Month */}
      {viewMode === "month" && (
        <div className="rounded-2xl border border-border bg-[#14151a] overflow-hidden">
          {/* Weekday headers */}
          <div className="grid grid-cols-7 border-b border-border bg-[#1b1d24] text-center text-xs font-bold text-muted-foreground">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
              <div key={day} className="py-2.5 border-r border-border last:border-r-0">
                {day}
              </div>
            ))}
          </div>

          {/* Month Grid Cells */}
          <div className="grid grid-cols-7 auto-rows-fr">
            {monthCells.map(({ dateStr, dayNum, isCurrentMonth }, idx) => {
              const isToday = dateStr === todayStr;

              // Projects with deadline on this day
              const dayProjects = filteredProjects.filter((p) => {
                if (!p.deadline) return false;
                return p.deadline.slice(0, 10) === dateStr;
              });

              // Tasks due on this day
              const dayTasks = filteredTasks.filter((t) => {
                if (!t.due_at) return false;
                return t.due_at.slice(0, 10) === dateStr;
              });

              return (
                <div
                  key={idx}
                  onClick={() => setQuickDateModal(dateStr)}
                  className={`group relative min-h-[110px] border-b border-r border-border p-2 transition cursor-pointer hover:bg-[#1b1d24]/50 ${
                    !isCurrentMonth ? "opacity-35 bg-[#0e0f13]/40" : "bg-[#14151a]"
                  } ${isToday ? "bg-[#7c6af2]/5 ring-1 ring-inset ring-[#7c6af2]/40" : ""}`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={`text-xs font-bold rounded-full flex items-center justify-center h-6 w-6 ${
                        isToday
                          ? "bg-[#7c6af2] text-white"
                          : "text-muted-foreground group-hover:text-foreground"
                      }`}
                    >
                      {dayNum}
                    </span>

                    <button
                      type="button"
                      title={`Schedule task on ${dateStr}`}
                      className="opacity-0 group-hover:opacity-100 rounded p-1 text-muted-foreground hover:bg-[#262933] hover:text-foreground transition"
                    >
                      <Plus size={12} />
                    </button>
                  </div>

                  {/* Events Container */}
                  <div className="space-y-1">
                    {/* Projects */}
                    {dayProjects.map((p) => {
                      const theme = projectThemeMap.get(p.id) || getProjectTheme(p.id);
                      return (
                        <div
                          key={p.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProject(p.id);
                          }}
                          className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold border-l-2 truncate transition hover:opacity-80 cursor-pointer ${theme.barClass}`}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: theme.hex }}
                          />
                          <span className="truncate">{p.name}</span>
                        </div>
                      );
                    })}

                    {/* Tasks */}
                    {dayTasks.map((t) => {
                      const isOverdue =
                        dateStr < todayStr && !["completed", "closed"].includes(t.status || "");
                      const projectTheme = t.project_id
                        ? projectThemeMap.get(t.project_id)
                        : null;

                      return (
                        <div
                          key={t.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenTask) onOpenTask(t);
                            else onTasks();
                          }}
                          className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium border border-border/60 bg-[#1b1d24] truncate transition hover:border-[#7c6af2] cursor-pointer ${
                            isOverdue ? "text-red border-red/40 bg-red-soft/20" : "text-foreground"
                          }`}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: projectTheme ? projectTheme.hex : "#7c6af2" }}
                          />
                          <span className="truncate">{t.title}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* View: Agenda / Deadlines List */}
      {(viewMode === "agenda" || viewMode === "week" || viewMode === "day") && (
        <div className="rounded-2xl border border-border bg-[#14151a] p-5">
          <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Clock size={16} className="text-[#7c6af2]" />
              Schedule &amp; Deadlines Agenda
            </h2>
            <span className="text-xs text-muted-foreground font-semibold">
              Chronological Order
            </span>
          </div>

          <div className="space-y-2">
            {[...filteredProjects.map((p) => ({ ...p, itemType: "project" as const, sortDate: p.deadline! })),
              ...filteredTasks.map((t) => ({ ...t, itemType: "task" as const, sortDate: t.due_at! }))]
              .sort((a, b) => new Date(a.sortDate).getTime() - new Date(b.sortDate).getTime())
              .map((item) => {
                const isProject = item.itemType === "project";
                const isOverdue =
                  new Date(item.sortDate).getTime() < now &&
                  item.status !== "completed" &&
                  item.status !== "delivered";

                const theme = isProject
                  ? getProjectTheme(item.id)
                  : item.project_id
                    ? getProjectTheme(item.project_id)
                    : getProjectTheme();

                return (
                  <div
                    key={`${item.itemType}-${item.id}`}
                    onClick={() => {
                      if (isProject) onSelectProject(item.id);
                      else if (onOpenTask) onOpenTask(item as unknown as Task);
                      else onTasks();
                    }}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition cursor-pointer hover:bg-[#1b1d24] ${
                      isOverdue
                        ? "border-red/40 bg-red-soft/10"
                        : "border-border bg-[#1b1d24]/60"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: theme.hex }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-foreground truncate">
                            {isProject ? (item as Project).name : (item as Task).title}
                          </span>
                          <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold bg-[#262933] text-muted-foreground uppercase">
                            {item.itemType}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {isProject
                            ? (item as Project).client
                              ? `Client: ${(item as Project).client}`
                              : "Project Deadline"
                            : `Status: ${(item as Task).status || "open"}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-xs font-semibold ${
                          isOverdue ? "text-red font-bold" : "text-muted-foreground"
                        }`}
                      >
                        {new Date(item.sortDate).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Quick Task Creation Modal for Clicked Date */}
      {quickDateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-border bg-[#1b1d24] p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-foreground">
              Schedule Task on {quickDateModal}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 mb-4">
              Add a task directly to this calendar date.
            </p>

            <form onSubmit={handleCreateTaskOnDate} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Client prototype review"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  className="w-full rounded-xl border border-border bg-[#14151a] px-3 py-2 text-xs text-foreground outline-none focus:border-[#7c6af2]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Project (Optional)
                </label>
                <select
                  value={newTaskProjectId}
                  onChange={(e) => setNewTaskProjectId(e.target.value)}
                  className="w-full rounded-xl border border-border bg-[#14151a] px-3 py-2 text-xs text-foreground outline-none focus:border-[#7c6af2]"
                >
                  <option value="">No Project (General Work)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setQuickDateModal(null)}
                  disabled={isCreatingTask}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingTask || !newTaskTitle.trim()}
                  className="rounded-lg bg-[#7c6af2] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#6b58e3] cursor-pointer disabled:opacity-50"
                >
                  {isCreatingTask ? "Scheduling..." : "Schedule Task"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
