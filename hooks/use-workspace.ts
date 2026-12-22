import { useCallback, useEffect, useRef, useState } from "react";
import type {
  MyTaskBucket,
  Notification,
  Project,
  Role,
  Task,
  User,
  Team,
  TeamMember,
} from "@/lib/types";
import { deadlineTone, getAppRole } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { sendBrowserNotification } from "@/lib/notifications";
import { loadWorkspaceRows } from "@/lib/workspace-data";
import { accessibleTeamDirectory } from "@/lib/team-scope";
import { canViewClientName } from "@/lib/constants";

type ProjectMemberRow = { user_id: string };
type ProjectPhaseRow = { state?: string; name?: string; position: number };
type ProjectRevisionRow = { number: number };
type ProjectRow = {
  id: string;
  leader_id?: string | null;
  project_members?: ProjectMemberRow[];
  project_phases?: ProjectPhaseRow[];
  revisions?: ProjectRevisionRow[];
  name: string;
  code?: string | null;
  team_id?: string | null;
  client?: string | null;
  type?: string | null;
  project_type?: string;
  description?: string | null;
  requirements?: string | null;
  internal_notes?: string | null;
  status?: string | null;
  priority?: string | null;
  start_date?: string | null;
  deadline?: string | null;
  completion_percentage?: number | null;
  last_activity_at?: string | null;
  archived_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  brief_version?: number | null;
  brief_updated_at?: string | null;
};
type TaskRowData = {
  id: string | number;
  project_id?: string | null;
  assignee_id?: string | null;
  title: string;
  status?: string | null;
  due_at?: string | null;
  reminder_at?: string | null;
  my_tasks_bucket?: MyTaskBucket | null;
  my_tasks_position?: number;
  priority?: string | null;
  completion_percentage?: number | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  owner?: string;
};

