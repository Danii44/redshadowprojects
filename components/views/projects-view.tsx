import { localDateInput } from "@/lib/local-date";
import { withMilestoneDeadline } from "@/lib/milestone-deadline";
import { useQueueField, rememberProject, projectFromHistory } from "@/hooks/use-workspace-view";
import { ProjectReviews,type ReviewLink } from "./project-reviews";
import React, { useEffect, useRef, useState } from "react";
import { ArrowUpDown, Plus, Search, SlidersHorizontal } from "lucide-react";
import type { Project, Role, Team, TeamMember, Task, User } from "@/lib/types";
import { canEdit, isProjectInRevision, isProjectLate, normalizeProjectStatus } from "@/lib/utils";
import { projectDepartmentIds } from "@/lib/team-scope";
import { projectTeamId, teamRank, teamShortName, teamTone } from "@/lib/discipline";
import { supabase } from "@/lib/supabase";
import { openMilestoneBlock } from "@/lib/milestones";
import { ProjectCreateModal } from "./project-create-modal";
import {
  ProjectDetailDrawer,
  type ProjectEditFormState,
} from "./project-detail-drawer";
import { ProjectStatusTabs, type ProjectTabKey } from "./project-status-tabs";
import {
  DEFAULT_PROJECT_COLUMNS,
  ProjectTableRow,
  type ProjectVisibleColumns,
} from "./project-table-row";

const DEFAULT_CATEGORIES = [
  "DFM",
  "Feasibility Report",
  "Design Review",
  "Conceptual Design",
  "3D Printing",
  "Analysis",
  "Animation",
  "Render",
  "Technical Design",
];

interface ProjectsViewProps {
  openReviews?:(link:ReviewLink)=>void;
  projects: Project[];
  teams: Team[];
  teamMembers: TeamMember[];
  tasks: Task[];
  role: Role;
  people: User[];
  profileId: string;
  notify: (message: string) => void;
  onRefresh?: () => void;
  onQuality?:(id:string)=>void;
  initialProjectId?: string | null;
  initialCreate?: boolean;
  onClearInitialCreate?: () => void;
  onClearInitialProject?: () => void;
  /** Only Danish and Daniyal see client names (see CLIENT_NAME_VIEWER_EMAILS). */
  canViewClient?: boolean;
}

