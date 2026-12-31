import { canReviewTask } from "@/lib/workflow";
import React, { useMemo } from "react";
import { LazyMotion, domAnimation } from "motion/react";
import {
  Layers3,
  CircleDashed,
  Activity,
  MessageSquare,
  RotateCcw,
  CheckCircle2,
  CalendarCheck,
  Plus,
  Bot,
} from "lucide-react";
import type { Project, Role, Task, Team, TeamMember, User, View } from "@/lib/types";
import { DepartmentCards, DepartmentSwitcher } from "@/components/dashboard/department-cards";
import { DepartmentWorkPanel, MemberWork, MyDayStrip } from "@/components/dashboard/department-work";
import { MetricCard } from "@/components/dashboard/metric-card";
import { ApprovalPanel } from "@/components/dashboard/approval-panel";
import { StatusOverview } from "@/components/dashboard/status-overview";
import { TeamOverview } from "@/components/dashboard/team-overview";
import {
  AttentionList,
  DeadlineList,
} from "@/components/dashboard/deadline-panels";
import { ProjectTable } from "@/components/dashboard/project-table";
import { RecentUpdates } from "@/components/dashboard/work-insights";
import { QuickTaskModal } from "@/components/dashboard/quick-task-modal";
import {
  isActiveProject,
  isActiveTask,
  projectCounts,
} from "@/components/dashboard/data";
import {
  DashboardGreeting,
  dashboardGreeting,
} from "./dashboard-greeting";
import { TeamMemberDashboard } from "@/components/dashboard/team-member-dashboard";

import { STUDIO_TIME_ZONE } from "@/lib/task-focus";
import type { TaskFocus } from "@/lib/task-focus";

interface DashboardProps {
  role: Role;
  projects: Project[];
  tasks: Task[];
  people?: User[];
  teamPeople?: User[];
  profileId?: string;
  userName?: string;
  teamName?: string;
  onTaskQueue?: (focus: TaskFocus) => void;
  setView: (view: View) => void;
  notify: (message: string) => void;
  onRefresh?: () => void;
  onSelectProject?: (projectId: string) => void;
  onCreateProject?: () => void;
  onOpenTask?: (task: Task) => void;
  onReviewDecision?: (
    task: Task,
    nextState: "Completed" | "Open",
  ) => void | Promise<void>;
  /** Department cards (Mechanical / PCB / Render) */
  teams?: Team[];
  allProjects?: Project[];
  allTasks?: Task[];
  teamMembers?: TeamMember[];
  selectedTeamId?: string;
  onTeamChange?: (teamId: string) => void;
}

