import type { Task } from "@/lib/types";

export type TaskFocus = "active" | "overdue" | "today" | "review" | "blocked" | "unassigned";
export const TASK_FOCUS_LABELS: Record<TaskFocus, string> = {
  active: "All work", overdue: "Overdue tasks", today: "Due today", review: "Awaiting review", blocked: "Blocked tasks", unassigned: "Unassigned tasks",
};
export const STUDIO_TIME_ZONE = "Asia/Karachi";
const studioDayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: STUDIO_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
/** Calendar day (YYYY-MM-DD) in studio time. */
export function studioDay(value: number | string | Date) {
  return studioDayFormat.format(new Date(value));
}
// A date picked without a time is stored as midnight UTC (or a bare YYYY-MM-DD).
const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})(?:$|[T ]00:00(?::00(?:\.0+)?)?(?:Z|\+00(?::?00)?)$)/;
/** Exactly one of overdue / today / upcoming. Date-only deadlines last the whole day; timed ones pass at their time. */
export function dueState(due: string | null | undefined, now: number): "overdue" | "today" | "upcoming" | null {
  if (!due) return null;
  const dateOnly = DATE_ONLY.exec(due)?.[1];
  const time = Date.parse(due);
  if (!Number.isFinite(time)) return null;
  const today = studioDay(now);
  if (dateOnly) return dateOnly < today ? "overdue" : dateOnly === today ? "today" : "upcoming";
  if (time < now) return "overdue";
  return studioDay(time) === today ? "today" : "upcoming";
}
/**
 * Stored progress, or 100 for finished work. Never estimated. The column is NOT NULL DEFAULT 0, so a stored
 * 0 cannot be told apart from "never logged": no percentage is shown for it.
 */
export function recordedProgress(task: Task): number | null {
  if (["completed", "closed"].includes(taskStatus(task))) return 100;
  return task.completion_percentage ? task.completion_percentage : null;
}
export function taskStatus(task: Task) {
  return (task.status || task.state).toLowerCase().replaceAll(" ", "_");
}
export function isTaskActive(task: Task) {
  return !["completed", "closed", "cancelled"].includes(taskStatus(task));
}
export function matchesTaskFocus(task: Task, focus: TaskFocus, now: number) {
  if (focus === "active") return true;
  if (!isTaskActive(task)) return false;
  if (focus === "review") return taskStatus(task) === "in_review";
  if (focus === "blocked") return Boolean(task.blocked_reason?.trim());
  if (focus === "unassigned") return !task.assignee_id;
  // Submitted work is waiting on the reviewer, so it is not overdue or due for the assignee.
  if (taskStatus(task) === "in_review") return false;
  return dueState(task.due_at, now) === focus;
}
