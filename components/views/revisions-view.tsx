"use client";

import { PersonIdentity } from "@/components/ui/person-identity";
import React, { useMemo, useState } from "react";
import {
  RefreshCw,
  Search,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Pill } from "@/components/ui/pill";
import type { Project, Revision, Role, Task } from "@/lib/types";
import { normalizeProjectStatus, projectStatusColor, projectStatusLabel } from "@/lib/utils";
import { supabase } from "@/lib/supabase";

interface RevisionsViewProps {
  projects: Project[];
  tasks: Task[];
  profileId: string;
  role: Role;
  notify: (message: string) => void;
  onRefresh?: () => void;
}

export function RevisionsView({
  projects,
  tasks,
  profileId,
  role,
  notify,
  onRefresh,
}: RevisionsViewProps) {
  const [activeTab, setActiveTab] = useState<"all" | "projects" | "tasks">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  const refresh = () => {
    if (onRefresh) onRefresh();
    else window.location.reload();
  };

  const toggleExpand = (id: string) => {
    setExpandedNotes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // 1. Gather all active project revisions
  const projectRevisions = useMemo(() => {
    return projects
      .filter((project) => {
        if (role === "Team Member") {
          const isAssigned =
            project.leader_id === profileId ||
            (project.project_members ?? []).some((m) => m.user_id === profileId) ||
            (project.members ?? []).some((m) => m.user_id === profileId) ||
            tasks.some((t) => t.project_id === project.id && t.assignee_id === profileId);
          if (!isAssigned) return false;
        }
        const normStatus = normalizeProjectStatus(project.status);
        const rawStatus = (project.status || "").toLowerCase();

        const isRevisionStatus =
          normStatus === "revisions" ||
          normStatus === "in_review" ||
          rawStatus.includes("revision") ||
          rawStatus.includes("review") ||
          rawStatus === "waiting_client";

        const hasActiveChildRevision = (project.revisions ?? []).some(
          (rev: Revision) =>
            rev.state !== "approved" &&
            rev.state !== "closed" &&
            rev.state !== "completed",
        );

        return isRevisionStatus || hasActiveChildRevision;
      })
      .map((project) => {
        const activeChild = (project.revisions ?? []).find(
          (rev: Revision) =>
            rev.state !== "approved" &&
            rev.state !== "closed" &&
            rev.state !== "completed",
        );

        return {
          id: activeChild?.id ?? project.id,
          projectId: project.id,
          number: activeChild?.number ?? (project.revisions?.length ?? 0) + 1,
          state: activeChild?.state || project.status || "revisions",
          notes:
            activeChild?.notes ||
            project.requirements ||
            project.description ||
            project.note ||
            "Revision requested for project phase.",
          review_outcome: activeChild?.review_outcome ?? null,
          submitted_at:
            activeChild?.submitted_at || project.updated_at || project.created_at,
          type: "project" as const,
          projectName: project.name,
          projectPhase: project.phase || "Detailed Design",
          status: project.status,
          client: project.client || "Client Work",
        };
      });
  }, [projects, role, profileId, tasks]);

  // 2. Gather task revisions
  const taskRevisions = useMemo(() => {
    return tasks
      .filter((task) => {
        if (role === "Team Member" && task.assignee_id !== profileId) {
          return false;
        }
        const s = (task.state || task.status || "").toLowerCase().replace(/_/g, " ");
        const isReviewOrRevision = s.includes("revision") || s.includes("review");
        const isNotDone = !["completed", "closed", "cancelled"].includes(s);
        return isReviewOrRevision && isNotDone;
      })
      .map((task) => ({
        ...task,
        type: "task" as const,
      }));
  }, [tasks, role, profileId]);

  // Combined filtered revisions with search
  const filteredProjectRevisions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectRevisions.filter((rev) => {
      if (!q) return true;
      return (
        rev.projectName.toLowerCase().includes(q) ||
        rev.projectPhase.toLowerCase().includes(q) ||
        rev.notes.toLowerCase().includes(q) ||
        (rev.client && rev.client.toLowerCase().includes(q))
      );
    });
  }, [projectRevisions, searchQuery]);

  const filteredTaskRevisions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return taskRevisions.filter((t) => {
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.project && t.project.toLowerCase().includes(q)) ||
        (t.owner && t.owner.toLowerCase().includes(q))
      );
    });
  }, [taskRevisions, searchQuery]);

  const totalFilteredCount =
    (activeTab === "all" || activeTab === "projects" ? filteredProjectRevisions.length : 0) +
    (activeTab === "all" || activeTab === "tasks" ? filteredTaskRevisions.length : 0);

  // Database action: Update project revision
  const updateProjectRevision = async (
    item: { id: string; projectId: string },
    outcome: "approved" | "changes_requested",
  ) => {
    if (!supabase || !profileId || role === "Team Member") return;

    const nextStatus = outcome === "approved" ? "in_progress" : "revisions";
    await supabase
      .from("projects")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", item.projectId);

    if (item.id && item.id !== item.projectId) {
      await supabase
        .from("revisions")
        .update({
          state: outcome,
          review_outcome: outcome,
          reviewed_by: profileId,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);
    } else {
      await supabase.from("revisions").insert({
        project_id: item.projectId,
        number: 1,
        state: outcome,
        review_outcome: outcome,
        reviewed_by: profileId,
        reviewed_at: new Date().toISOString(),
        notes:
          outcome === "approved"
            ? "Revision approved"
            : "Changes requested by reviewer",
      });
    }

    notify(
      outcome === "approved"
        ? "Project revision approved and moved to In Progress"
        : "Change request recorded for project",
    );
    refresh();
  };

  // Database action: Update task revision
  const updateTaskRevision = async (
    taskId: string | number,
    nextStatus: "completed" | "in_progress",
  ) => {
    if (!supabase || role === "Team Member") return;

    const { error } = await supabase
      .from("tasks")
      .update({
        status: nextStatus,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", taskId);

    if (error) return notify(error.message);
    notify(
      nextStatus === "completed"
        ? "Task approved & marked completed"
        : "Task returned to In Progress for changes",
    );
    refresh();
  };

  return (
    <div className="space-y-6">
      {/* Title Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Revisions &amp; Reviews
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Track and review feedback cycles, client modifications, and submitted milestone deliverables.
          </p>
        </div>
      </div>

      {/* Filter Tabs and Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "all"
                ? "bg-primary text-on-strong shadow-xs"
                : "bg-card text-secondary-foreground hover:bg-muted border border-border"
            }`}
          >
            All Items ({projectRevisions.length + taskRevisions.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("projects")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "projects"
                ? "bg-primary text-on-strong shadow-xs"
                : "bg-card text-secondary-foreground hover:bg-muted border border-border"
            }`}
          >
            Project Revisions ({projectRevisions.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("tasks")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "tasks"
                ? "bg-primary text-on-strong shadow-xs"
                : "bg-card text-secondary-foreground hover:bg-muted border border-border"
            }`}
          >
            Task Reviews ({taskRevisions.length})
          </button>
        </div>

        {/* Search Filter */}
        <div className="relative min-w-[240px] sm:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search revisions, notes, projects..."
            className="h-9 w-full rounded-xl border border-border bg-card pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition"
          />
        </div>
      </div>

      {/* Empty State */}
      {totalFilteredCount === 0 && (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary mb-3">
            <CheckCircle2 size={24} />
          </div>
          <h3 className="text-sm font-bold text-foreground">No pending revisions</h3>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
            {searchQuery
              ? `No revision requests found matching "${searchQuery}". Try clearing the search.`
              : "All project milestones and task review queues are currently up to date."}
          </p>
        </div>
      )}

      {/* Revisions Linear List Layout */}
      {totalFilteredCount > 0 && (
        <div className="space-y-3">
          {/* Project Revisions List Items */}
          {(activeTab === "all" || activeTab === "projects") &&
            filteredProjectRevisions.map((rev) => {
              const isExpanded = Boolean(expandedNotes[`proj-${rev.id}`]);
              return (
                <div
                  key={`proj-list-${rev.id}`}
                  className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs hover:border-primary/40 transition flex flex-col gap-3"
                >
                  {/* Top Line: Badge, Title, Phase & Status */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 font-bold text-xs">
                        R{rev.number}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                            {rev.projectName}
                          </h3>
                          <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-md bg-subtle text-muted-foreground border border-border">
                            {rev.projectPhase}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {rev.client} · Submitted {rev.submitted_at ? new Date(rev.submitted_at).toLocaleDateString() : "Recently"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                      <Pill color={projectStatusColor(rev.status)}>
                        {projectStatusLabel(rev.status)}
                      </Pill>
                    </div>
                  </div>

                  {/* Notes / Feedback Block */}
                  <div className="rounded-xl bg-subtle/80 border border-border/80 p-3 text-xs leading-relaxed text-secondary-foreground">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <span className="font-bold text-foreground block text-[11px] mb-0.5">
                          Revision Feedback / Scope:
                        </span>
                        <p className={isExpanded ? "" : "line-clamp-2"}>
                          {rev.notes || "No revision notes provided."}
                        </p>
                      </div>
                      {rev.notes && rev.notes.length > 120 && (
                        <button
                          type="button"
                          onClick={() => toggleExpand(`proj-${rev.id}`)}
                          className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5 shrink-0 cursor-pointer"
                        >
                          <span>{isExpanded ? "Collapse" : "Show full"}</span>
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Action Bar */}
                  <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
                    <span className="text-muted-foreground text-[11px]">
                      Target Order ID: <strong className="text-foreground">{rev.projectId.slice(0, 8)}</strong>
                    </span>

                    {role !== "Team Member" ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateProjectRevision(rev, "changes_requested")}
                          className="rounded-xl border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-hover transition cursor-pointer"
                        >
                          Request Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => updateProjectRevision(rev, "approved")}
                          className="rounded-xl bg-primary text-on-strong hover:bg-primary-hover px-4 py-1.5 text-xs font-bold transition shadow-xs cursor-pointer"
                        >
                          Approve Revision
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-muted-foreground italic">
                        Assigned to your active project workspace
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

          {/* Task Revisions List Items */}
          {(activeTab === "all" || activeTab === "tasks") &&
            filteredTaskRevisions.map((task) => (
              <div
                key={`task-list-${task.id}`}
                className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs hover:border-primary/40 transition flex flex-col gap-3"
              >
                {/* Top Line: Badge, Title & Status */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-bold text-xs">
                      <RefreshCw size={14} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                          {task.title}
                        </h3>
                        <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-md bg-subtle text-muted-foreground border border-border">
                          {task.project || "General"}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Priority: <strong className="text-foreground capitalize">{task.priority}</strong> · Due: {task.due || "Pending"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                    <Pill
                      color={
                        task.state === "In Revision"
                          ? "red"
                          : task.state === "In Review"
                          ? "amber"
                          : "blue"
                      }
                    >
                      {task.state}
                    </Pill>
                  </div>
                </div>

                {/* Submitter & Description */}
                <div className="flex items-center justify-between text-xs text-muted-foreground bg-subtle/50 rounded-xl px-3 py-2 border border-border/60">
                  <div className="flex items-center gap-1.5">
                    <span>Submitted by:</span>
                    <PersonIdentity name={task.owner} />
                  </div>
                  <span>Checklist: {task.checklist}</span>
                </div>

                {/* Action Bar */}
                <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
                  <span className="text-muted-foreground text-[11px]">
                    Task Ref: <strong className="text-foreground">{task.id}</strong>
                  </span>

                  {role !== "Team Member" ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateTaskRevision(task.id, "in_progress")}
                        className="rounded-xl border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-hover transition cursor-pointer"
                      >
                        Request Further Work
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTaskRevision(task.id, "completed")}
                        className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 px-4 py-1.5 text-xs font-bold transition shadow-xs cursor-pointer"
                      >
                        Approve &amp; Complete
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-medium text-muted-foreground italic">
                      Under review with project manager
                    </span>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}



    </div>
  );
}