function mapProjects(
  projectRows: ProjectRow[],
  peopleMap: Map<string, string>,
  profileId: string,
  currentRole: Role,
  assignedProjectIds: Set<string> = new Set(),
  showClientName = false,
): Project[] {
  const visibleProjectRows = (projectRows ?? []).filter(
    (project: ProjectRow) =>
      currentRole === "Admin" || currentRole==="Operations Lead" ||
      project.leader_id === profileId ||
      assignedProjectIds.has(project.id) ||
      project.project_members?.some(
        (member: ProjectMemberRow) => member.user_id === profileId,
      ),
  );

  return visibleProjectRows.map((project: ProjectRow) => {
    const leaderId = project.leader_id ?? "";
    const sortedPhases = [...(project.project_phases ?? [])].sort(
      (a: ProjectPhaseRow, b: ProjectPhaseRow) => a.position - b.position,
    );
    const phase =
      project.project_phases?.find(
        (item: ProjectPhaseRow) => item.state === "active",
      ) ?? sortedPhases[0];
    const normalizedPriority = project.priority?.trim() || "normal";
    const displayPriority =
      normalizedPriority.charAt(0).toUpperCase() + normalizedPriority.slice(1);

    return {
      // Keep the authorized relations used by dashboards and project details.
      project_members: project.project_members ?? [],
      project_phases: project.project_phases ?? [],
      revisions: project.revisions ?? [],
      id: project.id,
      code: project.code ?? "",
      name: project.name,
      team_id: project.team_id ?? null,
      // Client names are hidden unless this account is on the viewer list.
      client: showClientName ? (project.client ?? null) : null,
      type: project.type ?? null,
      project_type: project.project_type ?? "fixed_deadline",
      description: project.description ?? null,
      requirements: project.requirements ?? null,
      internal_notes: project.internal_notes ?? null,
      status: project.status ?? "open",
      priority: displayPriority,
      leader_id: project.leader_id ?? null,
      start_date: project.start_date ?? null,
      deadline: project.deadline ?? null,
      completion_percentage: project.completion_percentage ?? undefined,
      last_activity_at: project.last_activity_at ?? null,
      archived_at: project.archived_at ?? null,
      created_at: project.created_at ?? undefined,
      updated_at: project.updated_at ?? undefined,
      brief_version: project.brief_version ?? null,
      brief_updated_at: project.brief_updated_at ?? null,
      phase: phase?.name ?? "Requirements",
      revision: project.revisions?.length
        ? `R${Math.max(...project.revisions.map((item: ProjectRevisionRow) => item.number))}`
        : "No revision",
      leader: peopleMap.get(leaderId) ?? "Unassigned",
      team: (project.project_members ?? []).map((member: ProjectMemberRow) =>
        String(peopleMap.get(member.user_id) ?? "TM")
          .split(" ")
          .map((part) => part[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
      ),
      due:
        project.project_type === "hourly_ongoing"
          ? "Hourly Track"
          : project.deadline
            ? new Date(project.deadline).toLocaleDateString()
            : "No deadline",
      deadlineTone: deadlineTone(project.deadline, project.project_type),
      color:
        project.priority === "critical"
          ? "#ef4444"
          : project.priority === "high"
            ? "#f59e0b"
            : "#3b82f6",
      note:
        project.requirements ?? project.description ?? "No requirements added",
    } as Project;
  });
}

function mapTasks(
  taskRows: TaskRowData[],
  projectById: Map<string, string>,
  peopleMap: Map<string, string>,
  visibleProjectIds: Set<string>,
  profileId: string,
  currentRole: Role,
): Task[] {
  const visibleTaskRows = (taskRows ?? []).filter(
    (task: TaskRowData) =>
      currentRole !== "Team Member" || task.assignee_id === profileId,
  );

  return visibleTaskRows
    .filter(
      (task: TaskRowData) =>
        !task.project_id || visibleProjectIds.has(task.project_id),
    )
    .map((task: TaskRowData) => {
      const owner = peopleMap.get(task.assignee_id ?? "") ?? "Unassigned";
      const projectId = task.project_id ?? "";
      const status = task.status ?? "open";

      return {
        ...task,
        id: String(task.id),
        title: task.title,
        status,
        completion_percentage: task.completion_percentage ?? undefined,
        created_by: task.created_by ?? "",
        project: projectById.get(projectId) ?? "General Task",
        owner,
        initials: String(owner)
          .split(" ")
          .map((part) => part[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
        state: status
          .split("_")
          .map((part: string) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(" "),
        due: task.due_at
          ? new Date(task.due_at).toLocaleDateString()
          : "No deadline",
        dueTone: deadlineTone(task.due_at),
        priority: task.priority ?? "normal",
        checklist: "0/0",
      };
    });
}

/** Deduplicate notifications by id and by the intended event payload.
 * This avoids duplicate rows when the same task/project update can trigger
 * multiple realtime or refetch events in quick succession.
 */
function notificationSignature(row: Partial<Notification>): string {
  return [
    row.user_id ?? "",
    row.type ?? "",
    row.title ?? "",
    row.body ?? "",
    row.entity_type ?? "",
    row.entity_id ?? "",
    row.actor_id ?? "",
    row.created_at ?? "",
  ].join("|");
}

// Legacy triggers and review triggers can describe the same task transition.
function taskEventKey(row: Notification) {
  if (!row.entity_id || !row.created_at || row.entity_type !== "task")
    return "";
  const action =
    row.type === "task_assigned"
      ? "assignment"
      : [
            "task_status_changed",
            "task_review",
            "task_in_revision",
            "task_completed",
          ].includes(row.type)
        ? "status"
        : "";
  return action
    ? [row.user_id, row.entity_id, row.created_at, action].join("|")
    : "";
}

function dedupeNotifications(rows: Notification[]): Notification[] {
  const seen = new Set<string>();
  const positions = new Map<string, number>();
  const result: Notification[] = [];
  for (const row of rows) {
    if (!row) continue;
    const key = row.id || notificationSignature(row);
    if (seen.has(key)) continue;
    seen.add(key);
    const event = taskEventKey(row);
    const index = positions.get(event);
    if (index === undefined) {
      if (event) positions.set(event, result.length);
      result.push(row);
      continue;
    }
    const prior = result[index];
    const preferred = prior.type === "task_status_changed" ? row : prior;
    result[index] = {
      ...preferred,
      groupIds: Array.from(
        new Set([
          ...(prior.groupIds ?? [prior.id]),
          ...(row.groupIds ?? [row.id]),
        ]),
      ),
      read_at: prior.read_at && row.read_at ? preferred.read_at : null,
    };
  }
  return result;
}

export function useWorkspace() {
  const [role, setRole] = useState<Role>("Admin");
  const [userName, setUserName] = useState("Team member");
  const [profileId, setProfileId] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [pastStaff, setPastStaff] = useState<User[]>([]);
  const [people, setPeople] = useState<User[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [teamError, setTeamError] = useState("");
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [ready, setReady] = useState(false);
  const [connectionError, setConnectionError] = useState("");

  // Refs so realtime handlers always see latest values without re-subscribing
  const peopleMapRef = useRef<Map<string, string>>(new Map());
  const projectSnapshotRef = useRef<Map<string, ProjectRow>>(new Map());
  const taskDeadlineRef = useRef<Map<string, string | null | undefined>>(
    new Map(),
  );
  const profileIdRef = useRef("");
  const clientViewerRef = useRef(false);
  const roleRef = useRef<Role>("Admin");
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Ids already shown as browser desktop notifications this session */
  const pushedNotifIdsRef = useRef<Set<string>>(new Set());
  const overdueNotifIdsRef = useRef<Set<string>>(new Set());

  const applyData = useCallback(
    (
      projectRows: ProjectRow[],
      taskRows: TaskRowData[],
      peopleRows: User[],
      notificationRows?: Notification[],
      directoryPersonIds?: Set<string>,
    ) => {
      const peopleMap = new Map<string, string>(
        (peopleRows ?? []).map((person: User) => [person.id, person.name]),
      );
      peopleMapRef.current = peopleMap;

      const currentRole = roleRef.current;
      const pid = profileIdRef.current;

      const mappedProjects = mapProjects(
        projectRows as ProjectRow[],
        peopleMap,
        pid,
        currentRole,
        new Set(
          taskRows
            .filter((task) => task.assignee_id === pid && task.project_id)
            .map((task) => task.project_id!),
        ),
        clientViewerRef.current,
      );
      projectSnapshotRef.current = new Map(
        projectRows.map((project) => [project.id, project]),
      );
      const visibleProjectIds = new Set(mappedProjects.map((p) => p.id));
      const projectById = new Map(mappedProjects.map((p) => [p.id, p.name]));

      const relatedPersonIds = new Set(directoryPersonIds ?? [pid]);
      for (const project of mappedProjects) {
        if (project.leader_id) relatedPersonIds.add(project.leader_id);
        for (const member of project.project_members ?? [])
          relatedPersonIds.add(member.user_id);
      }
      for (const task of taskRows)
        if (
          task.assignee_id &&
          (!task.project_id || visibleProjectIds.has(task.project_id))
        ) {
          if (currentRole !== "Team Member" || task.assignee_id === pid)
            relatedPersonIds.add(task.assignee_id);
        }
      setPeople(
        currentRole === "Admin" || currentRole==="Operations Lead"
          ? peopleRows
          : peopleRows.filter((person) => relatedPersonIds.has(person.id)),
      );
      setProjects(mappedProjects);
      const mappedTasks = mapTasks(
        taskRows as TaskRowData[],
        projectById,
        peopleMap,
        visibleProjectIds,
        pid,
        currentRole,
      );
      taskDeadlineRef.current = new Map(
        (taskRows ?? []).map((task) => [String(task.id), task.due_at]),
      );
      setTasks(mappedTasks);
      if (notificationRows) {
        const dedupedRows = dedupeNotifications(notificationRows);
        setNotifications(dedupedRows);
        // Mark loaded notifications as already delivered so a refresh does not
        // replay the same browser desktop alert for each row in the list.
        for (const n of dedupedRows) {
          if (n?.id) pushedNotifIdsRef.current.add(n.id);
          const event = taskEventKey(n);
          if (event) pushedNotifIdsRef.current.add(event);
          pushedNotifIdsRef.current.add(notificationSignature(n));
        }
      }
    },
    [],
  );

  const fetchVersion = useRef(0);
  const fetchData = useCallback(async () => {
    const version = ++fetchVersion.current;
    const client = supabase;
    if (!client) return;

    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) {
      // Redirect back to the login page when the session has expired.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
      return;
    }

    setAuthEmail(sessionData.session.user.email ?? "");
    clientViewerRef.current = canViewClientName(sessionData.session.user.email);

    const { data: profile } = await client
      .from("users")
      .select("id,role,name")
      .eq("auth_user_id", sessionData.session.user.id)
      .eq("active", true)
      .single();

    if (version !== fetchVersion.current) return;
    if (!profile) {
      setConnectionError(
        "Your signed-in account is not linked to a company profile. Ask an administrator to link it in Supabase.",
      );
      setReady(true);
      return;
    }

    setUserName(profile.name);
    setProfileId(profile.id);
    profileIdRef.current = profile.id;
    const baseRole=getAppRole(profile.role);
    const ops=baseRole==="Project Leader" && (await client.rpc("is_operations_lead")).data===true;
    if (version !== fetchVersion.current) return;
    const currentRole:Role=ops?"Operations Lead":baseRole;
    setRole(currentRole);
    roleRef.current = currentRole;

    const [
      projectResult,
      taskResult,
      peopleResult,
      recentAlerts,
      unreadAlerts,
      teamResult,
      membershipResult,
    ] = await Promise.all([
      loadWorkspaceRows(
        client
          .from("projects")
          .select(
            "*, project_phases(*), project_members(user_id), revisions(*)",
            { count: "exact" },
          )
          .order("id"),
      ),
      loadWorkspaceRows(
        client.from("tasks").select("*", { count: "exact" }).order("id"),
      ),
      loadWorkspaceRows(
        client
          .from("users")
          .select("id,name,email,role,active,avatar_url", { count: "exact" })
          .in("active", currentRole === "Admin" || currentRole === "Operations Lead" ? [true,false] : [true])
          .order("id"),
      ),
      client
        .from("notifications")
        .select("*")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(100),
      loadWorkspaceRows(
        client
          .from("notifications")
          .select("*", { count: "exact" })
          .eq("user_id", profile.id)
          .is("read_at", null)
          .order("id"),
      ),
      loadWorkspaceRows(
        client.from("teams").select("*", { count: "exact" }).order("id"),
      ),
      loadWorkspaceRows(
        client.from("team_members").select("*", { count: "exact" }).order("id"),
      ),
    ]);

    if (version !== fetchVersion.current) return;
    const notificationRows =
      recentAlerts.error || unreadAlerts.error
        ? undefined
        : [...(recentAlerts.data ?? []), ...(unreadAlerts.data ?? [])].sort(
            (a, b) => b.created_at.localeCompare(a.created_at),
          );
    if (projectResult.error || taskResult.error || peopleResult.error) {
      setConnectionError(
        "Could not load workspace data. Refresh to retry; dashboard totals are unavailable.",
      );
      setReady(true);
      return;
    }
    setConnectionError("");
    const directory = accessibleTeamDirectory(
      currentRole,
      profile.id,
      teamResult.data ?? [],
      membershipResult.data ?? [],
    );
    setTeams([...directory.teams].sort((a, b) => a.name.localeCompare(b.name)));
    setTeamMembers(directory.memberships);
    setTeamError(
      teamResult.error || membershipResult.error
        ? "Could not load teams. Refresh to try again."
        : "",
    );

    const roster: User[] = peopleResult.data ?? [];
    setPastStaff(roster.filter(u=>!u.active).map(({id,name,role})=>({id,name,role,active:false,email:null})));
    applyData(
      projectResult.data ?? [],
      taskResult.data ?? [],
      roster.filter(u=>u.active),
      notificationRows,
      directory.personIds,
    );
    setReady(true);
  }, [applyData]);

  /** Debounced full refresh — batches rapid mutations into one fetch */
  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      fetchData();
    }, 400);
  }, [fetchData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchData();
    }, 0);

    const periodic = window.setInterval(() => {
      if (!document.hidden) scheduleRefresh();
    }, 90000);
    window.addEventListener("focus", scheduleRefresh);
    window.addEventListener("online", scheduleRefresh);
    // Do NOT request notification permission here — browsers require a user click.
    return () => {
      window.clearInterval(periodic);
      window.removeEventListener("focus", scheduleRefresh);
      window.removeEventListener("online", scheduleRefresh);
      window.clearTimeout(timer);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, [fetchData, scheduleRefresh]);

  // Realtime: projects + tasks + notifications
  useEffect(() => {
    if (!supabase || !profileId) return;

    const channel = supabase
      .channel(`workspace-${profileId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects" },
        (payload) => {
          if (payload.eventType === "UPDATE") {
            const next = payload.new as ProjectRow;
            const previous = projectSnapshotRef.current.get(next.id);
            const updated = {
              ...next,
              project_members: previous?.project_members,
            };
            projectSnapshotRef.current.set(updated.id, updated);
            const deadlineChanged = previous?.deadline !== updated.deadline;
            const changed =
              previous &&
              !["in_review", "revisions"].includes(previous.status ?? "") &&
              !["in_review", "revisions"].includes(updated.status ?? "") &&
              (previous.name !== updated.name ||
                previous.status !== updated.status ||
                previous.priority !== updated.priority ||
                deadlineChanged);
            const memberCanSee =
              roleRef.current !== "Team Member" ||
              updated.leader_id === profileIdRef.current ||
              updated.project_members?.some(
                (member) => member.user_id === profileIdRef.current,
              );
            if (changed && memberCanSee) {
              sendBrowserNotification("Project updated", {
                body: `${updated.name}${updated.deadline !== previous.deadline ? " deadline changed" : " details changed"}.`,
                tag: `project-update-${updated.id}-${updated.updated_at ?? updated.status ?? "update"}`,
              });
            }
          }
          scheduleRefresh();
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "tasks" },
        (payload) => {
          const task = payload.new as TaskRowData;
          taskDeadlineRef.current.set(String(task.id), task.due_at);
          if (roleRef.current !== "Team Member" && !task.assignee_id) {
            sendBrowserNotification("New task created", {
              body: task.title,
              tag: `task-created-${task.id}`,
            });
          }
          scheduleRefresh();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tasks" },
        (payload) => {
          const updated = payload.new as TaskRowData;
          const taskId = String(updated.id);
          const previousDeadline = taskDeadlineRef.current.get(taskId);
          taskDeadlineRef.current.set(taskId, updated.due_at);
          const memberCanSee =
            roleRef.current !== "Team Member" ||
            updated.assignee_id === profileIdRef.current;
          if (
            memberCanSee &&
            previousDeadline !== undefined &&
            previousDeadline !== updated.due_at
          ) {
            sendBrowserNotification("Task deadline changed", {
              body: `${updated.title}: ${updated.due_at ? new Date(updated.due_at).toLocaleString() : "deadline removed"}.`,
              tag: `task-deadline-${updated.id}-${updated.due_at ?? "removed"}`,
            });
          }
          scheduleRefresh();
        },
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "tasks" },
        () => scheduleRefresh(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_members" },
        () => scheduleRefresh(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_phases" },
        () => scheduleRefresh(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "revisions" },
        () => scheduleRefresh(),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${profileId}`,
        },
        (payload) => {
          const newNotif = payload.new as Notification;
          if (!newNotif?.title) return;

          const signature = notificationSignature(newNotif);
          const notificationKey =
            taskEventKey(newNotif) || newNotif.id || signature;

          setNotifications((prev) => {
            const alreadyPresent = prev.some(
              (n) =>
                (n.id && newNotif.id && n.id === newNotif.id) ||
                notificationSignature(n) === signature,
            );

            if (alreadyPresent) return prev;
            return dedupeNotifications([newNotif, ...prev]);
          });

          const alreadyPushed =
            pushedNotifIdsRef.current.has(notificationKey) ||
            pushedNotifIdsRef.current.has(signature) ||
            pushedNotifIdsRef.current.has(newNotif.id ?? "");

          if (!alreadyPushed) {
            pushedNotifIdsRef.current.add(notificationKey);
            sendBrowserNotification(newNotif.title || "Red Shadow Alert", {
              body: newNotif.body || "You have a new workspace notification.",
              tag: `rs-notif-${notificationKey}`,
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${profileId}`,
        },
        (payload) => {
          const updated = payload.new as Notification;
          if (!updated?.id) return;
          if (taskEventKey(updated)) {
            scheduleRefresh();
            return;
          }
          setNotifications((prev) =>
            prev.map((n) => (n.id === updated.id ? { ...n, ...updated } : n)),
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "users" },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teams" },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "team_members" },
        scheduleRefresh,
      )
      .subscribe();

    return () => {
      if (supabase) supabase.removeChannel(channel);
    };
  }, [profileId, scheduleRefresh]);

  const initialOverdueCheckRef = useRef(true);

  useEffect(() => {
    if (!ready || !profileId) return;

    const checkOverdueTasks = (isFirstRun = false) => {
      const now = Date.now();
      for (const task of tasks) {
        // Only alert on tasks assigned to the current user
        if (
          roleRef.current === "Team Member" &&
          task.assignee_id !== profileId
        ) {
          continue;
        }

        if (
          !task.due_at ||
          new Date(task.due_at).getTime() >= now ||
          ["Completed", "Closed", "Cancelled"].includes(task.state)
        ) {
          continue;
        }

        const notificationKey = `${profileId}:${task.id}:${task.due_at}`;
        if (overdueNotifIdsRef.current.has(notificationKey)) continue;
        overdueNotifIdsRef.current.add(notificationKey);

        // On initial mount, seed existing overdue tasks without blasting popups/sounds
        if (isFirstRun) continue;

        sendBrowserNotification("Task overdue", {
          body: task.title,
          tag: `task-overdue-${task.id}`,
        });
      }
    };

    if (initialOverdueCheckRef.current) {
      checkOverdueTasks(true);
      initialOverdueCheckRef.current = false;
    } else {
      checkOverdueTasks(false);
    }

    const timer = window.setInterval(() => checkOverdueTasks(false), 60_000);
    return () => window.clearInterval(timer);
  }, [profileId, ready, tasks]);

  return {
    ready,
    role,
    userName,
    profileId,
    authEmail,
    canViewClient: canViewClientName(authEmail),
    projects,
    tasks,
    people,
    pastStaff,
    notifications,
    teams,
    teamMembers,
    teamError,
    connectionError,
    setTasks,
    setNotifications,
    refreshData: fetchData,
    scheduleRefresh,
  };
}
