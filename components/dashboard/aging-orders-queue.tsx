"use client";

import React, { useMemo, useState } from "react";
import {
  Clock,
  Truck,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  Calendar,
} from "lucide-react";
import type { Project, Role, Task, User } from "@/lib/types";
import { isActiveProject, isActiveTask } from "./data";
import { taskStatus } from "@/lib/task-focus";
import { supabase } from "@/lib/supabase";
import { openMilestoneBlock } from "@/lib/milestones";

interface AgingOrdersQueueProps {
  projects: Project[];
  tasks: Task[];
  people?: User[];
  now: number;
  role: Role;
  onSelectProject: (projectId: string) => void;
  notify: (msg: string) => void;
  onRefresh?: () => void;
}

export function AgingOrdersQueue({
  projects,
  tasks,
  now,
  role,
  onSelectProject,
  notify,
  onRefresh,
}: AgingOrdersQueueProps) {
  const [deliveringId, setDeliveringId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Active projects only (not delivered, closed, or cancelled)
  const activeProjects = useMemo(() => {
    return projects.filter(isActiveProject);
  }, [projects]);

  // Compute age and task completion status for each project, sorted OLDEST FIRST
  const queuedOrders = useMemo(() => {
    return activeProjects
      .map((project) => {
        const createdDate = project.created_at
          ? new Date(project.created_at).getTime()
          : project.start_date
            ? new Date(project.start_date).getTime()
            : now;
        const ageDays = Math.max(0, Math.floor((now - createdDate) / 86400000));

        const projectTasks = tasks.filter((t) => t.project_id === project.id);
        const openTasks = projectTasks.filter(isActiveTask);
        const completedTasks = projectTasks.filter((t) =>
          ["completed", "closed"].includes(taskStatus(t)),
        );
        const isReadyToDeliver =
          projectTasks.length > 0 && openTasks.length === 0;

        const isOverdue =
          Boolean(project.deadline) &&
          new Date(project.deadline!).getTime() < now;

        return {
          project,
          ageDays,
          totalTasks: projectTasks.length,
          openTasks: openTasks.length,
          completedTasks: completedTasks.length,
          isReadyToDeliver,
          isOverdue,
        };
      })
      .sort((a, b) => {
        // Priority 1: Ready to deliver projects first so they get shipped immediately!
        if (a.isReadyToDeliver && !b.isReadyToDeliver) return -1;
        if (!a.isReadyToDeliver && b.isReadyToDeliver) return 1;
        // Priority 2: Oldest age first (FIFO - First In, First Out)
        return b.ageDays - a.ageDays;
      });
  }, [activeProjects, tasks, now]);

  const readyCount = queuedOrders.filter((o) => o.isReadyToDeliver).length;
  const agingUrgentCount = queuedOrders.filter(
    (o) => !o.isReadyToDeliver && (o.ageDays >= 7 || o.isOverdue),
  ).length;

  const handleDeliver = async (projectId: string, projectName: string) => {
    if (!supabase) {
      notify("Database connection unavailable");
      return;
    }

    if (role === "Team Member") {
      notify("Only Admins and Project Leaders can deliver orders.");
      return;
    }

    // Milestone orders are delivered one milestone at a time from the QA sheet.
    const blocked = await openMilestoneBlock(projectId, "delivered");
    if (blocked) {
      onSelectProject(projectId);
      notify(blocked);
      return;
    }
    if (role !== "Admin") {
      const { data: qa } = await supabase.from("project_quality").select("stage").eq("project_id", projectId).maybeSingle();
      if (qa?.stage !== "released") {
        onSelectProject(projectId);
        notify("Release the delivery checklist first (QA sheet → Release for delivery), then deliver.");
        return;
      }
    }
    if (role === "Admin") {
      const { data: qa } = await supabase.from("project_quality").select("stage").eq("project_id", projectId).maybeSingle();
      if (qa?.stage !== "released" && !window.confirm(`QA release is not complete for ${projectName}.\n\nMark it as delivered anyway as admin? This is recorded in the QA history.`)) return;
    }

    setDeliveringId(projectId);
    try {
      // 1. Mark project as delivered
      const { error: projError } = await supabase
        .from("projects")
        .update({
          status: "delivered",
          completion_percentage: 100,
          updated_at: new Date().toISOString(),
        })
        .eq("id", projectId);

      if (projError) {
        notify(`Failed to deliver order: ${projError.message}`);
        return;
      }

      // 2. Automatically mark any remaining open tasks as completed
      await supabase
        .from("tasks")
        .update({
          status: "completed",
          completion_percentage: 100,
          updated_at: new Date().toISOString(),
        })
        .eq("project_id", projectId)
        .neq("status", "completed")
        .neq("status", "closed");

      notify(`Order "${projectName}" marked as delivered.`);
      onRefresh?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error delivering order";
      notify(msg);
    } finally {
      setDeliveringId(null);
    }
  };

  if (queuedOrders.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 text-center shadow-xs">
        <CheckCircle2 className="mx-auto h-8 w-8 text-green mb-2 opacity-80" />
        <h3 className="text-sm font-semibold text-foreground">
          All client orders are delivered!
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          No aging or active orders pending delivery right now.
        </p>
      </div>
    );
  }

  return (
    <section className="studio-panel border-red/20 bg-card/60" aria-label="Order Delivery Queue">
      <div className="studio-panel-heading flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <Truck size={18} className="text-red" />
              Order Delivery Priority (Oldest Orders First)
            </h2>
            {readyCount > 0 && (
              <span className="rounded-full bg-green-soft px-2.5 py-0.5 text-xs font-bold text-green">
                {readyCount} Ready to Ship
              </span>
            )}
            {agingUrgentCount > 0 && (
              <span className="rounded-full bg-red-soft px-2.5 py-0.5 text-xs font-bold text-red">
                {agingUrgentCount} Aging / Delayed
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Deliver older orders before starting new work. Prevent client delays by shipping oldest orders first.
          </p>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {(showAll ? queuedOrders : queuedOrders.slice(0, 3)).map(
          ({
            project,
            ageDays,
            totalTasks,
            openTasks,
            completedTasks,
            isReadyToDeliver,
            isOverdue,
          }) => {
            const isDelivering = deliveringId === project.id;

            return (
              <div
                key={project.id}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-xl border p-3.5 transition ${
                  isReadyToDeliver
                    ? "border-green/40 bg-green-soft/10"
                    : isOverdue || ageDays >= 7
                      ? "border-red/40 bg-red-soft/10"
                      : "border-border bg-subtle/50"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      isReadyToDeliver
                        ? "bg-green text-on-strong"
                        : isOverdue || ageDays >= 7
                          ? "bg-red text-on-strong"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {isReadyToDeliver ? (
                      <CheckCircle2 size={16} />
                    ) : isOverdue || ageDays >= 7 ? (
                      <ShieldAlert size={16} />
                    ) : (
                      <Clock size={16} />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => onSelectProject(project.id)}
                        className="text-sm font-bold text-foreground hover:text-red hover:underline text-left transition"
                      >
                        {project.name}
                      </button>
                      {project.code && (
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-muted text-muted-foreground">
                          {project.code}
                        </span>
                      )}
                      {project.client && (
                        <span className="text-xs font-semibold text-secondary-foreground">
                          · Client: <strong className="text-foreground">{project.client}</strong>
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                      <span className="font-semibold text-foreground flex items-center gap-1">
                        <Clock size={12} className="text-amber" />
                        Age:{" "}
                        <span
                          className={
                            ageDays >= 7
                              ? "text-red font-bold"
                              : "text-foreground font-semibold"
                          }
                        >
                          {ageDays} {ageDays === 1 ? "day" : "days"} old
                        </span>
                      </span>

                      <span>
                        Tasks:{" "}
                        <strong className="text-foreground">
                          {completedTasks}/{totalTasks}
                        </strong>{" "}
                        done
                        {openTasks > 0 && (
                          <span className="text-amber ml-1">
                            ({openTasks} remaining)
                          </span>
                        )}
                      </span>

                      {project.leader && (
                        <span>
                          Leader: <strong className="text-foreground">{project.leader}</strong>
                        </span>
                      )}

                      {project.deadline && (
                        <span className="flex items-center gap-1">
                          <Calendar size={12} />
                          Due:{" "}
                          <span
                            className={
                              isOverdue
                                ? "text-red font-bold"
                                : "text-muted-foreground"
                            }
                          >
                            {new Date(project.deadline).toLocaleDateString()}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    onClick={() => onSelectProject(project.id)}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
                  >
                    View Order
                  </button>

                  {role !== "Team Member" && (
                    <button
                      onClick={() => handleDeliver(project.id, project.name)}
                      disabled={isDelivering}
                      title="Mark project as delivered to client and close remaining tasks"
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        isReadyToDeliver
                          ? "bg-emerald-600 text-white hover:bg-emerald-500"
                          : "bg-[#7C6AF2] text-white hover:bg-[#6855E0]"
                      }`}
                    >
                      {isDelivering ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          Delivering...
                        </>
                      ) : (
                        <>
                          <Truck size={13} />
                          Deliver Order
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          },
        )}

        {queuedOrders.length > 3 && (
          <div className="text-center pt-1">
            <button
              onClick={() => setShowAll(!showAll)}
              className="text-xs font-medium text-muted-foreground hover:text-foreground transition cursor-pointer"
            >
              {showAll
                ? "Show top 3 priority orders"
                : `+ ${queuedOrders.length - 3} more aging orders waiting in queue (show all)`}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