export function Dashboard({
  role,
  projects,
  tasks,
  people = [],
  teamPeople = people,
  profileId = "",
  userName = "Team Member",
  setView,
  onSelectProject,
  onCreateProject,
  onOpenTask,
  onTaskQueue,
  teamName = "All departments",
  onReviewDecision,
  notify = () => { },
  onRefresh,
  teams = [],
  allProjects,
  allTasks,
  teamMembers = [],
  selectedTeamId = "all",
  onTeamChange,
}: DashboardProps) {
  const [now, setNow] = React.useState(() => Date.now());
  const [tableStatus, setTableStatus] = React.useState<string>("priority");
  const [quickTaskOpen, setQuickTaskOpen] = React.useState(false);
  const [taskTitle, setTaskTitle] = React.useState("");
  const member = role === "Team Member";
  const [viewMode, setViewMode] = React.useState<"overview" | "member">(
    member ? "member" : "overview",
  );

  const filterTableTo = (status: string) => {
    setTableStatus(status);
    if (typeof document !== "undefined") {
      const tableEl = document.getElementById("studio-project-table");
      if (tableEl) {
        tableEl.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      }
    }
  };

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const myTasks = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.assignee_id === profileId,
      ),
    [tasks, profileId],
  );
  const visibleTasks = member ? myTasks : tasks;
  const companyWide = role === "Admin" || role === "Operations Lead";
  // With no project in view (for example Marketing), show task work instead of an empty project layout.
  const taskOnly = projects.length === 0;
  const department = teams.find((team) => team.id === selectedTeamId);
  const counts = useMemo(() => projectCounts(projects), [projects]);
  const active = useMemo(
    () => projects.filter(isActiveProject).length,
    [projects],
  );
  const overview = !member && viewMode === "overview";
  // With one department picked, its queue leads and the other cards fold away.
  const focused = Boolean(department) && teams.length > 1;
  const self = people.find((person) => person.id === profileId) ?? ({ id: profileId, name: userName, role: "team_member" } as User);
  const openTaskModal = (title: string) => { setTaskTitle(title); setQuickTaskOpen(true); };
  const select = (id: string) =>
    onSelectProject ? onSelectProject(id) : setView("Projects");
  const allMetrics = [
    {
      label: "Total Projects",
      value: projects.length,
      detail: `${active} active`,
      icon: Layers3,
      tone: "neutral",
      onClick: () => filterTableTo("all"),
    },
    {
      label: "Open",
      value: counts.open,
      detail: `${projects.length ? Math.round((counts.open / projects.length) * 100) : 0}% of projects`,
      icon: CircleDashed,
      tone: "blue",
      onClick: () => filterTableTo("open"),
    },
    {
      label: "In Progress",
      value: counts.in_progress,
      detail: "Work underway",
      icon: Activity,
      tone: "cyan",
      onClick: () => filterTableTo("in_progress"),
    },
    {
      label: "In Review",
      value: counts.in_review,
      detail: "Awaiting feedback",
      icon: MessageSquare,
      tone: "amber",
      onClick: () => onTaskQueue ? onTaskQueue("review") : filterTableTo("in_review"),
    },
    {
      label: "Revisions",
      value: counts.revisions,
      detail: "Client changes",
      icon: RotateCcw,
      tone: "purple",
      onClick: () => setView("Revisions"),
    },
    {
      label: "Delivered",
      value: counts.delivered,
      detail: `${counts.closed} completed`,
      icon: CheckCircle2,
      tone: "green",
      onClick: () => filterTableTo("delivered"),
    },
  ];
  const departmentCards = (
    <>
      <DepartmentCards
        projects={allProjects ?? projects}
        tasks={allTasks ?? tasks}
        memberships={teamMembers}
        people={people}
        teams={teams}
        selectedTeamId={selectedTeamId}
        onTeamChange={onTeamChange}
        now={now}
      />
      {role !== "Admin" && (
        <p className="text-xs text-muted-foreground">Department counts include only what your account can read.</p>
      )}
    </>
  );
  return (
    <LazyMotion features={domAnimation} strict>
      <div className="studio-dashboard">
        <header className="studio-page-heading">
          <div>
            <p className="studio-eyebrow">Red Shadow Designs / Studio Dashboard{teamName !== "All departments" && ` / ${teamName}`}</p>
            <div className="studio-greeting-title">
              <h1>{member ? "My Work" : `${dashboardGreeting(now)}, ${userName}.`}</h1>
            </div>
            <p>
              {member
                ? `${userName} · ${new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: STUDIO_TIME_ZONE })}`
                : <>Here&apos;s what&apos;s happening with your {taskOnly ? "work" : "projects"} today.</>}
            </p>
          </div>
          <div className="studio-page-actions">
            {member && (
              <>
                {!taskOnly && (
                  <button className="studio-button" onClick={() => setView("AI Assistant")}>
                    <Bot size={16} className="text-primary" />
                    AI Insights
                  </button>
                )}
                <button className="studio-button" onClick={() => openTaskModal("")}>
                  <Plus size={16} />
                  Add task
                </button>
                <button className="studio-button studio-button--primary" onClick={() => setView("My Work")}>
                  <CalendarCheck size={16} />
                  Log progress
                </button>
              </>
            )}
            {!member && (
              <div className="inline-flex rounded-xl bg-subtle p-1 border border-border text-xs font-semibold mr-1">
                <button
                  type="button"
                  onClick={() => setViewMode("overview")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    viewMode === "overview"
                      ? "bg-card text-foreground shadow-xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Management
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("member")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    viewMode === "member"
                      ? "bg-card text-foreground shadow-xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  TaskMaster Hub
                </button>
              </div>
            )}
            {!member && (
              <>
                <button
                  className="studio-button"
                  onClick={() => setView("AI Assistant")}
                  title="Open AI Project Coordinator"
                >
                  <Bot size={16} className="text-primary" />
                  AI Insights
                </button>
                <button className="studio-button" onClick={() => setView("Daily Work")}>
                  <CalendarCheck size={16} />
                  Daily Work
                  <span className="studio-button-count">{visibleTasks.filter(isActiveTask).length}</span>
                </button>
                <button className="studio-button" onClick={() => openTaskModal("")}>
                  <Plus size={16} />
                  New Task
                </button>
                {/* The database lets only admins and operations leads create projects. */}
                {companyWide && (
                  <button
                    className="studio-button studio-button--primary"
                    onClick={() => (onCreateProject ? onCreateProject() : setView("Projects"))}
                  >
                    <Plus size={16} />
                    New Project
                  </button>
                )}
              </>
            )}
          </div>
        </header>
        {/* Department cards and the queue already carry these counts. */}
        {!member && !(overview && teams.length > 0) && (
          <DashboardGreeting now={now} role={role} tasks={visibleTasks} projects={projects} />
        )}
        {member && <MemberWork tasks={myTasks} now={now} onOpenTask={onOpenTask} />}
        {!member && role !== "Admin" && (
          <MyDayStrip tasks={myTasks} now={now} onOpenTask={onOpenTask} onLogProgress={() => setView("My Tasks")} />
        )}
        {overview && focused && <DepartmentSwitcher teams={teams} selectedTeamId={selectedTeamId} onTeamChange={onTeamChange} />}
        {overview && !focused && teams.length > 0 && departmentCards}
        {overview && (department || taskOnly) && (
          <DepartmentWorkPanel
            teamName={department?.name ?? "Your team"}
            tasks={tasks}
            members={teamPeople}
            now={now}
            onOpenTask={onOpenTask}
            onViewAll={() => setView("Tasks")}
            onAddTask={role === "Admin" ? openTaskModal : undefined}
            note={role === "Admin" ? undefined : "You see only the tasks your account can read. Other people's tasks without a project are visible to admins only."}
          />
        )}
        {overview && focused && (
          <details className="rounded-2xl border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-semibold">All departments overview</summary>
            <div className="mt-3 flex flex-col gap-2">{departmentCards}</div>
          </details>
        )}
        {!member && !taskOnly && (
          <div className="studio-metrics">
            {allMetrics.map((metric) => (
              <MetricCard key={metric.label} {...metric} />
            ))}
          </div>
        )}

        {/* Dashboard Body: If Team Member (or TaskMaster Hub mode), show dedicated TeamMemberDashboard */}
        {(member && !taskOnly) || (!member && viewMode === "member") ? (
          <TeamMemberDashboard
            userName={userName}
            role={role}
            profileId={profileId}
            tasks={visibleTasks}
            projects={projects}
            people={people}
            teamPeople={teamPeople}
            now={now}
            onOpenTask={onOpenTask}
            onSelectProject={select}
            setView={setView}
            notify={notify}
            onRefresh={onRefresh}
            embedded={member}
          />
        ) : member || taskOnly ? null : (
          /* 2-Column Linear Workspace Layout: Primary Projects on Left, Triage/Insights on Right */
          <div className="grid grid-cols-1 2xl:grid-cols-12 gap-5 items-start">
            {/* Main Operational Column: Projects Table (7 cols on lg, 8 cols on xl) */}
            <div className="2xl:col-span-8 flex flex-col gap-5 min-w-0">
              <ProjectTable
                personal={role !== "Admin" && role !== "Operations Lead"}
                projects={projects}
                people={people}
                now={now}
                onSelect={select}
                onCalendar={() => setView("Calendar")}
                statusFilter={tableStatus}
                onStatusFilterChange={setTableStatus}
              />
            </div>

            {/* Triage & Companion Column: Approvals, Deadlines, and Studio Health (5 cols on lg, 4 cols on xl) */}
            <div className="grid grid-cols-1 md:grid-cols-2 items-start 2xl:col-span-4 2xl:grid-cols-1 gap-5 min-w-0">
              <ApprovalPanel
                onOpenTask={onOpenTask}
                now={now}
                tasks={tasks.filter(task=>task.status==="in_review" && canReviewTask(role,profileId,task,projects))}
                projects={projects}
                people={people}
                onReviewDecision={onReviewDecision}
                onViewAll={() => setView("Revisions")}
              />

              <DeadlineList
                tasks={visibleTasks}
                onOpenTask={onOpenTask}
                projects={projects}
                people={people}
                now={now}
                onSelect={select}
                onCalendar={() => setView("Calendar")}
              />

              <AttentionList
                tasks={visibleTasks}
                onOpenTask={onOpenTask}
                projects={projects}
                people={people}
                now={now}
                onSelect={select}
              />

              <StatusOverview projects={projects} onSelectStatus={filterTableTo} />

              <RecentUpdates
                tasks={visibleTasks}
                projects={projects}
                onOpenTask={onOpenTask}
                onSelectProject={select}
              />

              <TeamOverview
                partial={member}
                projects={projects}
                people={teamPeople}
                onViewTeam={!member ? () => setView("Team") : undefined}
              />
            </div>
          </div>
        )}
        <QuickTaskModal
          key={`${selectedTeamId}:${taskTitle}`}
          initialTitle={taskTitle}
          initialAssigneeId={member ? profileId : ""}
          open={quickTaskOpen}
          onClose={() => setQuickTaskOpen(false)}
          projects={projects}
          // Members add work for themselves; a department suggestion offers that department only.
          people={member ? [self] : taskTitle && department ? teamPeople : people}
          profileId={profileId}
          notify={notify}
          onRefresh={onRefresh}
        />
      </div>
    </LazyMotion>
  );
}
