import type { SupabaseClient } from "@supabase/supabase-js";
import {
  LEGACY_PROJECT_STATUSES,
  PROJECT_STATUSES,
} from "./constants";
import type { ProjectStatus, Role } from "./types";

export async function updateTaskWithFallback(
  supabase: SupabaseClient,
  taskId: string | number,
  payload: Record<string, unknown>,
) {
  const initialUpdate = await supabase
    .from("tasks")
    .update(payload)
    .eq("id", taskId).select("id").single();

  // Team members may not write task rows directly (RLS returns 0 rows →
  // PGRST116 "Cannot coerce the result to a single JSON object"). For status
  // moves they are allowed to make (start work / send for review) use the
  // log_task_progress RPC instead – the same route as "Log progress".
  if (initialUpdate.error?.code === "PGRST116") {
    const status = payload.status;
    if (status === "in_progress" || status === "in_review") {
      const { data: fresh } = await supabase
        .from("tasks")
        .select("updated_at,completion_percentage,project_id")
        .eq("id", taskId)
        .maybeSingle();
      if (fresh) {
        const wanted = Number(payload.completion_percentage ?? fresh.completion_percentage) || 0;
        // in_progress must stay below 100, otherwise the RPC sends a project task to review
        const pct = status === "in_progress" ? Math.min(99, Math.max(0, wanted)) : Math.max(0, Math.min(100, wanted));
        const rpc = await supabase.rpc("log_task_progress", {
          tid: taskId,
          pct,
          hours: 0,
          details: status === "in_review" ? "Submitted for review" : "Started work",
          obstacle: "",
          submit_review: status === "in_review",
          expected_at: fresh.updated_at,
        });
        if (!rpc.error) return { data: { id: taskId }, error: null };
        return { data: null, error: rpc.error };
      }
    }
    return {
      data: null,
      error: { ...initialUpdate.error, message: "Not allowed – only the team lead can change this task. Use Log progress / Submit for review." },
    };
  }

  if (!initialUpdate.error || !initialUpdate.error.message.toLowerCase().includes("completion_percentage")) {
    return initialUpdate;
  }

  const fallbackPayload = { ...payload };
  delete fallbackPayload.completion_percentage;

  return await supabase
    .from("tasks")
    .update(fallbackPayload)
    .eq("id", taskId).select("id").single();
}

/**
 * When a task is assigned to a person, if its parent project is in "open" status,
 * automatically advance the project status to "in_progress".
 */
export async function syncProjectStatusOnTaskAssignment(
  supabase: SupabaseClient | null | undefined,
  projectId?: string | null,
  assigneeId?: string | null,
) {
  if (!supabase || !projectId || !assigneeId) return;
  try {
    // 1. Check if the project is currently in 'open' status (case-insensitive)
    const { data: project } = await supabase
      .from("projects")
      .select("id, status")
      .eq("id", projectId)
      .maybeSingle();

    if (project && normalizeProjectStatus(project.status) === "open") {
      await supabase
        .from("projects")
        .update({
          status: "in_progress",
          updated_at: new Date().toISOString(),
        })
        .eq("id", projectId);
    }
  } catch {
    // Ignore network or permission errors
  }
}

/** Normalize any status string (including legacy values) to a canonical ProjectStatus */
export function normalizeProjectStatus(
  status?: string | null,
): ProjectStatus {
  if (!status) return "open";
  const normalized = LEGACY_PROJECT_STATUSES[status] ?? status;
  return PROJECT_STATUSES.some(([value]) => value === normalized)
    ? (normalized as ProjectStatus)
    : "open";
}

/** Check whether a project/order is currently in revision or review */
export function isProjectInRevision(project?: {
  status?: string | null;
  revisions?: Array<{ state?: string | null }> | null;
} | null): boolean {
  if (!project) return false;
  const normStatus = normalizeProjectStatus(project.status);
  const rawStatus = (project.status || "").toLowerCase();

  const isRevisionStatus =
    normStatus === "revisions" ||
    normStatus === "in_review" ||
    rawStatus.includes("revision") ||
    rawStatus.includes("review") ||
    rawStatus === "waiting_client";

  const hasActiveChildRevision = Boolean(
    project.revisions?.some(
      (rev) =>
        rev.state &&
        rev.state !== "approved" &&
        rev.state !== "closed" &&
        rev.state !== "completed" && rev.state !== "cancelled",
    ),
  );

  return isRevisionStatus || hasActiveChildRevision;
}

/** Get the human-readable label for a project status */
export function projectStatusLabel(status?: string | null): string {
  const normalized = normalizeProjectStatus(status);
  return (
    PROJECT_STATUSES.find(([value]) => value === normalized)?.[1] ?? "Open"
  );
}

/** Get a color key (for Pill) for a project status */
export function projectStatusColor(status?: string | null): string {
  const normalized = normalizeProjectStatus(status);
  if (["in_review", "revisions"].includes(normalized)) return "purple";
  if (normalized === "on_hold") return "amber";
  if (["delivered", "closed"].includes(normalized)) return "green";
  if (normalized === "cancelled") return "slate";
  if (normalized === "in_progress") return "blue";
  return "slate";
}

