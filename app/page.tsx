"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspaceView } from "@/hooks/use-workspace-view";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { Header } from "@/components/header";
import { Toast } from "@/components/ui/toast";
import { AccountPanel } from "@/components/account-panel";
import { PortalTour } from "@/components/onboarding/portal-tour";
import { AttendanceBar } from "@/components/attendance/attendance-bar";
import { AttendanceView } from "@/components/attendance/attendance-view";
import { logPortalLogin } from "@/lib/attendance";

// Views
import { Dashboard } from "@/components/views/dashboard";
import { ProjectsView } from "@/components/views/projects-view";
import { DailyWorkView } from "@/components/views/daily-work-view";
import { TasksView } from "@/components/views/tasks-view";
import { PersonalTasksView } from "@/components/views/personal-tasks-view";
import { TaskSidePanel } from "@/components/tasks/task-side-panel";
import type { ReviewLink } from "@/components/views/project-reviews";
import { Messenger } from "@/components/messenger";
import { canReviewTask, canReviewProject } from "@/lib/workflow";
import {
  RevisionsView,
  type Decision,
  type ReviewTarget,
} from "@/components/views/revisions-view";
import { NotificationsView } from "@/components/views/notifications-view";
import { CalendarView } from "@/components/views/calendar-view";
import { QualityView } from "@/components/views/quality-view";
import { ReportsView } from "@/components/views/reports-view";
import { SettingsView } from "@/components/views/settings-view";
import { AIAssistantView } from "@/components/views/ai-assistant-view";
import { AISidePanel } from "@/components/ai/ai-side-panel";
import { CommandPalette } from "@/components/command-palette";

// Hooks & Types
import { useWorkspace } from "@/hooks/use-workspace";
import { useToast } from "@/hooks/use-toast";
import type { View, Task } from "@/lib/types";
import type { TaskFocus } from "@/lib/task-focus";
import {
  accessibleTeamDirectory,
  scopeWorkspaceToTeam,
  ownDepartmentId,
} from "@/lib/team-scope";
import { supabase } from "@/lib/supabase";
import { isProjectInRevision } from "@/lib/utils";
import { reloadMilestoneData, useMilestoneData } from "@/lib/milestones";
import { applyMilestoneDeadlines } from "@/lib/milestone-deadline";

