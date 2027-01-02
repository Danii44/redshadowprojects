import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Search,
  ExternalLink,
  CalendarDays,
} from "lucide-react";
import { Menu } from "@base-ui/react/menu";
import type { Project, User } from "@/lib/types";
import { PROJECT_STATUSES } from "@/lib/constants";
import { AvatarGroup } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { getProjectTheme, isProjectInRevision, normalizeProjectStatus, formatOrderAddedTime } from "@/lib/utils";
import {
  dateLabel,
  daysLeft,
  filterProjects,
  projectCounts,
  projectProgress,
} from "./data";

const PAGE_SIZE = 15;
export function ProjectTable({
  projects,
  people,
  now,
  onSelect,
  onCalendar,
  personal = false,
  statusFilter,
  onStatusFilterChange,
}: {
  projects: Project[];
  people: User[];
  now: number;
  onSelect: (id: string) => void;
  onCalendar: () => void;
  personal?: boolean;
  statusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [internalStatus, setInternalStatus] = useState("all");
  const status = statusFilter !== undefined ? statusFilter : internalStatus;
  const setStatus = (next: string) => {
    setInternalStatus(next);
    onStatusFilterChange?.(next);
  };
  const [track, setTrack] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<"name" | "deadline" | "created_desc" | "created_asc" | null>(null);
  const filtered = useMemo(() => {
    const rows = filterProjects(projects, query, status).filter(project =>
      track === "all" || (track === "fixed" ? project.project_type !== "hourly_ongoing" && Boolean(project.deadline || project.deadline_from_milestone) : project.project_type === "hourly_ongoing" || !(project.deadline || project.deadline_from_milestone)),
    );
    if (sort === "name") rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "created_desc")
      rows.sort(
        (a, b) =>
          (b.created_at ? new Date(b.created_at).getTime() : 0) -
          (a.created_at ? new Date(a.created_at).getTime() : 0),
      );
    else if (sort === "created_asc")
      rows.sort(
        (a, b) =>
          (a.created_at ? new Date(a.created_at).getTime() : Infinity) -
          (b.created_at ? new Date(b.created_at).getTime() : Infinity),
      );
    else if (sort === "deadline" || status === "priority")
      rows.sort(
        (a, b) =>
          (a.deadline ? new Date(a.deadline).getTime() : Infinity) -
          (b.deadline ? new Date(b.deadline).getTime() : Infinity),
      );
    return rows;
  }, [projects, query, status, track, sort]);
  const priorityCount = useMemo(() => {
    return projects.filter((p) => {
      if (isProjectInRevision(p)) return false;
      const normStatus = normalizeProjectStatus(p.status);
      const isAct = !["delivered", "closed", "cancelled"].includes(normStatus);
      const prio = (p.priority || "").toLowerCase();
      const isLate = Boolean(p.deadline) && new Date(p.deadline!).getTime() < now;
      const isOpenOrInProgress = normStatus === "open" || normStatus === "in_progress";
      return isAct && (isOpenOrInProgress || prio === "critical" || prio === "high" || isLate);
    }).length;
  }, [projects, now]);

  const counts = useMemo(() => projectCounts(projects), [projects]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const rows = filtered.slice(start, start + PAGE_SIZE);
  const selectedProjects = projects.filter((project) =>
    selected.has(project.id),
  );
  const toggle = (id: string) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <section
      className="studio-panel studio-project-table"
      id="studio-project-table"
      aria-label={personal ? "My projects" : "All projects"}
    >
      <div className="studio-panel-heading flex-wrap gap-3">
        <div>
          <h2>{personal ? "My Projects" : "Priority Projects"}</h2>
          <p>{personal ? "Your assigned deliverables and priority tasks." : "Active priority deliverables and timelines across All Projects."}</p>
        </div>
        <div className="studio-table-controls">
          <select
            aria-label="Sort orders"
            value={sort ?? ""}
            onChange={(event) => {
              setSort((event.target.value as "name" | "deadline" | "created_desc" | "created_asc") || null);
              setPage(1);
            }}
          >
            <option value="">Sort: Default</option>
            <option value="created_desc">Time Added (Newest First)</option>
            <option value="created_asc">Time Added (Oldest First)</option>
            <option value="deadline">Due Date (Soonest)</option>
            <option value="name">Name (A → Z)</option>
          </select>
          <select aria-label="Filter project tracking" value={track} onChange={event => { setTrack(event.target.value); setPage(1); }}>
            <option value="all">All tracks</option>
            <option value="fixed">Fixed deadline</option>
            <option value="ongoing">Hourly / Ongoing</option>
          </select>
          <div className="studio-table-search">
          <Search size={16} />
          <input
            aria-label="Search dashboard projects"
            placeholder="Search projects…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
        </div></div>
      </div>
      <div className="studio-filters" aria-label="Filter projects by status">
        <button
          aria-pressed={status === "priority"}
          onClick={() => {
            setStatus("priority");
            setTrack("all");
            setPage(1);
          }}
        >
          Priority <span>{priorityCount}</span>
        </button>
        <button
          aria-pressed={status === "all"}
          onClick={() => {
            setStatus("all");
            setTrack("all");
            setPage(1);
          }}
        >
          All <span>{projects.length}</span>
        </button>
        <button
          aria-pressed={status === "active"}
          onClick={() => {
            setStatus("active");
            setTrack("all");
            setPage(1);
          }}
        >
          Active{" "}
          <span>
            {
              projects.filter(
                (p) =>
                  !["delivered", "closed", "cancelled"].includes(
                    p.status ? p.status.toLowerCase() : "open",
                  ),
              ).length
            }
          </span>
        </button>
        {PROJECT_STATUSES.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={status === key}
            onClick={() => {
              setStatus(key);
              setPage(1);
            }}
          >
            {label}
            <span>{counts[key]}</span>
          </button>
        ))}
      </div>
      {selectedProjects.length > 0 && (
        <div className="studio-selection">
          <span>{selectedProjects.length} selected</span>
          <button
            className="studio-link"
            onClick={() => {
              const header = [
                "Project",
                "Status",
                "Phase",
                "Start Date",
                "Deadline",
                "Progress",
              ];
              const data = selectedProjects.map((project) => [
                project.name,
                project.status,
                project.phase,
                project.start_date ?? "",
                project.deadline ?? "",
                projectProgress(project) ?? "",
              ]);
              const quote = (value: unknown) => {
                const text = String(value);
                return `"${(/^[=+@\-\t\r]/.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
              };
              const csv = [header, ...data]
                .map((row) => row.map(quote).join(","))
                .join("\r\n");
              const url = URL.createObjectURL(
                new Blob([csv], { type: "text/csv;charset=utf-8" }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = "red-shadow-projects.csv";
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            Export selected
          </button>
          <button
            className="studio-link"
            onClick={() => setSelected(new Set())}
          >
            Clear
          </button>
        </div>
      )}
      <p className="px-4 pb-1 text-xs text-muted-foreground xl:hidden">Scroll the table sideways for dates and actions.</p>
      <div className="studio-table-scroll" role="region" aria-label="Projects table" tabIndex={0}>
        <table>
          <caption className="sr-only">
            Studio projects with assignments, status, dates and recorded
            progress
          </caption>
          <thead>
            <tr>
              <th className="studio-checkbox-cell">
                <input
                  type="checkbox"
                  aria-label="Select all projects on this page"
                  aria-checked={
                    rows.some((project) => selected.has(project.id)) &&
                    !rows.every((project) => selected.has(project.id))
                      ? "mixed"
                      : rows.length > 0 &&
                        rows.every((project) => selected.has(project.id))
                  }
                  checked={
                    rows.length > 0 &&
                    rows.every((project) => selected.has(project.id))
                  }
                  onChange={(event) =>
                    setSelected((previous) => {
                      const next = new Set(previous);
                      rows.forEach((project) =>
                        event.target.checked
                          ? next.add(project.id)
                          : next.delete(project.id),
                      );
                      return next;
                    })
                  }
                />
              </th>
              <th scope="col">#</th>
              <th
                scope="col"
                aria-sort={sort === "name" ? "ascending" : "none"}
              >
                <button
                  className="studio-sort"
                  onClick={() => setSort(sort === "name" ? null : "name")}
                >
                  Project name <ArrowUpDown size={12} />
                </button>
              </th>
              <th scope="col">Assigned</th>
              <th scope="col">Phase / Status</th>
              <th scope="col" className="studio-col-wide">Start date</th>
              <th
                scope="col"
                aria-sort={sort === "deadline" ? "ascending" : "none"}
              >
                <button
                  className="studio-sort"
                  onClick={() =>
                    setSort(sort === "deadline" ? null : "deadline")
                  }
                >
                  Deadline <ArrowUpDown size={12} />
                </button>
              </th>
              <th scope="col">Days left</th>
              <th scope="col">Progress</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((project, index) => {
              const progress = projectProgress(project),
                due = daysLeft(project, now);
              return (
                <tr key={project.id} data-selected={selected.has(project.id)}>
                  <td className="studio-checkbox-cell">
                    <input
                      type="checkbox"
                      checked={selected.has(project.id)}
                      aria-label={`Select ${project.name}`}
                      onChange={() => toggle(project.id)}
                    />
                  </td>
                  <td className="studio-meta">{start + index + 1}</td>
                  <td>
                    <button
                      className="studio-project-name flex items-center gap-2"
                      onClick={() => onSelect(project.id)}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: getProjectTheme(project.id).hex }}
                      />
                      <span>{project.name}</span>
                    </button>
                    {project.code && (
                      <p className="studio-meta">{project.code}</p>
                    )}
                    {project.created_at && (
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Added {formatOrderAddedTime(project.created_at)}
                      </p>
                    )}
                  </td>
                  <td>
                    <AvatarGroup project={project} people={people} />
                  </td>
                  <td>
                    <StatusBadge status={project.status} />
                    <p className="studio-meta mt-1">{project.phase}</p>
                  </td>
                  <td className="studio-col-wide studio-table-date">
                    {dateLabel(project.start_date)}
                  </td>
                  <td className="studio-table-date">
                    {dateLabel(project.deadline)}
                  </td>
                  <td>
                    <span
                      className={`studio-deadline-label ${due.urgent ? "is-overdue" : ""}`}
                    >
                      {due.label}
                    </span>
                  </td>
                  <td>
                    {progress === null ? (
                      <span className="studio-meta">Not recorded</span>
                    ) : (
                      <div className="studio-progress">
                        <span>{progress}%</span>
                        <progress
                          aria-label={`${project.name} completion`}
                          max={100}
                          value={progress}
                        />
                      </div>
                    )}
                  </td>
                  <td>
                    <div className="flex items-center gap-1">
                      <button
                        className="studio-table-view"
                        onClick={() => onSelect(project.id)}
                      >
                        View
                      </button>
                      <Menu.Root>
                        <Menu.Trigger
                          className="studio-icon-button"
                          aria-label={`More actions for ${project.name}`}
                          title={`More actions for ${project.name}`}
                        >
                          <MoreHorizontal size={17} />
                        </Menu.Trigger>
                        <Menu.Portal>
                          <Menu.Positioner
                            sideOffset={6}
                            align="end"
                            className="z-50"
                          >
                            <Menu.Popup className="studio-menu">
                              <Menu.Item
                                className="studio-menu-item"
                                onClick={() => onSelect(project.id)}
                              >
                                <ExternalLink size={15} />
                                Open project details
                              </Menu.Item>
                              <Menu.Item
                                className="studio-menu-item"
                                onClick={onCalendar}
                              >
                                <CalendarDays size={15} />
                                View calendar
                              </Menu.Item>
                            </Menu.Popup>
                          </Menu.Positioner>
                        </Menu.Portal>
                      </Menu.Root>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={10}>
                  <div className="studio-empty">
                    No projects match these filters.
                    <button
                      className="studio-link"
                      onClick={() => {
                        setQuery("");
                        setStatus("all");
                        setPage(1);
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="studio-pagination">
        <span>
          Showing {filtered.length ? start + 1 : 0}–
          {Math.min(start + PAGE_SIZE, filtered.length)} of {filtered.length}{" "}
          projects
        </span>
        <nav aria-label="Project pagination">
          <button
            disabled={currentPage === 1}
            aria-label="Previous project page"
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          {Array.from({ length: pages }, (_, index) => index + 1)
            .filter(
              (number) =>
                number === 1 ||
                number === pages ||
                Math.abs(number - currentPage) <= 1,
            )
            .map((number, index, list) => (
              <span key={number} className="flex items-center">
                {index > 0 && number - list[index - 1] > 1 && (
                  <span className="px-1">…</span>
                )}
                <button
                  aria-current={number === currentPage ? "page" : undefined}
                  onClick={() => setPage(number)}
                >
                  {number}
                </button>
              </span>
            ))}
          <button
            disabled={currentPage === pages}
            aria-label="Next project page"
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </nav>
      </div>
    </section>
  );
}