/** Get Tailwind highlight classes for a project status */
export function projectStatusHighlight(status?: string | null): string {
  const normalized = normalizeProjectStatus(status);
  switch (normalized) {
    case "open":
      return "border-border bg-muted text-secondary-foreground";
    case "in_progress":
      return "border-blue-border bg-blue-soft text-blue";
    case "in_review":
      return "border-purple-border bg-purple-soft text-purple";
    case "revisions":
      return "border-purple-border bg-purple-soft text-purple";
    case "on_hold":
      return "border-amber-border bg-amber-soft text-amber";
    case "delivered":
      return "border-green-border bg-green-soft text-green";
    case "closed":
      return "border-border bg-muted text-foreground";
    case "cancelled":
      return "border-border bg-subtle text-muted-foreground";
    default:
      return "border-red-border bg-red-soft text-red";
  }
}

/** Format an ISO timestamp into a human-readable "Added" time label (e.g. "Today at 3:15 PM") */
export function formatOrderAddedTime(isoString?: string | null): string {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";

  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const timeStr = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  if (isToday) return `Today at ${timeStr}`;

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday at ${timeStr}`;

  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${timeStr}`;
}

/** Calculate human readable time left or overdue string with urgency colors */
export function calculateTimeLeft(
  deadline?: string | null,
  projectType?: string | null,
): {
  label: string;
  tone: string;
  bgClass: string;
  borderClass: string;
  badgeClass: string;
  urgencyLevel: "overdue" | "today" | "soon" | "normal" | "none";
} {
  if (projectType === "hourly_ongoing") {
    return {
      label: "Hourly / Retainer",
      tone: "text-blue font-bold",
      bgClass: "bg-blue-soft hover:bg-blue-soft",
      borderClass: "border-l-4 border-l-blue",
      badgeClass: "bg-blue-soft text-blue border border-blue-border font-bold",
      urgencyLevel: "none",
    };
  }

  if (!deadline) {
    return {
      label: "No deadline",
      tone: "text-muted-foreground font-medium",
      bgClass: "bg-transparent",
      borderClass: "border-l-4 border-l-transparent",
      badgeClass: "bg-muted text-secondary border border-border font-medium",
      urgencyLevel: "none",
    };
  }

  const deadlineTime = new Date(deadline).getTime();
  const diffMs = deadlineTime - Date.now();
  const diffHours = diffMs / (1000 * 60 * 60);
  const dueDate = new Date(deadline);
  const today = new Date(Date.now());
  const diffDays = Math.round((
    Date.UTC(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()) -
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  ) / 86400000);
  const overdueDays = Math.abs(diffDays);
  const isDueToday =
    dueDate.getFullYear() === today.getFullYear() &&
    dueDate.getMonth() === today.getMonth() &&
    dueDate.getDate() === today.getDate();

  if (diffMs < 0) {
    return {
      label: Math.abs(diffHours) < 24 ? "Overdue" : `${overdueDays}d overdue`,
      tone: "text-amber font-bold",
      bgClass: "bg-amber-soft hover:bg-amber-soft",
      borderClass: "border-l-4 border-l-amber",
      badgeClass: "bg-amber-soft text-amber border border-amber-border font-bold",
      urgencyLevel: "overdue",
    };
  }

  if (isDueToday) {
    return {
      label: "Due today",
      tone: "text-red font-bold",
      bgClass: "bg-red-soft hover:bg-red-soft",
      borderClass: "border-l-4 border-l-red",
      badgeClass: "bg-red-soft text-red border border-red-border font-bold",
      urgencyLevel: "today",
    };
  }

  if (diffDays <= 2) {
    return {
      label: `${diffDays}d left`,
      tone: "text-orange font-bold",
      bgClass: "bg-orange-soft hover:bg-orange-soft",
      borderClass: "border-l-4 border-l-orange",
      badgeClass: "bg-orange-soft text-orange border border-orange-border font-bold",
      urgencyLevel: "soon",
    };
  }

  return {
    label: `${diffDays}d left`,
    tone: "text-secondary font-semibold",
    bgClass: "bg-card hover:bg-subtle",
    borderClass: "border-l-4 border-l-transparent",
    badgeClass: "bg-muted text-foreground border border-border font-semibold",
    urgencyLevel: "normal",
  };
}

/** Get a text color class based on how close a deadline is */
export function deadlineTone(
  value?: string | null,
  projectType?: string | null,
): string {
  if (projectType === "hourly_ongoing") return "text-blue font-semibold";
  if (!value) return "text-muted-foreground";
  const hours = (new Date(value).getTime() - Date.now()) / 3600000;
  if (hours < 0) return "text-red font-semibold";
  if (hours <= 24) return "text-red font-semibold";
  if (hours <= 48) return "text-amber font-semibold";
  return "text-muted-foreground";
}

