import type { ProjectStatus } from "@/lib/types";

export type ProjectTabKey =
  | "priority"
  | "active"
  | "late"
  | "delivered"
  | "closed"
  | "cancelled"
  | "all"
  | ProjectStatus;

interface ProjectStatusTabsProps {
  statusCounts: Record<string, number>;
  statusFilter: ProjectTabKey;
  onChange: (next: ProjectTabKey) => void;
}

export function ProjectStatusTabs({
  statusCounts,
  statusFilter,
  onChange,
}: ProjectStatusTabsProps) {
  const fiverrTabs: { key: ProjectTabKey; label: string; count: number }[] = [
    { key: "priority", label: "Priority", count: statusCounts.priority ?? 0 },
    { key: "active", label: "Active", count: statusCounts.active ?? 0 },
    { key: "late", label: "Late", count: statusCounts.late ?? 0 },
    { key: "delivered", label: "Delivered", count: statusCounts.delivered ?? 0 },
    { key: "closed", label: "Completed", count: statusCounts.closed ?? 0 },
    { key: "cancelled", label: "Cancelled", count: statusCounts.cancelled ?? 0 },
    { key: "all", label: "All", count: statusCounts.all ?? 0 },
  ];

  const workflowSubTabs: { key: ProjectStatus; label: string; count: number }[] = [
    { key: "in_progress", label: "In Progress", count: statusCounts.in_progress ?? 0 },
    { key: "in_review", label: "In Review", count: statusCounts.in_review ?? 0 },
    { key: "revisions", label: "Revisions", count: statusCounts.revisions ?? 0 },
    { key: "on_hold", label: "On Hold", count: statusCounts.on_hold ?? 0 },
  ];

  return (
    <div className="status-strip flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
      {/* Primary Fiverr Style Filter Pills */}
      {fiverrTabs.map(({ key, label, count }) => {
        const isActive = statusFilter === key;
        return (
          <button
            key={key}
            aria-pressed={isActive}
            onClick={() => onChange(key)}
            className={`shrink-0 flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
              isActive
                ? "bg-[#7C6AF2]/20 text-[#7C6AF2] border border-[#7C6AF2] shadow-xs"
                : "bg-card text-muted-foreground border border-border hover:bg-subtle hover:text-foreground"
            }`}
          >
            <span>{label}</span>
            <span
              className={`text-[11px] font-normal ${
                isActive ? "text-[#7C6AF2]" : "text-muted-foreground/80"
              }`}
            >
              ({count})
            </span>
          </button>
        );
      })}

      <div className="h-4 w-px bg-border mx-1 shrink-0" />

      {/* Granular workflow stage filters */}
      {workflowSubTabs.map(({ key, label, count }) => {
        const isActive = statusFilter === key;
        return (
          <button
            key={key}
            aria-pressed={isActive}
            onClick={() => onChange(key)}
            className={`shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
              isActive
                ? "bg-[#7C6AF2]/20 text-[#7C6AF2] border border-[#7C6AF2]"
                : "bg-card/50 text-muted-foreground/80 border border-border/60 hover:bg-subtle hover:text-foreground"
            }`}
          >
            <span>{label}</span>
            <span className="text-[11px] font-normal opacity-70">({count})</span>
          </button>
        );
      })}
    </div>
  );
}