export function ProjectsView({
  openReviews,
  projects,
  teams,
  teamMembers,
  tasks,
  role,
  people,
  profileId,
  notify,
  onRefresh,
  onQuality,
  initialProjectId,
  initialCreate = false,
  onClearInitialCreate,
  onClearInitialProject,
  canViewClient = false,
}: ProjectsViewProps) {
  const dynamicCategories = Array.from(
    new Set([
      ...DEFAULT_CATEGORIES,
      ...projects
        .map((p) => p.type)
        .filter((t): t is string => Boolean(t && t.trim())),
    ]),
  );

  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState("");

  const [isEditCustomCategory, setIsEditCustomCategory] = useState(false);
  const [editCustomCategoryInput, setEditCustomCategoryInput] = useState("");

  type ProjectSortMode =
    | "status_workflow"
    | "created_desc"
    | "created_asc"
    | "deadline_asc"
    | "deadline_desc"
    | "name_asc"
    | "name_desc"
    | "priority"
    | "code";

  const restoredProject = useRef(projectFromHistory());
  const [statusFilter, setStatusFilter] = useQueueField<ProjectTabKey>("Projects","status","active");
  const [searchQuery, setSearchQuery] = useQueueField("Projects","search","");
  const [sortBy, setSortBy] = useQueueField<ProjectSortMode>("Projects","sort","status_workflow");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [discipline, setDiscipline] = useState<string>(() => {
    if (typeof window === "undefined") return "all";
    try {
      return window.localStorage.getItem("rs_project_department") || "all";
    } catch {
      return "all";
    }
  });
  const chooseDiscipline = (d: string) => {
    setDiscipline(d);
    try {
      window.localStorage.setItem("rs_project_department", d);
    } catch {
      /* storage unavailable */
    }
  };

  // Visible column customization settings (defaults to client: false, category: true, initialized from localStorage)
  const STORAGE_KEY = "rs_project_visible_columns_v3";
  const [visibleColumns, setVisibleColumns] =
    useState<ProjectVisibleColumns>(() => {
      if (typeof window === "undefined") return DEFAULT_PROJECT_COLUMNS;
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          return {
            ...DEFAULT_PROJECT_COLUMNS,
            ...JSON.parse(saved),
          };
        }
      } catch {
        // Ignore localStorage access or JSON parse errors
      }
      return DEFAULT_PROJECT_COLUMNS;
    });
  // The client column is never shown to accounts that may not see client names.
  const columns: ProjectVisibleColumns = canViewClient
    ? visibleColumns
    : { ...visibleColumns, client: false };
  const [showColumnSettings, setShowColumnSettings] = useState(false);
  const columnSettingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showColumnSettings) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        columnSettingsRef.current &&
        !columnSettingsRef.current.contains(event.target as Node)
      ) {
        setShowColumnSettings(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showColumnSettings]);

  const toggleColumn = (key: keyof ProjectVisibleColumns) => {
    setVisibleColumns((prev) => {
      const updated = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore
      }
      return updated;
    });
  };

  const resetColumns = () => {
    setVisibleColumns(DEFAULT_PROJECT_COLUMNS);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_PROJECT_COLUMNS));
    } catch {
      // Ignore
    }
  };

  const COLUMN_OPTIONS: {
    key: keyof ProjectVisibleColumns;
    label: string;
    desc: string;
  }[] = [
    { key: "client", label: "Client Name", desc: "Client username & avatar (Fiverr style)" },
    { key: "category", label: "Project Category", desc: "Project service / category badge" },
    { key: "project", label: "Project Name", desc: "Title & project code" },
    { key: "status", label: "Status", desc: "Current workflow stage" },
    { key: "deadline", label: "Due Date", desc: "Countdown & deadline alerts" },
    { key: "team", label: "Team", desc: "Assigned lead & members" },
    { key: "actions", label: "Actions", desc: "Notes, view & edit controls" },
  ];

  // Modal / Drawer state
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [drawerTab, setDrawerTab] = useState<"overview" | "edit">("overview");
  const [creating, setCreating] = useState(initialCreate);
  useEffect(() => {
    if (initialCreate) onClearInitialCreate?.();
  }, [initialCreate, onClearInitialCreate]);

  // Form states
  const [projectForm, setProjectForm] = useState({
    name: "",
    code: "",
    client: "",
    type: "DFM / Sheet Metal",
    projectType: "fixed_deadline" as "fixed_deadline" | "hourly_ongoing",
    teamId: "",
    leaderId: "",
    startDate: new Date().toISOString().slice(0, 10),
    deadlineDate: "",
    deadlineTime: "17:00",
    priority: "normal",
    description: "",
    requirements: "",
    selectedMembers: [] as string[],
  });

  const [savingProject, setSavingProject] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [editForm, setEditForm] = useState<ProjectEditFormState>({
    name: "",
    client: "",
    type: "",
    project_type: "fixed_deadline",
    deadline: "",
    priority: "normal",
    status: "open",
    description: "",
    requirements: "",
    teamId: "",
    internal_notes: "",
  });

  const handleOpenDetail = (
    p: Project,
    tab: "overview" | "edit" = "overview",
  ) => {
    rememberProject(p.id);
    setActiveProject(p);
    setDrawerTab(tab);
    setIsEditCustomCategory(false);
    setEditCustomCategoryInput("");
    const projectType =
      p.project_type === "fixed_deadline" || p.project_type === "hourly_ongoing"
        ? p.project_type
        : "fixed_deadline";

    setEditForm({
      name: p.name || "",
      client: p.client || "",
      type: p.type || "Product Design",
      project_type: projectType,
      deadline: localDateInput(p.deadline),
      priority: p.priority ? p.priority.toLowerCase() : "normal",
      status: normalizeProjectStatus(p.status),
      description: p.description || "",
      requirements: p.requirements || "",
      teamId: p.team_id ?? "",
      internal_notes: p.internal_notes || "",
    });
  };

  useEffect(() => {
    const wanted=initialProjectId ?? restoredProject.current;
    if (!wanted) return;

    const target = projects.find((p) => p.id === wanted);
    if (!target) {
      onClearInitialProject?.();
      return;
    }

    const timeoutId = window.setTimeout(() => {
      restoredProject.current=undefined;
      handleOpenDetail(target, "overview");
      onClearInitialProject?.();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [initialProjectId, onClearInitialProject, projects]);

  const query = searchQuery.trim().toLowerCase();
  const textMatched = projects.filter(project =>
    [project.name, project.code, project.client, project.leader, project.type,
      ...(project.members ?? []).map(member => member.name)]
      .some(value => (value ?? "").toLowerCase().includes(query)),
  );
  // Department split (Danish, 26 Dec 2026): Mechanical / Electrical-PCB / Render, by project team.
  const isActiveStatus = (p: Project) => !["delivered", "closed", "cancelled"].includes(normalizeProjectStatus(p.status));
  const deptButtons = teams
    .map((t) => ({ id: t.id, name: t.name, active: textMatched.filter((p) => projectTeamId(p, teams) === t.id && isActiveStatus(p)).length, total: textMatched.filter((p) => projectTeamId(p, teams) === t.id).length }))
    .filter((b) => b.total > 0)
    .sort((a, b) => teamRank(a.name) - teamRank(b.name));
  const dept = discipline === "all" || deptButtons.some((b) => b.id === discipline) ? discipline : "all";
  const searchedProjects =
    dept === "all" ? textMatched : textMatched.filter((p) => projectTeamId(p, teams) === dept);

  const statusCounts = {
    priority: searchedProjects.filter((p) => {
      if (isProjectInRevision(p)) return false;
      const status = normalizeProjectStatus(p.status);
      const isAct = !["delivered", "closed", "cancelled"].includes(status);
      const prio = (p.priority || "").toLowerCase();
      const isLate = isProjectLate(p.deadline, p.project_type);
      const isOpenOrInProgress = status === "open" || status === "in_progress";
      return isAct && (isOpenOrInProgress || prio === "critical" || prio === "high" || isLate);
    }).length,
    active: searchedProjects.filter(
      (p) =>
        !["delivered", "closed", "cancelled"].includes(normalizeProjectStatus(p.status)),
    ).length,
    late: searchedProjects.filter((p) => {
      const status = normalizeProjectStatus(p.status);
      const isAct = !["delivered", "closed", "cancelled"].includes(status);
      return isAct && isProjectLate(p.deadline, p.project_type);
    }).length,
    all: searchedProjects.length,
    open: searchedProjects.filter((p) => normalizeProjectStatus(p.status) === "open")
      .length,
    in_progress: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "in_progress",
    ).length,
    in_review: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "in_review",
    ).length,
    revisions: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "revisions",
    ).length,
    on_hold: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "on_hold",
    ).length,
    delivered: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "delivered",
    ).length,
    closed: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "closed",
    ).length,
    cancelled: searchedProjects.filter(
      (p) => normalizeProjectStatus(p.status) === "cancelled",
    ).length,
  };

  const filteredProjects = searchedProjects.filter((project) => {
    const status = normalizeProjectStatus(project.status);
    const isAct = !["delivered", "closed", "cancelled"].includes(status);
    if (statusFilter === "all") return true;
    if (statusFilter === "active") return isAct;
    if (statusFilter === "priority") {
      if (isProjectInRevision(project)) return false;
      const prio = (project.priority || "").toLowerCase();
      const isLate = isProjectLate(project.deadline, project.project_type);
      const isOpenOrInProgress = status === "open" || status === "in_progress";
      return isAct && (isOpenOrInProgress || prio === "critical" || prio === "high" || isLate);
    }
    if (statusFilter === "late") {
      return isAct && isProjectLate(project.deadline, project.project_type);
    }
    return status === statusFilter;
  });

  const sortedProjects = [...filteredProjects].sort((a, b) => {
    // When viewing the Priority tab, sort by due date (soonest deadline first)
    if (statusFilter === "priority" && sortBy === "status_workflow") {
      const timeA = a.deadline ? new Date(a.deadline).getTime() : Infinity;
      const timeB = b.deadline ? new Date(b.deadline).getTime() : Infinity;
      if (timeA !== timeB) return timeA - timeB;

      const priorityOrder: Record<string, number> = {
        critical: 3,
        high: 2,
        normal: 1,
      };
      const rankA = priorityOrder[a.priority?.toLowerCase() ?? "normal"] ?? 1;
      const rankB = priorityOrder[b.priority?.toLowerCase() ?? "normal"] ?? 1;
      if (rankA !== rankB) return rankB - rankA;

      return a.name.localeCompare(b.name);
    }

    if (sortBy === "status_workflow") {
      const statusOrder: Record<string, number> = {
        open: 1,
        in_progress: 2,
        in_review: 3,
        revisions: 4,
        on_hold: 5,
        delivered: 6,
        closed: 7,
        cancelled: 8,
      };
      const rankA = statusOrder[normalizeProjectStatus(a.status)] ?? 99;
      const rankB = statusOrder[normalizeProjectStatus(b.status)] ?? 99;
      if (rankA !== rankB) return rankA - rankB;

      // Secondary tie-breaker by deadline (soonest first)
      const timeA = a.deadline ? new Date(a.deadline).getTime() : Infinity;
      const timeB = b.deadline ? new Date(b.deadline).getTime() : Infinity;
      return timeA - timeB;
    }
    if (sortBy === "created_desc") {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    }
    if (sortBy === "created_asc") {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : Infinity;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : Infinity;
      return timeA - timeB;
    }
    if (sortBy === "deadline_asc") {
      const timeA = a.deadline ? new Date(a.deadline).getTime() : Infinity;
      const timeB = b.deadline ? new Date(b.deadline).getTime() : Infinity;
      return timeA - timeB;
    }
    if (sortBy === "deadline_desc") {
      const timeA = a.deadline ? new Date(a.deadline).getTime() : -Infinity;
      const timeB = b.deadline ? new Date(b.deadline).getTime() : -Infinity;
      return timeB - timeA;
    }
    if (sortBy === "name_asc") {
      return a.name.localeCompare(b.name);
    }
    if (sortBy === "name_desc") {
      return b.name.localeCompare(a.name);
    }
    if (sortBy === "priority") {
      const priorityOrder: Record<string, number> = {
        critical: 3,
        high: 2,
        normal: 1,
      };
      const rankA = priorityOrder[a.priority?.toLowerCase() ?? "normal"] ?? 1;
      const rankB = priorityOrder[b.priority?.toLowerCase() ?? "normal"] ?? 1;
      return rankB - rankA;
    }
    if (sortBy === "code") {
      return a.code.localeCompare(b.code);
    }
    return 0;
  });

  const toggleSelectAll = () => {
    if (selectedIds.size === sortedProjects.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(sortedProjects.map((p) => p.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const refresh = () => {
    if (onRefresh) onRefresh();
    else window.location.reload();
  };

  // Admins may deliver without a QA release (the database records it in the QA history).
  // Team leads still need the QA sheet + release. Ask the admin to confirm the override.
  const confirmAdminDelivery = async (projectId: string, status?: string): Promise<boolean> => {
    const current = projects.find((p) => p.id === projectId);
    if (status && normalizeProjectStatus(current?.status) !== status) {
      const blocked = await openMilestoneBlock(projectId, status);
      if (blocked) {
        notify(blocked);
        if (onQuality) onQuality(projectId);
        return false;
      }
    }
    if (role !== "Admin" || !supabase || !status || !["delivered", "closed", "completed"].includes(status)) return true;
    const { data } = await supabase.from("project_quality").select("stage").eq("project_id", projectId).maybeSingle();
    if (data?.stage === "released") return true;
    return window.confirm(
      "QA release is not complete for this project.\n\nMark it as " + status + " anyway as admin? This is recorded in the QA history.",
    );
  };

  const updateProjectQuickly = async (
    projectId: string,
    update: { status?: string; leader_id?: string | null; deadline?: string | null },
  ): Promise<boolean> => {
    if (!supabase || !canEdit(role)) {
      notify("You don't have permission to edit this project.");
      return false;
    }
    if (!(await confirmAdminDelivery(projectId, update.status))) return false;

    const { error } = await supabase
      .from("projects")
      .update({ ...update, updated_at: new Date().toISOString() })
      .eq("id", projectId).select("id").single();

    if (error) {
      if (onQuality && error.message.includes("QA sheet")) onQuality(projectId);
      notify(error.message.includes("QA sheet") ? (role === "Admin" ? "Admin delivery override is not active yet – run the 20261222b_admin_delivery_override.sql migration." : "Complete the QA sheet before delivery.") : error.message);
      return false;
    }
    notify("Project updated");
    refresh();
    return true;
  };

  const handleOpenCreateModal = () => {
    setIsCustomCategory(false);
    setCustomCategoryInput("");
    setProjectForm({
      name: "",
      code: "",
      client: "",
      type: dynamicCategories[0] || "DFM / Sheet Metal",
      projectType: "fixed_deadline",
      teamId: "",
      leaderId: "",
      startDate: new Date().toISOString().slice(0, 10),
      deadlineDate: "",
      deadlineTime: "17:00",
      priority: "normal",
      description: "",
      requirements: "",
      selectedMembers: [],
    });
    setCreating(true);
  };

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setSavingProject(true);

    // Sequential project code: highest existing FDI-T number + 1
    // (was a random 100–999 number, which jumped around and could clash).
    const { data: codeRows } = await supabase
      .from("projects")
      .select("code")
      .like("code", "FDI-T%");
    let nextNumber =
      Math.max(
        0,
        ...(codeRows ?? []).map((row: { code: string | null }) => {
          const match = /^FDI-T(\d+)$/.exec(row.code ?? "");
          return match ? Number(match[1]) : 0;
        }),
      ) + 1;
    let code = `FDI-T${nextNumber}`;

    const deadline = projectForm.deadlineDate
      ? new Date(
          `${projectForm.deadlineDate}T${projectForm.deadlineTime || "17:00"}:00`,
        ).toISOString()
      : null;

    const leaderId = projectForm.leaderId || profileId;

    const finalType = isCustomCategory
      ? customCategoryInput.trim() || "DFM / Sheet Metal"
      : projectForm.type || "DFM / Sheet Metal";

    const payload: Record<
      string,
      string | number | boolean | null | undefined
    > = {
      name: projectForm.name,
      code,
      client: canViewClient ? projectForm.client || null : null,
      type: finalType,
      project_type: projectForm.projectType,
      description: projectForm.description || null,
      requirements: projectForm.requirements || null,
      team_id: projectForm.teamId || null,
      leader_id: leaderId,
      start_date: new Date().toISOString(),
      deadline,
      priority: projectForm.priority,
      status: "open",
    };

    let { data: newProject, error } = await supabase
      .from("projects")
      .insert(payload)
      .select("id")
      .single();

    // If someone else just took this code (unique violation), try the next numbers.
    for (let attempt = 0; error?.code === "23505" && attempt < 5; attempt++) {
      nextNumber += 1;
      code = `FDI-T${nextNumber}`;
      payload.code = code;
      const retry = await supabase
        .from("projects")
        .insert(payload)
        .select("id")
        .single();
      newProject = retry.data;
      error = retry.error;
    }

    // Fallback: If 'type' or 'created_by' column does not exist in Supabase schema cache, retry without unknown columns
    if (
      error &&
      (error.message.includes("'type'") ||
        error.message.includes("schema cache"))
    ) {
      delete payload.type;
      delete payload.created_by;
      const res = await supabase
        .from("projects")
        .insert(payload)
        .select("id")
        .single();
      newProject = res.data;
      error = res.error;
    }

    setSavingProject(false);
    if (error || !newProject)
      return notify(
        `Failed to create project: ${error?.message || "Unknown error"}`,
      );

    // Create default phases
    const defaultPhases = [
      { name: "Requirements", position: 1, state: "active" },
      { name: "Concept", position: 2, state: "pending" },
      { name: "Detailed Design", position: 3, state: "pending" },
      { name: "Client Review", position: 4, state: "pending" },
      { name: "Final", position: 5, state: "pending" },
    ];

    const { error: phaseError } = await supabase.from("project_phases").insert(
      defaultPhases.map((phase) => ({
        project_id: newProject.id,
        ...phase,
      })),
    );

    // Insert leader and selected team members into project_members
    const memberIds = Array.from(
      new Set([...projectForm.selectedMembers, leaderId]),
    ).filter(Boolean);

    let memberError: string | null = null;
    if (memberIds.length) {
      const { error } = await supabase.from("project_members").insert(
        memberIds.map((userId) => ({
          project_id: newProject.id,
          user_id: userId,
          project_role: userId === leaderId ? "Leader" : "Member",
        })),
      );
      memberError = error?.message ?? null;
    }

    setCreating(false);
    setIsCustomCategory(false);
    setCustomCategoryInput("");
    setProjectForm({
      name: "",
      code: "",
      client: "",
      type: "DFM / Sheet Metal",
      projectType: "fixed_deadline",
      teamId: "",
      leaderId: "",
      startDate: new Date().toISOString().slice(0, 10),
      deadlineDate: "",
      deadlineTime: "17:00",
      priority: "normal",
      description: "",
      requirements: "",
      selectedMembers: [],
    });

    const partialFailures = [
      phaseError && `default phases: ${phaseError.message}`,
      memberError && `team assignments: ${memberError}`,
    ].filter(Boolean);
    notify(partialFailures.length
      ? `Project created, but ${partialFailures.join(" and ")} could not be saved.`
      : "Project created successfully");
    refresh();
  };

  const updateProjectDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !activeProject) return;
    setSavingDetails(true);

    // A milestone deadline is not projects.deadline, so this form never writes it back.
    const fromMilestone = projects.find((p) => p.id === activeProject.id)?.deadline_from_milestone;
    const deadline = fromMilestone || editForm.deadline === localDateInput(activeProject.deadline)
      ? activeProject.deadline ?? null
      : editForm.deadline
      ? new Date(`${editForm.deadline}T17:00:00`).toISOString()
      : null;

    const finalType = isEditCustomCategory
      ? editCustomCategoryInput.trim() || editForm.type
      : editForm.type;

    const updatePayload: Record<
      string,
      string | number | boolean | null | undefined
    > = {
      name: editForm.name,
      ...(editForm.teamId !== (activeProject.team_id ?? "") ? { team_id: editForm.teamId || null } : {}),
      // Never send client for accounts that can't see it, so it isn't wiped.
      ...(canViewClient ? { client: editForm.client || null } : {}),
      type: finalType || null,
      ...(!fromMilestone && deadline !== (activeProject.deadline ?? null) ? { deadline } : {}),
      priority: editForm.priority,
      ...(editForm.status !== normalizeProjectStatus(activeProject.status) ? {status: editForm.status} : {}),
      description: editForm.description || null,
      requirements: editForm.requirements || null,
      internal_notes: editForm.internal_notes || null,
      updated_at: new Date().toISOString(),
    };

    if (typeof updatePayload.status === "string" && !(await confirmAdminDelivery(activeProject.id, updatePayload.status))) {
      setSavingDetails(false);
      return;
    }
    const client = supabase;
    const saveDetails = async () => {
      const query = client.from("projects").update(updatePayload).eq("id", activeProject.id);
      if (activeProject.updated_at) query.eq("updated_at", activeProject.updated_at);
      return query.select("id,updated_at").maybeSingle();
    };
    let result = await saveDetails();
    let error = result.error;

    // Fallback: If 'type' column is missing in Supabase schema cache, retry update without 'type'
    if (
      error &&
      (error.message.includes("'type'") ||
        error.message.includes("schema cache"))
    ) {
      delete updatePayload.type;
      result = await saveDetails();
      error = result.error;
    }

    setSavingDetails(false);
    if (error) return notify(error.message);
    if (!result.data) {
      refresh();
      return notify("Project changed or access was lost. Reopen it before saving.");
    }

    setActiveProject({
      ...activeProject,
      updated_at: result.data.updated_at,
      name: editForm.name,
      ...(editForm.teamId !== (activeProject.team_id ?? "") ? { team_id: editForm.teamId || null } : {}),
      client: canViewClient ? editForm.client || null : activeProject.client,
      type: updatePayload.type === undefined ? activeProject.type : finalType || null,
      deadline,
      due: deadline ? new Date(deadline).toLocaleDateString() : "No deadline",
      priority: editForm.priority,
      status: editForm.status,
      description: editForm.description || null,
      requirements: editForm.requirements || null,
      internal_notes: editForm.internal_notes || null,
    });

    notify("Project details updated");
    setDrawerTab("overview");
    refresh();
  };

  const toggleMemberAssignment = async (
    projectId: string,
    userId: string,
    currentlyAssigned: boolean,
  ) => {
    if (!supabase || !canEdit(role)) return;

    if (currentlyAssigned) {
      const { error } = await supabase
        .from("project_members")
        .delete()
        .eq("project_id", projectId)
        .eq("user_id", userId);

      if (error)
        return notify(`Failed to remove team member: ${error.message}`);
      notify("Team member removed from project");
    } else {
      const { error } = await supabase.from("project_members").insert({
        project_id: projectId,
        user_id: userId,
        project_role: "Member",
      });

      if (error) return notify(`Failed to add team member: ${error.message}`);
      notify("Team member added to project");
    }

    if (activeProject && activeProject.id === projectId) {
      const existing = activeProject.project_members ?? [];
      const updatedMembers = currentlyAssigned
        ? existing.filter((m) => m.user_id !== userId)
        : [...existing, { id: "", project_id: projectId, user_id: userId }];

      setActiveProject({
        ...activeProject,
        project_members: updatedMembers,
      });
    }

    refresh();
  };

  const deleteProject = async (p: Project) => {
    if (
      !supabase ||
      role !== "Admin" ||
      !window.confirm(`Delete project "${p.name}"?`)
    )
      return;

    const { error } = await supabase.from("projects").delete().eq("id", p.id);
    if (error) return notify(error.message);

    setActiveProject(null);
    notify("Project deleted");
    refresh();
  };

  return (
    <div className="space-y-6">
      {/* Fiverr Style Header & Main Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Projects
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {canEdit(role)
              ? `Showing ${sortedProjects.length} of ${projects.length} workspace projects`
              : `Showing ${sortedProjects.length} of ${projects.length} assigned projects`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {/* Search */}
          <div className="relative w-full sm:w-64 sm:flex-none">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              aria-label="Search projects"
              placeholder="Search projects…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Sort Control */}
          <div className="flex items-center min-w-0 max-sm:w-full gap-2 rounded-lg border border-border bg-card px-2.5 h-9 text-xs text-foreground shadow-2xs">
            <ArrowUpDown size={13} className="text-muted-foreground shrink-0" />
            <select
              aria-label="Sort projects"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ProjectSortMode)}
              className="min-w-0 max-w-full max-sm:flex-1 bg-transparent text-xs text-foreground outline-none cursor-pointer"
            >
              <option value="status_workflow">Status Workflow</option>
              <option value="created_desc">Time Added (Newest First)</option>
              <option value="created_asc">Time Added (Oldest First)</option>
              <option value="deadline_asc">Due Date (Soonest)</option>
              <option value="deadline_desc">Due Date (Furthest)</option>
              <option value="priority">Priority</option>
              <option value="name_asc">Name (A → Z)</option>
            </select>
          </div>

          {/* Column Customization Dropdown */}
          <div className="relative" ref={columnSettingsRef}>
            <button
              type="button"
              aria-label="Customize visible columns"
              aria-expanded={showColumnSettings}
              onClick={() => setShowColumnSettings((prev) => !prev)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 h-9 text-xs font-medium transition cursor-pointer ${
                showColumnSettings
                  ? "bg-muted text-foreground border-primary ring-2 ring-primary/20"
                  : "bg-card border-border text-foreground hover:bg-subtle"
              }`}
              title="Configure which columns are shown"
            >
              <SlidersHorizontal size={13} className="text-muted-foreground shrink-0" />
              <span>Columns</span>
              {canViewClient && !visibleColumns.client && (
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              )}
            </button>

            {showColumnSettings && (
              <div className="absolute right-0 top-full mt-2 w-64 z-50 rounded-xl border border-border bg-card p-3 shadow-xl animate-in fade-in-50 zoom-in-95 duration-100">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-border">
                  <span className="text-xs font-semibold text-foreground">Table Columns</span>
                  <button
                    type="button"
                    onClick={resetColumns}
                    className="text-[11px] font-medium text-muted-foreground hover:text-primary transition cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Check or uncheck the items to show or hide in each row:
                </p>
                <div className="space-y-1">
                  {COLUMN_OPTIONS.filter((col) => canViewClient || col.key !== "client").map((col) => (
                    <label
                      key={col.key}
                      className="flex items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-subtle cursor-pointer transition select-none"
                    >
                      <input
                        type="checkbox"
                        checked={visibleColumns[col.key]}
                        onChange={() => toggleColumn(col.key)}
                        className="mt-0.5 rounded border-border text-primary focus:ring-primary"
                      />
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-foreground">{col.label}</span>
                        <span className="text-[10px] text-muted-foreground">{col.desc}</span>
                      </div>
                    </label>
                  ))}
                </div>
                <div className="mt-3 pt-2 border-t border-border flex items-center justify-between">
                  <span className="text-[10px] text-muted-foreground">Auto-saved to device</span>
                  <button
                    type="button"
                    onClick={() => setShowColumnSettings(false)}
                    className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#6855E0] transition cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* New Project Button */}
          {canEdit(role) && (
            <button
              onClick={handleOpenCreateModal}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-3.5 h-9 text-xs font-semibold text-white shadow-xs hover:bg-[#6855E0] transition cursor-pointer"
            >
              <Plus size={15} />
              New Project
            </button>
          )}
          {(searchQuery || statusFilter !== "active" || sortBy !== "status_workflow") && (
            <button
              type="button"
              className="studio-button text-xs h-9"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("active");
                setSortBy("status_workflow");
                setSelectedIds(new Set());
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Mechanical / Electrical orders */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Order type">
        {[
          { id: "all", label: "All orders", active: textMatched.filter(isActiveStatus).length, tone: "border-primary bg-primary/15 text-primary" },
          ...deptButtons.map((b) => ({ id: b.id, label: teamShortName(b.name), active: b.active, tone: teamTone(b.name) })),
        ].map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={dept === b.id}
            onClick={() => chooseDiscipline(b.id)}
            className={`rounded-full border px-4 py-1.5 text-xs font-bold transition ${
              dept === b.id ? b.tone : "border-border text-muted-foreground hover:bg-hover"
            }`}
          >
            {b.label} <span className="font-normal opacity-70">({b.active} active)</span>
          </button>
        ))}
      </div>

      {/* Fiverr Style Filter Pills */}
      <ProjectStatusTabs
        statusCounts={statusCounts}
        statusFilter={statusFilter}
        onChange={setStatusFilter}
      />

      {/* FIVERR STYLE LIST VIEW (NO BOX/GRID) */}
      <div className="studio-project-table overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-subtle text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                {canEdit(role) && (
                  <th className="py-3.5 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible projects"
                      checked={
                        sortedProjects.length > 0 &&
                        selectedIds.size === sortedProjects.length
                      }
                      onChange={toggleSelectAll}
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                  </th>
                )}
                {columns.client && (
                  <th className={`py-3.5 ${!canEdit(role) ? "pl-4 pr-3" : "px-3"}`}>
                    CLIENT NAME
                  </th>
                )}
                {visibleColumns.category && (
                  <th className={`py-3.5 ${!canEdit(role) && !columns.client ? "pl-4 pr-3" : "px-3"}`}>
                    PROJECT CATEGORY
                  </th>
                )}
                {visibleColumns.project && (
                  <th className={`py-3.5 ${!canEdit(role) && !columns.client && !visibleColumns.category ? "pl-4 pr-3" : "px-3"}`}>
                    PROJECT NAME
                  </th>
                )}
                {visibleColumns.status && <th className="py-3.5 px-3">STATUS</th>}
                {visibleColumns.deadline && <th className="py-3.5 px-3">DUE DATE</th>}
                {visibleColumns.team && <th className="py-3.5 px-3">TEAM</th>}
                {visibleColumns.actions && <th className="py-3.5 pr-4 text-right">ACTIONS</th>}
              </tr>
            </thead>
            <tbody className="project-list-body divide-y divide-border font-medium text-foreground">
              {sortedProjects.length === 0 ? (
                <tr>
                  <td
                    colSpan={
                      (canEdit(role) ? 1 : 0) +
                      (columns.client ? 1 : 0) +
                      (visibleColumns.category ? 1 : 0) +
                      (visibleColumns.project ? 1 : 0) +
                      (visibleColumns.status ? 1 : 0) +
                      (visibleColumns.deadline ? 1 : 0) +
                      (visibleColumns.team ? 1 : 0) +
                      (visibleColumns.actions ? 1 : 0) || 1
                    }
                    className="py-12 text-center text-muted-foreground"
                  >
                    No projects found matching criteria.
                  </td>
                </tr>
              ) : (
                sortedProjects.map((p) => (
                  <ProjectTableRow
                    key={p.id}
                    project={p}
                    people={people}
                    selected={selectedIds.has(p.id)}
                    canEditProject={role==="Admin" || role==="Operations Lead" || (role==="Project Leader" && p.leader_id===profileId)}
                    visibleColumns={columns}
                    onOpenDetail={handleOpenDetail}
                    onToggleSelect={toggleSelectOne}
                    onQuickUpdate={updateProjectQuickly}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ProjectCreateModal
        open={creating}
        onClose={() => setCreating(false)}
        onSubmit={createProject}
        teams={teams}
        projectForm={projectForm}
        setProjectForm={setProjectForm}
        dynamicCategories={dynamicCategories}
        isCustomCategory={isCustomCategory}
        setIsCustomCategory={setIsCustomCategory}
        customCategoryInput={customCategoryInput}
        setCustomCategoryInput={setCustomCategoryInput}
        people={people}
        savingProject={savingProject}
        canViewClient={canViewClient}
      />

      {activeProject && (
        <ProjectDetailDrawer
          project={withMilestoneDeadline(activeProject, projects)}
          reviewLinks={<>{onQuality&&<button className="studio-button" onClick={()=>onQuality(activeProject.id)}>Open QA sheet</button>}{openReviews&&<ProjectReviews project={projects.find(p=>p.id===activeProject.id)??activeProject} tasks={tasks} open={openReviews}/>}</>}
          role={role==="Project Leader" && activeProject.leader_id!==profileId?"Team Member":role}
          people={people}
          teams={teams}
          departmentIds={projectDepartmentIds(activeProject, teams, teamMembers, tasks)}
          drawerTab={drawerTab}
          setDrawerTab={setDrawerTab}
          onClose={() => {rememberProject(null);setActiveProject(null)}}
          onDelete={deleteProject}
          onMemberToggle={toggleMemberAssignment}
          editForm={editForm}
          setEditForm={setEditForm}
          canViewClient={canViewClient}
          savingDetails={savingDetails}
          onSubmit={updateProjectDetails}
          dynamicCategories={dynamicCategories}
          isEditCustomCategory={isEditCustomCategory}
          setIsEditCustomCategory={setIsEditCustomCategory}
          editCustomCategoryInput={editCustomCategoryInput}
          setEditCustomCategoryInput={setEditCustomCategoryInput}
        />
      )}
    </div>
  );
}
import "./project-appearance.css";