/** Format a countdown string similar to Fiverr (e.g. 8d, 10h) */
export function formatFiverrCountdown(
  deadline?: string | null,
  projectType?: string | null,
): string {
  if (projectType === "hourly_ongoing") return "Ongoing";
  if (!deadline) return "No deadline";
  const deadlineMs = new Date(deadline).getTime();
  const diffMs = deadlineMs - Date.now();
  const absMs = Math.abs(diffMs);
  const totalHours = absMs / (1000 * 60 * 60);
  const days = Math.floor(totalHours / 24);
  const hours = Math.floor(totalHours % 24);
  if (diffMs < 0) {
    return days > 0 ? `${days}d, ${hours}h late` : `${hours}h late`;
  }
  return days > 0 ? `${days}d, ${hours}h` : `${hours}h left`;
}

/** Check if a project is past its deadline */
export function isProjectLate(
  deadline?: string | null,
  projectType?: string | null,
): boolean {
  if (projectType === "hourly_ongoing" || !deadline) return false;
  return new Date(deadline).getTime() < Date.now();
}

/** Parse any role value into the canonical Role type */
export function getAppRole(value: unknown): Role {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("-", "_")
    .replaceAll(" ", "_");
  if (normalized === "admin") return "Admin";
  if (normalized === "project_leader" || normalized === "leader")
    return "Project Leader";
  return "Team Member";
}

/** Whether the given role can edit projects and tasks */
export function canEdit(role: Role): boolean {
  return role === "Admin" || role === "Operations Lead" || role === "Project Leader";
}

/** Whether the given role can change task status */
export function canChangeStatus(role: Role): boolean {
  return role === "Admin" || role === "Operations Lead" || role === "Project Leader" || role === "Team Member";
}

/** Derive initials from a full name (e.g. "Danish R." → "DR") */
export function getInitials(name?: string | null): string {
  if (!name) return "";
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export interface ProjectColorTheme {
  name: string;
  hex: string;
  bgHex: string;
  borderHex: string;
  badgeClass: string;
  dotClass: string;
  barClass: string;
}

export const PROJECT_COLOR_PALETTES: ProjectColorTheme[] = [
  {
    name: "purple",
    hex: "#7C6AF2",
    bgHex: "#27233D",
    borderHex: "#533E66",
    badgeClass: "bg-purple-soft text-purple border-purple-border",
    dotClass: "bg-[#7C6AF2]",
    barClass: "bg-[#7C6AF2]/20 border-l-[#7C6AF2] text-[#C3A6E9]",
  },
  {
    name: "blue",
    hex: "#3B82F6",
    bgHex: "#1E2838",
    borderHex: "#3B4E6D",
    badgeClass: "bg-blue-soft text-blue border-blue-border",
    dotClass: "bg-[#3B82F6]",
    barClass: "bg-[#3B82F6]/20 border-l-[#3B82F6] text-[#A5C5F5]",
  },
  {
    name: "cyan",
    hex: "#06B6D4",
    bgHex: "#1C2E34",
    borderHex: "#33535A",
    badgeClass: "bg-cyan-soft text-cyan border-cyan-border",
    dotClass: "bg-[#06B6D4]",
    barClass: "bg-[#06B6D4]/20 border-l-[#06B6D4] text-[#8FD0DC]",
  },
  {
    name: "green",
    hex: "#10B981",
    bgHex: "#1C2E24",
    borderHex: "#355642",
    badgeClass: "bg-green-soft text-green border-green-border",
    dotClass: "bg-[#10B981]",
    barClass: "bg-[#10B981]/20 border-l-[#10B981] text-[#93D3B2]",
  },
  {
    name: "amber",
    hex: "#F59E0B",
    bgHex: "#322B1C",
    borderHex: "#5E5132",
    badgeClass: "bg-amber-soft text-amber border-amber-border",
    dotClass: "bg-[#F59E0B]",
    barClass: "bg-[#F59E0B]/20 border-l-[#F59E0B] text-[#EBC47B]",
  },
  {
    name: "rose",
    hex: "#F43F5E",
    bgHex: "#361F25",
    borderHex: "#523138",
    badgeClass: "bg-red-soft text-red border-red-border",
    dotClass: "bg-[#F43F5E]",
    barClass: "bg-[#F43F5E]/20 border-l-[#F43F5E] text-[#FFACB2]",
  },
  {
    name: "indigo",
    hex: "#6366F1",
    bgHex: "#22233D",
    borderHex: "#45466A",
    badgeClass: "bg-purple-soft text-purple border-purple-border",
    dotClass: "bg-[#6366F1]",
    barClass: "bg-[#6366F1]/20 border-l-[#6366F1] text-[#C3A6E9]",
  },
];

/** Return a persistent deterministic color palette for a project */
export function getProjectTheme(projectId?: string | null): ProjectColorTheme {
  if (!projectId) return PROJECT_COLOR_PALETTES[0];
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) {
    hash = (hash << 5) - hash + projectId.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % PROJECT_COLOR_PALETTES.length;
  return PROJECT_COLOR_PALETTES[index];
}
