import { AlertTriangle, Edit2, Eye } from "lucide-react";
import { useEffect, useState } from "react";
import { Pill } from "@/components/ui/pill";
import { PROJECT_STATUSES } from "@/lib/constants";
import type { Project, User } from "@/lib/types";
import {
  calculateTimeLeft,
  normalizeProjectStatus,
  projectStatusColor,
  projectStatusLabel,
} from "@/lib/utils";
import { TeamAvatarStack } from "./team-avatar-stack";

type ProjectQuickUpdate = Partial<
  Pick<Project, "status" | "leader_id" | "deadline">
>;

interface ProjectTableRowProps {
  project: Project;
  people: User[];
  selected: boolean;
  canEditProject: boolean;
  onOpenDetail: (project: Project, tab?: "overview" | "edit") => void;
  onToggleSelect: (projectId: string) => void;
  onQuickUpdate: (projectId: string, update: ProjectQuickUpdate) => Promise<boolean>;
}

export function ProjectTableRow({
  project,
  people,
  selected,
  canEditProject,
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
            className="rounded border-border text-red focus:ring-red"
          />
        </td>
      )}
      <td className={`py-3 ${canEditProject ? "px-3" : "pl-4 pr-3"}`}>
        <button
          onClick={() => onOpenDetail(project, "overview")}
          className="text-left group cursor-pointer"
        >
          <span className="font-semibold text-foreground group-hover:text-red transition text-sm">
            {project.name}
          </span>
          {project.client && (
            <span className="text-xs text-muted-foreground block font-medium">
              {project.client}
            </span>
          )}
        </button>
      </td>
      <td className={`py-3 px-3 ${editingField === "status" ? "project-cell-open" : ""}`}>
        <div className="project-cell-control" data-project-editor="status">
          {canEditProject ? (
            <button
              type="button"
              aria-label={`Edit status: ${projectStatusLabel(project.status)}`}
              aria-expanded={editingField === "status"}
              onClick={() => setEditingField(editingField === "status" ? null : "status")}
              className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-red-border"
            >
              <Pill color={projectStatusColor(project.status)}>
                {projectStatusLabel(project.status)}
              </Pill>
            </button>
          ) : (
            <Pill color={projectStatusColor(project.status)}>
              {projectStatusLabel(project.status)}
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
      <td className="py-3 px-3 font-semibold text-secondary-foreground">{project.phase}</td>
      <td className={`py-3 px-3 font-semibold text-foreground ${editingField === "leader" ? "project-cell-open" : ""}`}>
        {canEditProject ? (
        <div className="project-cell-control" data-project-editor="leader">
            <button
              type="button"
              aria-label={`Edit project leader: ${project.leader || "Unassigned"}`}
              aria-expanded={editingField === "leader"}
              onClick={() => setEditingField(editingField === "leader" ? null : "leader")}
              className="project-cell-trigger"
            >
              {project.leader || "Unassigned"}
              <Edit2 size={12} aria-hidden="true" />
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
          project.leader || "Unassigned"
        )}
      </td>
      <td className={`py-3 px-3 ${editingField === "deadline" ? "project-cell-open" : ""}`}>
        {canEditProject ? (
          <button
            type="button"
            onClick={() => onOpenDetail(project, "edit")}
            aria-label={`Edit team members for ${project.name}`}
            title="Edit team members"
            className="rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-red-border"
          >
            <TeamAvatarStack members={project.team ?? []} />
            <span className="ml-1 text-xs font-medium text-secondary-foreground">Edit</span>
          </button>
        ) : (
          <TeamAvatarStack members={project.team ?? []} />
        )}
      </td>
      {canEditProject && (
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
                onClick={() => {
                  setDeadlineDraft(project.deadline?.slice(0, 10) ?? "");
                  setEditingField(editingField === "deadline" ? null : "deadline");
                }}
                className={`project-deadline-badge project-deadline-badge--${timeLeft.urgencyLevel}`}
              >
                {deadlineAlert && <AlertTriangle size={13} aria-hidden="true" />}
                {timeLeft.label}
                <Edit2 size={12} aria-hidden="true" />
              </button>
              {editingField === "deadline" && (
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
      <td className="py-3 pr-4 text-right">
        <div className="project-row-actions">
          <button
            type="button"
            aria-label={`View ${project.name}`}
            title="View project"
            onClick={() => onOpenDetail(project, "overview")}
          >
            <Eye size={16} />
          </button>
          {canEditProject && (
            <button
              type="button"
              aria-label={`Edit ${project.name}`}
              title="Edit project and team"
              onClick={() => onOpenDetail(project, "edit")}
            >
              <Edit2 size={16} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}
