import { normalizeProjectStatus } from "@/lib/utils";
import { PROJECT_STATUSES } from "@/lib/constants";

const TASK_STATUS_CLASSES: Record<string, string> = {
  open: "open",
  in_progress: "in_progress",
  in_review: "in_review",
  in_revision: "revisions",
  revisions: "revisions",
  completed: "delivered",
  closed: "closed",
  cancelled: "cancelled",
  blocked: "blocked",
  overdue: "overdue",
};

export function StatusBadge({
  status = "open",
  task = false,
}: {
  status?: string;
  task?: boolean;
}) {
  const key = status.toLowerCase().replaceAll(" ", "_");
  const normalized = normalizeProjectStatus(
    key === "in_revision"
      ? "revisions"
      : key === "completed"
        ? "delivered"
        : key,
  );
  const statusClass = task
    ? TASK_STATUS_CLASSES[key] ?? "unknown"
    : key === "overdue"
      ? "overdue"
      : normalized;
  const label = key === "overdue" ? "Overdue" : task
    ? status
        .replaceAll("_", " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase())
    : (PROJECT_STATUSES.find(([value]) => value === normalized)?.[1] ?? status);
  return (
    <span
      className={`studio-status studio-status--${statusClass}`}
    >
      <span aria-hidden="true" />
      {label}
    </span>
  );
}
