import { BriefTag } from "./brief-tag";
import { MilestoneTag } from "./milestone-tag";
import { AlertTriangle, Clock, Edit2, Eye, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { Pill } from "@/components/ui/pill";
import { PROJECT_STATUSES } from "@/lib/constants";
import type { Project, User } from "@/lib/types";
import {
  calculateTimeLeft,
  formatFiverrCountdown,
  normalizeProjectStatus,
  projectStatusColor,
  projectStatusLabel,
  getProjectTheme,
  formatOrderAddedTime,
} from "@/lib/utils";
import { TeamAvatarStack } from "./team-avatar-stack";

export interface ProjectVisibleColumns {
  client: boolean;
  category: boolean;
  project: boolean;
  status: boolean;
  deadline: boolean;
  team: boolean;
  actions: boolean;
}

export const DEFAULT_PROJECT_COLUMNS: ProjectVisibleColumns = {
  client: false,
  category: true,
  project: true,
  status: true,
  deadline: true,
  team: true,
  actions: true,
};

function getClientInitial(client?: string | null): string {
  if (!client || !client.trim()) return "?";
  return client.trim().charAt(0).toUpperCase();
}

const CLIENT_AVATAR_COLORS = [
  "bg-emerald-700 text-white",
  "bg-amber-700 text-white",
  "bg-indigo-600 text-white",
  "bg-rose-700 text-white",
  "bg-cyan-800 text-white",
  "bg-purple-700 text-white",
  "bg-teal-700 text-white",
];

function getClientAvatarColor(client?: string | null): string {
  if (!client) return "bg-muted text-muted-foreground";
  let hash = 0;
  for (let i = 0; i < client.length; i++) {
    hash = client.charCodeAt(i) + ((hash << 5) - hash);
  }
  return CLIENT_AVATAR_COLORS[Math.abs(hash) % CLIENT_AVATAR_COLORS.length];
}

type ProjectQuickUpdate = Partial<
  Pick<Project, "status" | "leader_id" | "deadline">
>;

interface ProjectTableRowProps {
  project: Project;
  people: User[];
  selected: boolean;
  canEditProject: boolean;
  visibleColumns?: ProjectVisibleColumns;
  onOpenDetail: (project: Project, tab?: "overview" | "edit") => void;
  onToggleSelect: (projectId: string) => void;
  onQuickUpdate: (projectId: string, update: ProjectQuickUpdate) => Promise<boolean>;
}

export function ProjectTableRow({
  project,
  people,
  selected,
  canEditProject,
  visibleColumns = DEFAULT_PROJECT_COLUMNS,
  onOpenDetail,
  onToggleSelect,
  onQuickUpdate,
}: ProjectTableRowProps) {
  const [savingField, setSavingField] = useState(false);
  const [editingField, setEditingField] = useState<
    "status" | "leader" | "deadline" | null
  >(null);
  const [deadlineDraft, setDeadlineDraft] = useState(
    project.deadline?.slice(0, 10) ?? "",
  );
  const timeLeft = calculateTimeLeft(project.deadline, project.project_type);
  const projectStatus = normalizeProjectStatus(project.status);
  const dueDate = project.deadline ? new Date(project.deadline) : null;
  const today = new Date();
  const calendarDaysUntilDeadline = dueDate
    ? Math.round((
        Date.UTC(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()) -
        Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
      ) / 86400000)
    : Infinity;
  const isActiveProject = !["delivered", "closed", "cancelled"].includes(projectStatus);
  const deadlineAlert =
    isActiveProject &&
    project.project_type !== "hourly_ongoing" &&
    Boolean(project.deadline) &&
    (timeLeft.urgencyLevel === "overdue" ||
      timeLeft.urgencyLevel === "today" ||
      calendarDaysUntilDeadline <= 2);
  const eligibleLeaders = people.filter((person) =>
    person.active &&
    ["admin", "project_leader", "leader", "manager"].includes(person.role.toLowerCase()),
  );
  const saveField = async (update: ProjectQuickUpdate) => {
    setSavingField(true);
    try {
      if (await onQuickUpdate(project.id, update)) setEditingField(null);
    } finally {
      setSavingField(false);
    }
  };

  useEffect(() => {
    if (!editingField) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(`[data-project-editor="${editingField}"]`)
      ) {
        return;
      }

      setEditingField(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditingField(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [editingField]);

  return (
    <tr
      className="project-list-row transition"
      data-status={projectStatus}
      data-urgency={deadlineAlert ? "alert" : "normal"}
      data-selected={selected}
    >
      {canEditProject && (
        <td className="py-3 pl-4 pr-2">
          <input
            type="checkbox"
            aria-label={`Select ${project.name}`}
            checked={selected}
            onChange={() => onToggleSelect(project.id)}
            className="rounded border-border text-primary focus:ring-primary"
          />
        </td>
      )}
      {visibleColumns.client && (
        <td className={`py-3 ${!canEditProject ? "pl-4 pr-3" : "px-3"}`}>
          <div className="flex items-center gap-2.5">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${getClientAvatarColor(project.client)}`}
              title={project.client || "No client specified"}
            >
              {getClientInitial(project.client)}
            </div>
            <span
              className="text-xs font-semibold text-foreground truncate max-w-[130px]"
              title={project.client || "No client specified"}
            >
              {project.client || "—"}
            </span>
          </div>
        </td>
      )}
      {visibleColumns.category && (
        <td className={`py-3 ${!canEditProject && !visibleColumns.client ? "pl-4 pr-3" : "px-3"}`}>
          <span
            className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted text-secondary-foreground border border-border truncate max-w-[150px]"
            title={
              project.type ||
              (project.project_type &&
              !["fixed_deadline", "hourly_ongoing"].includes(project.project_type)
                ? project.project_type
                : null) ||
              "General"
            }
          >
            {project.type ||
              (project.project_type &&
              !["fixed_deadline", "hourly_ongoing"].includes(project.project_type)
                ? project.project_type
                : null) ||
              "General"}
          </span>
        </td>
      )}
      {visibleColumns.project && (
        <td className={`py-3 ${!canEditProject && !visibleColumns.client && !visibleColumns.category ? "pl-4 pr-3" : "px-3"}`}>
          <button
            onClick={() => onOpenDetail(project, "overview")}
            className="project-title-button text-left group cursor-pointer"
          >
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getProjectTheme(project.id).hex }}
                />
                <span className="font-semibold text-foreground group-hover:text-primary transition text-sm">
                  {project.name}
                </span>
                {project.code && (
                  <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-muted text-muted-foreground">
                    {project.code}
                  </span>
                )}
                <BriefTag project={project} />
                <MilestoneTag projectId={project.id} />
              </div>
              {project.created_at && (
                <span className="text-[11px] font-normal text-muted-foreground pl-4.5">
                  Added {formatOrderAddedTime(project.created_at)}
                </span>
              )}
            </div>
          <span className="mt-1 flex flex-wrap gap-x-2 text-xs text-secondary-foreground sm:hidden">
              {visibleColumns.status && <span>{projectStatusLabel(project.status)}</span>}
              {visibleColumns.deadline && <span className={deadlineAlert?"text-red":""}>{dueDate ? dueDate.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"}) : "No deadline"}</span>}
            </span>
          </button>
        </td>
      )}
      {visibleColumns.status && (
        <td className={`py-3 px-3 ${editingField === "status" ? "project-cell-open" : ""}`}>
          <div className="project-cell-control" data-project-editor="status">
            {canEditProject ? (
              <button
                type="button"
                aria-label={`Edit status: ${projectStatusLabel(project.status)}`}
                aria-expanded={editingField === "status"}
                onClick={() => setEditingField(editingField === "status" ? null : "status")}
                className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-red-border cursor-pointer"
              >
                <Pill color={projectStatusColor(project.status)}>
                  {projectStatusLabel(project.status).toUpperCase()}
                </Pill>
              </button>
            ) : (
              <Pill color={projectStatusColor(project.status)}>
                {projectStatusLabel(project.status).toUpperCase()}
              </Pill>
            )}
            {editingField === "status" && (
              <div className="project-cell-editor">
                <label className="project-cell-editor__label" htmlFor={`status-${project.id}`}>
                  Project status
                </label>
                <select
                  id={`status-${project.id}`}
                  autoFocus
                  value={normalizeProjectStatus(project.status)}
                  disabled={savingField}
                  onChange={(event) => void saveField({ status: event.target.value })}
                  className="project-cell-editor__input"
                >
                  {PROJECT_STATUSES.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </td>
      )}
      {visibleColumns.deadline && (
        <td className="py-3 px-3">
          {project.project_type === "hourly_ongoing" ? (
            <span className="project-deadline-badge project-deadline-badge--none">
              {timeLeft.label}
            </span>
          ) : (
            <div className="project-cell-control" data-project-editor="deadline">
              <button
                type="button"
                aria-label={`Edit deadline: ${timeLeft.label}`}
                aria-expanded={editingField === "deadline"}
                title={project.deadline_from_milestone ? "Current milestone deadline. Change it in the Milestones box on the QA sheet." : undefined}
                onClick={() => {
                  if (canEditProject && !project.deadline_from_milestone) {
                    setDeadlineDraft(project.deadline?.slice(0, 10) ?? "");
                    setEditingField(editingField === "deadline" ? null : "deadline");
                  }
                }}
                className={`project-deadline-badge project-deadline-badge--${timeLeft.urgencyLevel} flex items-center gap-1.5 ${canEditProject && !project.deadline_from_milestone ? "cursor-pointer" : "cursor-default"}`}
              >
                <Clock size={12} className={deadlineAlert ? "text-amber" : "text-muted-foreground"} />
                {deadlineAlert && <AlertTriangle size={12} aria-hidden="true" />}
                <span className="font-semibold">{formatFiverrCountdown(project.deadline, project.project_type)}</span>
                <span className="text-[10px] opacity-60">({timeLeft.label})</span>
                {canEditProject && !project.deadline_from_milestone && <Edit2 size={11} className="opacity-60" aria-hidden="true" />}
              </button>
              {editingField === "deadline" && canEditProject && !project.deadline_from_milestone && (
                <div className="project-cell-editor">
                  <label className="project-cell-editor__label" htmlFor={`deadline-${project.id}`}>
                    Project deadline
                  </label>
                  <input
                    id={`deadline-${project.id}`}
                    type="date"
                    autoFocus
                    value={deadlineDraft}
                    disabled={savingField}
                    onChange={(event) => setDeadlineDraft(event.target.value)}
                    className="project-cell-editor__input"
                  />
                  <div className="project-cell-editor__actions">
                    <button
                      type="button"
                      disabled={savingField}
                      onClick={() => setEditingField(null)}
                      className="project-cell-editor__cancel"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingField}
                      onClick={() =>
                        void saveField({
                          deadline: deadlineDraft
                            ? new Date(`${deadlineDraft}T17:00:00`).toISOString()
                            : null,
                        })
                      }
                      className="project-cell-editor__save"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </td>
      )}
      {visibleColumns.team && (
        <td className={`py-3 px-3 ${editingField === "leader" ? "project-cell-open" : ""}`}>
          <div className="flex items-center gap-2">
            <TeamAvatarStack members={project.team ?? []} />
            {canEditProject ? (
              <div className="project-cell-control" data-project-editor="leader">
                <button
                  type="button"
                  aria-label={`Edit project leader: ${project.leader || "Unassigned"}`}
                  aria-expanded={editingField === "leader"}
                  onClick={() => setEditingField(editingField === "leader" ? null : "leader")}
                  className="project-cell-trigger text-xs font-semibold hover:text-primary"
                >
                  {project.leader || "Unassigned"}
                  <Edit2 size={11} aria-hidden="true" />
                </button>
                {editingField === "leader" && (
                  <div className="project-cell-editor">
                    <label className="project-cell-editor__label" htmlFor={`leader-${project.id}`}>
                      Project leader
                    </label>
                    <select
                      id={`leader-${project.id}`}
                      autoFocus
                      value={project.leader_id ?? ""}
                      disabled={savingField}
                      onChange={(event) => void saveField({ leader_id: event.target.value || null })}
                      className="project-cell-editor__input"
                    >
                      <option value="">Unassigned</option>
                      {project.leader_id && !eligibleLeaders.some((person) => person.id === project.leader_id) && (
                        <option value={project.leader_id}>{project.leader || "Current leader"}</option>
                      )}
                      {eligibleLeaders.map((person) => (
                        <option key={person.id} value={person.id}>{person.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <span className="text-xs font-medium text-secondary-foreground">{project.leader || "Unassigned"}</span>
            )}
          </div>
        </td>
      )}
      {visibleColumns.actions && (
        <td className="py-3 pr-4 text-right">
          <div className="project-row-actions flex items-center justify-end gap-1.5">
            <button
              type="button"
              aria-label={`View notes for ${project.name}`}
              title="View project notes & overview"
              onClick={() => onOpenDetail(project, "overview")}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-subtle transition cursor-pointer"
            >
              <FileText size={15} />
            </button>
            <button
              type="button"
              aria-label={`View ${project.name}`}
              title="View details"
              onClick={() => onOpenDetail(project, "overview")}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-subtle transition cursor-pointer"
            >
              <Eye size={15} />
            </button>
            {canEditProject && (
              <button
                type="button"
                aria-label={`Edit ${project.name}`}
                title="Edit project & team"
                onClick={() => onOpenDetail(project, "edit")}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-subtle transition cursor-pointer"
              >
                <Edit2 size={15} />
              </button>
            )}
          </div>
        </td>
      )}
    </tr>
  );
}