export default function Home() {
  const router = useRouter();
  const {
    ready,
    role,
    userName,
    profileId,
    authEmail,
    canViewClient,
    projects: projectRows,
    tasks,
    people,
    pastStaff,
    teams,
    teamMembers,
    teamError,
    notifications,
    connectionError,
    setTasks,
    setNotifications,
    refreshData,
    scheduleRefresh,
  } = useWorkspace();

  const { toast, notify } = useToast();

  // Every view below gets milestone projects with the current milestone's deadline.
  const { milestones } = useMilestoneData();
  const projects = useMemo(
    () => applyMilestoneDeadlines(projectRows, milestones),
    [projectRows, milestones],
  );
  useEffect(() => {
    if (profileId) void reloadMilestoneData();
  }, [profileId]);

  // Login log for attendance (max one row per hour per person – the database checks).
  useEffect(() => {
    if (profileId) void logPortalLogin();
  }, [profileId]);

  const [qaProject, selectQA] = useState<string>();
  // Until the person picks something, the portal opens on their own department.
  const [pickedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const selectedTeamId = pickedTeamId ?? ownDepartmentId(role, profileId, teams, teamMembers);
  const selectedTeam = teams.find((team) => team.id === selectedTeamId);
  const teamScope = scopeWorkspaceToTeam(
    selectedTeam,
    teamMembers,
    tasks,
    projects,
    people,
    teams,
  );
  const relatedTeamPersonIds = accessibleTeamDirectory(
    role,
    profileId,
    teams,
    teamMembers,
  ).personIds;
  const dashboardTeamPeople =
    role === "Admin" || role === "Operations Lead"
      ? teamScope.teamPeople
      : teamScope.teamPeople.filter((person) =>
          relatedTeamPersonIds.has(person.id),
        );

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [initialCreate, setInitialCreate] = useState(false);
  const [taskFocus, setTaskFocus] = useState<TaskFocus>("active");
  const [taskSearch, setTaskSearch] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountPanel, setAccountPanel] = useState<
    "profile" | "password" | null
  >(null);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [aiSidePanelOpen, setAiSidePanelOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [peer, setPeer] = useState("");
  const [reviewScope, setReviewScope] = useState<ReviewLink | null>(null);
  const [feedbackTask, setFeedbackTask] = useState<string | null>(null);
  function message(id: string) {
    setPeer(id);
    setChatOpen(true);
    setAiSidePanelOpen(false);
  }
  const loginNotificationSentRef = useRef(false);

  const [view, setView] = useWorkspaceView(role, ready ? profileId : "", () => {
    setMenuOpen(false);
    setSelectedProjectId(null);
    setDrawerTaskId(null);
    setTaskFocus("active");
    setTaskSearch("");
    setSelectedTaskId(null);
    selectQA(undefined);
    setReviewScope(null);
    setFeedbackTask(null);
    setInitialCreate(false);
    setCmdPaletteOpen(false);
  });

  const navigateToView = useCallback(
    (next: View) => {
      setFeedbackTask(null);
      selectQA(undefined);
      setReviewScope(null);
      setTaskSearch("");
      setTaskFocus("active");
      setSelectedTaskId(null);
      setView(next);
      window.scrollTo({ top: 0, behavior: "auto" });
    },
    [setView],
  );

  useEffect(() => {
    const openNotifications = () => navigateToView("Notifications");
    const logout = () => {
      void (async () => {
        if (!supabase) {
          notify("Could not sign out: Supabase is not configured.");
          return;
        }
        try {
          const { error } = await supabase.auth.signOut();
          if (error) {
            notify(`Could not sign out: ${error.message}`);
            return;
          }
          router.replace("/login");
        } catch (error) {
          console.error("Desktop tray sign-out failed:", error);
          notify("Could not sign out. Check your connection and try again.");
        }
      })();
    };

    window.addEventListener("redshadow:open-notifications", openNotifications);
    window.addEventListener("redshadow:logout", logout);
    return () => {
      window.removeEventListener(
        "redshadow:open-notifications",
        openNotifications,
      );
      window.removeEventListener("redshadow:logout", logout);
    };
  }, [navigateToView, notify, router]);

  // Notify user upon login / initial load if unread notifications exist
  useEffect(() => {
    if (
      !ready ||
      loginNotificationSentRef.current ||
      notifications.length === 0
    ) {
      return;
    }

    const unreadCount = notifications.filter((n) => !n.read_at).length;
    if (unreadCount > 0) {
      notify(
        `📢 Welcome back, ${userName}! You have ${unreadCount} unread ${
          unreadCount === 1 ? "notification" : "notifications"
        }.`,
      );
    }

    loginNotificationSentRef.current = true;
  }, [ready, notifications, userName, notify]);

  const openReviews = (scope: ReviewLink) => {
    setSelectedTeamId("all");
    setDrawerTaskId(null);
    navigateToView("Revisions");
    setReviewScope(scope);
  };
  const openProject = (id: string) => {
    setSelectedProjectId(id);
    setSelectedTeamId("all");
    navigateToView("Projects");
  };
  const openTask = (task: Task) => {
    setDrawerTaskId(String(task.id));
  };
  const ownTasks = tasks.filter((task) => task.assignee_id === profileId);

  const memberAssignedProjects = useMemo(() => {
    if (role !== "Team Member") return teamScope.projects;
    return projects.filter(
      (p) =>
        p.leader_id === profileId ||
        (p.project_members ?? []).some((m) => m.user_id === profileId) ||
        (p.members ?? []).some((m) => m.user_id === profileId) ||
        ownTasks.some((t) => t.project_id === p.id),
    );
  }, [role, projects, teamScope.projects, profileId, ownTasks]);

  const updateTaskStatus = async (id: string | number, nextState: string) => {
    const current = tasks.find((task) => task.id === id);
    const databaseState = nextState.toLowerCase().replaceAll(" ", "_");

    if (
      current &&
      current.project_id &&
      role === "Project Leader" &&
      !projects.some(
        (p) => p.id === current.project_id && p.leader_id === profileId,
      )
    )
      return notify("Use My Work to submit your own assignments.");
    if (role === "Team Member") {
      notify(
        "Submit your work for review from My Work. Status changes are managed by admins and leaders.",
      );
      return;
    }

    if (current && databaseState === "in_revision") {
      await handleReviewDecision(current, "Open");
      return;
    }
    if (current?.status === "in_review" && databaseState === "completed") {
      await handleReviewDecision(current, "Completed");
      return;
    }
    // Optimistic UI update — show change immediately
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, state: nextState, status: databaseState } : t,
      ),
    );

    if (supabase && typeof id === "string") {
      const payload: Record<string, unknown> = {
        status: databaseState,
        updated_at: new Date().toISOString(),
      };

      if (databaseState === "in_review") {
        payload.submitted_at = new Date().toISOString();
      }
      if (databaseState === "completed" || databaseState === "closed") {
        payload.reviewed_at = new Date().toISOString();
      }

      // Team members are blocked before this point, and their task updates are enforced by RLS.
      const query = supabase.from("tasks").update(payload).eq("id", id);

      const { error } = await query.select("id").single();

      if (error) {
        // Rollback optimistic update
        setTasks((prev) =>
          prev.map((t) =>
            t.id === id
              ? {
                  ...t,
                  state: current?.state || nextState,
                  status: current?.status || databaseState,
                }
              : t,
          ),
        );
        notify(`Could not save task update: ${error.message}`);
        return;
      }
    }

    notify(`Task moved to ${nextState}`);
    // Realtime will also pick this up; light schedule keeps other views in sync
    scheduleRefresh();
  };

  const decide = async (
    target: ReviewTarget,
    decision: Decision,
    note: string,
  ) => {
    if (!supabase || !profileId) return false;
    const approved = decision === "approved";
    const submit = decision === "submitted";
    try {
      if (target.kind === "project") {
        const p = target.item;
        if (!canReviewProject(role, profileId, p))
          throw Error(
            "Only the project leader or an admin can decide this revision.",
          );
        const { error } = await supabase.rpc("review_project", {
          pid: p.id,
          expected_at: p.updated_at,
          decision,
          feedback: note,
        });
        if (error) throw Error(error.message);
      } else {
        const task = target.item;
        if (
          submit
            ? task.assignee_id !== profileId
            : !canReviewTask(role, profileId, task, projects)
        )
          throw Error(
            "This action belongs to the assignee or project reviewer.",
          );
        // Read the latest version first, so an old screen never causes "Task changed or access denied".
        const fresh = await supabase.from("tasks").select("updated_at,status").eq("id", task.id).single();
        const expected = fresh.data?.updated_at ?? task.updated_at;
        if (!expected) throw Error("Refresh this task before reviewing.");
        if (fresh.data && fresh.data.status !== task.status)
          throw Error(`This task is now "${fresh.data.status.replace("_", " ")}". The list has been refreshed – try again.`);
        const { error } = await supabase.rpc("review_task", {
          tid: task.id,
          expected_at: expected,
          decision,
          feedback: note,
        });
        if (error)
          throw Error(
            /access denied/i.test(error.message)
              ? "Not allowed: only the project's team lead or an admin can review this task."
              : error.message,
          );
      }
      notify(
        approved
          ? "Review approved"
          : submit
            ? "Resubmitted for review"
            : "Feedback sent",
      );
      await refreshData();
      return true;
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Review could not be saved.",
      );
      scheduleRefresh();
      return false;
    }
  };

  const handleReviewDecision = async (
    item: { id: string | number },
    nextState: "Completed" | "Open",
  ) => {
    const task = tasks.find((t) => t.id === item.id);
    if (
      !task ||
      !["in_review", "in_revision"].includes(task.status) ||
      !canReviewTask(role, profileId, task, projects)
    )
      return notify("This submission is not in your review queue.");
    // Lead / admin closes a task that is still "changes requested" (Danish, 28 Dec 2026).
    if (task.status === "in_revision" && nextState === "Completed") {
      if (!supabase) return notify("No database connection.");
      const { error } = await supabase
        .from("tasks")
        .update({ status: "completed", completion_percentage: 100, updated_at: new Date().toISOString() })
        .eq("id", task.id)
        .select("id")
        .single();
      if (error) return notify(error.message);
      notify("Task completed");
      await refreshData();
      return;
    }
    if (nextState === "Open") {
      setDrawerTaskId(null);
      setSelectedTeamId("all");
      navigateToView("Revisions");
      setFeedbackTask(task.id);
    } else await decide({ kind: "task", item: task }, "approved", "");
  };

  // Prefer debounced refresh for mutations; full refresh still available
  const onRefresh = scheduleRefresh ?? refreshData;

  if (!ready) {
    return (
      <main className="grid min-h-screen place-items-center bg-background text-foreground">
        <div className="flex items-center gap-3">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-red border-t-transparent" />
          <span className="text-sm font-semibold tracking-wide text-secondary-foreground">
            Loading Red Shadow workspace...
          </span>
        </div>
      </main>
    );
  }

  if (connectionError) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-5 text-foreground">
        <section className="max-w-lg rounded-3xl border border-red bg-red-strong p-8">
          <h1 className="text-xl font-semibold">Workspace unavailable</h1>
          <p className="mt-3 leading-7 text-secondary-foreground">
            {connectionError}
          </p>
          <button
            className="mt-4 rounded-lg bg-card px-4 py-2 text-foreground"
            onClick={() => void refreshData()}
          >
            Retry loading workspace
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#workspace-main"
        className="skip-link rounded-xl bg-card px-4 py-3 font-medium shadow-lg"
      >
        Skip to content
      </a>
      <Sidebar
        role={role}
        view={view}
        setView={navigateToView}
        userName={userName}
        avatarUrl={people.find((person) => person.id === profileId)?.avatar_url}
        notifications={notifications}
        myTaskCount={
          ownTasks.filter(
            (task) =>
              !["Completed", "Closed", "Cancelled"].includes(task.state),
          ).length
        }
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        setAccountPanel={setAccountPanel}
        collapsed={sidebarCollapsed}
        // Navigation tidiness only: a member with no project work has no use for project screens.
        hideProjectModules={role === "Team Member" && memberAssignedProjects.length === 0 && !ownTasks.some((task) => task.project_id)}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      <main
        inert={menuOpen}
        className={`min-w-0 ${
          sidebarCollapsed ? "lg:pl-[68px]" : "lg:pl-[232px]"
        }`}
      >
        <Header
          view={view}
          menuOpen={menuOpen}
          role={role}
          userName={userName}
          currentUser={people.find((person) => person.id === profileId)}
          projects={memberAssignedProjects}
          tasks={role === "Team Member" ? ownTasks : teamScope.tasks}
          people={people}
          onProject={openProject}
          onTask={openTask}
          setAccountPanel={setAccountPanel}
          setView={navigateToView}
          notifications={notifications}
          setMenuOpen={setMenuOpen}
          onToggleAi={() => {
            setChatOpen(false);
            setAiSidePanelOpen((prev) => !prev);
          }}
          onOpenCmdk={() => setCmdPaletteOpen(true)}
        />

        <div
          id="workspace-main"
          tabIndex={-1}
          className="workspace-content mx-auto max-w-[1600px] p-4 pb-10 sm:p-6 lg:px-7 lg:py-7"
        >
          {![
            "Settings",
            "Team",
            "Notifications",
            "Quality",
            "Tasks",
            "My Tasks",
            "My Work",
          ].includes(view) && (
            <section
              className="mb-4 flex flex-wrap items-center justify-between gap-3"
              aria-label="Team workspace filter"
            >
              <div className="min-w-0">
                <label
                  htmlFor="workspace-team"
                  className="text-sm font-semibold text-foreground"
                >
                  Department team
                </label>
                <p
                  className="mt-1 text-xs text-muted-foreground"
                  aria-live="polite"
                >
                  {teamError ||
                    (selectedTeam
                      ? `Viewing ${selectedTeam.name}`
                      : role === "Admin" || role === "Operations Lead"
                        ? "All departments"
                        : "Your teams and assigned projects")}
                </p>
              </div>
              <select
                id="workspace-team"
                value={selectedTeam?.id ?? "all"}
                onChange={(event) => {
                  setSelectedTeamId(event.target.value);
                  setSelectedProjectId(null);
                  setSelectedTaskId(null);
                  setTaskSearch("");
                }}
                className="h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground sm:w-auto sm:max-w-xs"
              >
                <option value="all">
                  {role === "Admin" || role === "Operations Lead"
                    ? "All teams"
                    : "My teams and projects"}
                </option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </section>
          )}
          <div key={view} className="workspace-view">
            {profileId && view !== "Attendance" && (
              <AttendanceBar profileId={profileId} onOpen={() => navigateToView("Attendance")} />
            )}
            {view === "Attendance" && (
              <>
                {profileId && <AttendanceBar profileId={profileId} onOpen={() => navigateToView("Attendance")} />}
                <AttendanceView role={role} profileId={profileId} people={role === "Team Member" ? people : [...people].sort((a, b) => a.name.localeCompare(b.name))} />
              </>
            )}
            {view === "Dashboard" && (
              <Dashboard
                teams={teams}
                teamMembers={teamMembers}
                allTasks={tasks}
                allProjects={role === "Team Member" ? memberAssignedProjects : projects}
                selectedTeamId={selectedTeam?.id ?? "all"}
                onTeamChange={(id) => {
                  setSelectedTeamId(id);
                  setSelectedProjectId(null);
                  setSelectedTaskId(null);
                  setTaskSearch("");
                }}
                teamName={selectedTeam?.name ?? "All departments"}
                teamPeople={dashboardTeamPeople}
                onTaskQueue={(focus) => {
                  navigateToView(role === "Team Member" ? "My Tasks" : "Tasks");
                  setTaskFocus(focus);
                }}
                onOpenTask={openTask}
                role={role}
                projects={memberAssignedProjects}
                // A member's own work stays visible even when it sits in another department's project.
                tasks={role === "Team Member" ? [...new Set([...teamScope.tasks, ...ownTasks])] : teamScope.tasks}
                people={teamScope.people}
                onCreateProject={() => {
                  setInitialCreate(true);
                  navigateToView("Projects");
                }}
                profileId={profileId}
                userName={userName}
                setView={navigateToView}
                notify={notify}
                onRefresh={onRefresh}
                onReviewDecision={handleReviewDecision}
                onSelectProject={(id: string) => {
                  setSelectedProjectId(id);
                  navigateToView("Projects");
                }}
              />
            )}

            {view === "Projects" && (
              <ProjectsView
                onQuality={(id) => {
                  navigateToView("Quality");
                  selectQA(id);
                }}
                openReviews={openReviews}
                canViewClient={canViewClient}
                projects={memberAssignedProjects}
                teams={teams}
                teamMembers={teamMembers}
                tasks={role === "Team Member" ? ownTasks : tasks}
                role={role}
                people={teamScope.people}
                profileId={profileId}
                notify={notify}
                onRefresh={onRefresh}
                initialCreate={initialCreate}
                onClearInitialCreate={() => setInitialCreate(false)}
                initialProjectId={selectedProjectId}
                onClearInitialProject={() => setSelectedProjectId(null)}
              />
            )}

            {role === "Team Member" &&
            (view === "My Work" ||
              view === "My Tasks" ||
              view === "Daily Work" ||
              view === "Tasks") ? (
              <PersonalTasksView
                tasks={ownTasks}
                teamTasks={teamScope.tasks}
                projects={memberAssignedProjects}
                people={dashboardTeamPeople}
                profileId={profileId}
                userName={userName}
                role={role}
                notify={notify}
                onRefresh={onRefresh}
                onOpenTask={openTask}
                updateTask={updateTaskStatus}
                onSubmitProjectTask={async (task) => {
                  if (!supabase)
                    return notify("Database connection is unavailable.");
                  // Team members cannot write task rows directly (RLS); the
                  // log_task_progress RPC is the allowed way to send work for review.
                  const { data: fresh, error: readError } = await supabase
                    .from("tasks")
                    .select("updated_at,completion_percentage")
                    .eq("id", task.id)
                    .single();
                  if (readError || !fresh)
                    return notify("Could not submit task: please refresh and try again.");
                  const { error } = await supabase.rpc("log_task_progress", {
                    tid: task.id,
                    pct: Math.max(0, Math.min(100, Number(fresh.completion_percentage) || 0)),
                    hours: 0,
                    details: "Submitted for review",
                    obstacle: "",
                    submit_review: true,
                    expected_at: fresh.updated_at,
                  });
                  if (error)
                    return notify(`Could not submit task: ${error.message}`);
                  notify("Task submitted for leader review!");
                  onRefresh?.();
                }}
                initialFocus={taskFocus}
                initialTab={
                  view === "Daily Work"
                    ? "today"
                    : view === "Tasks"
                      ? "team"
                      : "today"
                }
              />
            ) : null}

            {role !== "Team Member" && view === "Daily Work" && (
              <DailyWorkView
                onReviewDecision={handleReviewDecision}
                onOpenTask={openTask}
                tasks={teamScope.tasks}
                projects={memberAssignedProjects}
                people={dashboardTeamPeople}
                profileId={profileId}
                userName={userName}
                role={role}
                notify={notify}
                onRefresh={onRefresh}
              />
            )}

            {role !== "Team Member" &&
              (view === "Tasks" ||
                view === "My Tasks" ||
                view === "My Work") && (
                <TasksView
                  onOpenTask={openTask}
                  key={`${view}-${selectedTeam?.id ?? "all"}-${selectedTaskId ?? "all"}-${taskFocus}`}
                  initialTaskId={view === "Tasks" ? selectedTaskId : null}
                  title={view === "My Work" ? "My Tasks" : view}
                  initialFocus={taskFocus}
                  initialSearch={view === "Tasks" ? taskSearch : ""}
                  tasks={
                    view === "My Tasks" || view === "My Work" ? ownTasks : tasks
                  }
                  teams={teams}
                  teamMembers={teamMembers}
                  // Personal task lists are never narrowed by department.
                  selectedTeamId={view === "Tasks" ? selectedTeam?.id ?? "all" : "all"}
                  onTeamChange={setSelectedTeamId}
                  projects={memberAssignedProjects}
                  people={dashboardTeamPeople}
                  profileId={profileId}
                  role={role}
                  updateTask={updateTaskStatus}
                  notify={notify}
                  onRefresh={onRefresh}
                />
              )}

            {view === "AI Assistant" && (
              <AIAssistantView
                projects={memberAssignedProjects}
                tasks={teamScope.tasks}
                userName={userName}
                notify={notify}
                onRefresh={onRefresh}
              />
            )}

            {view === "Calendar" && (
              <CalendarView
                onOpenTask={openTask}
                projects={memberAssignedProjects}
                tasks={teamScope.tasks}
                onSelectProject={openProject}
                onTasks={() => navigateToView("Tasks")}
              />
            )}
            {view === "Quality" && (
              <QualityView
                key={qaProject ?? "all"}
                initial={qaProject}
                workspace={{
                  role,
                  me: profileId,
                  projects:
                    role === "Team Member" ? memberAssignedProjects : projects,
                  tasks: role === "Team Member" ? ownTasks : tasks,
                  people,
                  pastStaff,
                  teams,
                  members: teamMembers,
                }}
              />
            )}
            {view === "Reports" && (
              <ReportsView
                projects={memberAssignedProjects}
                tasks={teamScope.tasks}
                people={teamScope.people}
                onTeam={
                  role !== "Team Member"
                    ? () => navigateToView("Team")
                    : undefined
                }
              />
            )}

            {view === "Revisions" && (
              <RevisionsView
                scope={reviewScope}
                key={
                  feedbackTask ??
                  reviewScope?.taskId ??
                  reviewScope?.projectId ??
                  "all"
                }
                initialTask={feedbackTask}
                onTask={openTask}
                onProject={openProject}
                onMessage={message}
                decide={decide}
                projects={memberAssignedProjects}
                tasks={role === "Team Member" ? ownTasks : teamScope.tasks}
                profileId={profileId}
                role={role}
              />
            )}

            {view === "Notifications" && (
              <NotificationsView
                notifications={notifications}
                setNotifications={setNotifications}
                onOpen={(type, id, event) => {
                  if (
                    type === "project" &&
                    event.startsWith("qa_") &&
                    projects.some((p) => p.id === id)
                  ) {
                    setSelectedTeamId("all");
                    navigateToView("Quality");
                    selectQA(id);
                    return;
                  }
                  if (
                    type === "project" &&
                    event.startsWith("project_") &&
                    ["project_changes_requested", "project_submitted"].includes(
                      event,
                    ) &&
                    projects.some((p) => p.id === id && isProjectInRevision(p))
                  )
                    return openReviews({ projectId: id, tab: "project" });
                  if (type === "message") return message(id);
                  if (type === "project" && projects.some((p) => p.id === id))
                    return openProject(id);
                  const task = tasks.find((t) => t.id === id);
                  if (
                    type === "task" &&
                    task &&
                    ["in_review", "in_revision"].includes(task.status)
                  )
                    return openReviews({
                      projectId: task.project_id ?? "",
                      tab: "task",
                      taskId: id,
                    });
                  if (type === "task" && task) return openTask(task);
                  notify("This item is no longer available to your account.");
                }}
                notify={notify}
              />
            )}

            {(view === "Settings" || view === "Team") &&
              (role === "Admin" ||
                role === "Project Leader" ||
                (view === "Team" && role === "Operations Lead")) && (
                <SettingsView
                  onMessage={message}
                  selfId={profileId}
                  section={view === "Settings" ? "Settings" : "Team"}
                  onOpenTeam={() => navigateToView("Team")}
                  people={people}
                  projects={projects}
                  tasks={tasks}
                  role={role}
                  notify={notify}
                  onRefresh={onRefresh}
                />
              )}
          </div>
        </div>
      </main>

      {menuOpen && (
        <button
          aria-label="Close navigation"
          className="workspace-scrim fixed inset-0 z-30 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <Toast message={toast} />
      {profileId && <PortalTour role={role} onNavigate={navigateToView} />}
      {drawerTaskId &&
        tasks.find((task) => String(task.id) === drawerTaskId) && (
          <TaskSidePanel
            openProject={(id) => {
              setDrawerTaskId(null);
              openProject(id);
            }}
            openReviews={openReviews}
            task={tasks.find((task) => String(task.id) === drawerTaskId)!}
            projects={projects}
            people={people}
            profileId={profileId}
            role={role}
            onClose={() => setDrawerTaskId(null)}
            updateTask={updateTaskStatus}
            notify={notify}
            onRefresh={onRefresh}
            onReviewDecision={handleReviewDecision}
          />
        )}

      {accountPanel && (
        <AccountPanel
          panel={accountPanel}
          name={userName}
          email={authEmail}
          role={role}
          close={() => setAccountPanel(null)}
          notify={notify}
        />
      )}

      {!aiSidePanelOpen && (
        <span className="sr-only" aria-live="polite">
          {notifications.filter((n) => !n.read_at).length} unread alerts
        </span>
      )}
      <Messenger
        key={"messenger-" + profileId}
        me={profileId}
        open={chatOpen}
        toggle={setChatOpen}
        peer={peer}
        select={setPeer}
        onRefresh={scheduleRefresh}
        onAI={() => {
          setChatOpen(false);
          setAiSidePanelOpen(true);
        }}
      />
      <AISidePanel
        key={"assistant-" + profileId}
        open={aiSidePanelOpen}
        onClose={() => setAiSidePanelOpen(false)}
        projects={teamScope.projects}
        tasks={teamScope.tasks}
        userName={userName}
        notify={notify}
        onRefresh={onRefresh}
      />

      <CommandPalette
        open={cmdPaletteOpen}
        onOpenChange={setCmdPaletteOpen}
        onNavigate={navigateToView}
        people={role === "Team Member" ? [] : dashboardTeamPeople}
        projects={memberAssignedProjects}
        tasks={role === "Team Member" ? ownTasks : teamScope.tasks}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          navigateToView("Projects");
        }}
        onOpenTask={openTask}
        onCreateTask={() => {
          navigateToView("Tasks");
        }}
        onCreateProject={
          role === "Team Member"
            ? undefined
            : () => {
                setInitialCreate(true);
                navigateToView("Projects");
              }
        }
      />
    </div>
  );
}
