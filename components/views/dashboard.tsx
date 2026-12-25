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
  ListTodo,
  Bot,
} from "lucide-react";
import type { Project, Role, Task, Team, User, View } from "@/lib/types";
import { DepartmentCards } from "@/components/dashboard/department-cards";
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

import { taskStatus } from "@/lib/task-focus";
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
  selectedTeamId = "all",
  onTeamChange,
}: DashboardProps) {
  const [now, setNow] = React.useState(() => Date.now());
  const [tableStatus, setTableStatus] = React.useState<string>("priority");
  const [quickTaskOpen, setQuickTaskOpen] = React.useState(false);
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
  const counts = useMemo(() => projectCounts(projects), [projects]);
  const active = useMemo(
    () => projects.filter(isActiveProject).length,
    [projects],
  );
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
  const memberMetrics = [
    {
      label: "Assigned Projects",
      value: projects.length,
      detail: `${active} active projects`,
      icon: Layers3,
      tone: "neutral",
      onClick: () => filterTableTo("all"),
    },
    {
      label: "Active Projects",
      value: active,
      detail: "Ongoing assignments",
      icon: Activity,
      tone: "cyan",
      onClick: () => filterTableTo("in_progress"),
    },
    {
      label: "My Tasks",
      value: myTasks.filter(isActiveTask).length,
      detail: "Active assignments",
      icon: ListTodo,
      tone: "blue",
      onClick: () => setView(member ? "My Work" : "My Tasks"),
    },
    {
      label: "In Progress",
      value: myTasks.filter((task) => taskStatus(task) === "in_progress").length,
      detail: "Work underway",
      icon: Activity,
      tone: "cyan",
      onClick: () => setView(member ? "My Work" : "My Tasks"),
    },
    {
      label: "In Review / Revision",
      value: myTasks.filter((task) =>
        ["in_review", "in_revision"].includes(taskStatus(task)),
      ).length,
      detail: "Awaiting feedback",
      icon: MessageSquare,
      tone: "amber",
      onClick: () => onTaskQueue ? onTaskQueue("review") : setView(member ? "My Work" : "My Tasks"),
    },
    {
      label: "Completed",
      value: myTasks.filter((task) =>
        ["completed", "closed"].includes(taskStatus(task)),
      ).length,
      detail: "Finished tasks",
      icon: CheckCircle2,
      tone: "green",
      onClick: () => setView(member ? "My Work" : "My Tasks"),
    },
  ];
  return (
    <LazyMotion features={domAnimation} strict>
      <div className="studio-dashboard">
        <header className="studio-page-heading">
          <div>
            <p className="studio-eyebrow">Red Shadow Designs / Studio Dashboard{teamName !== "All departments" && ` / ${teamName}`}</p>
            <div className="studio-greeting-title">
              <h1>{dashboardGreeting(now)}, {userName}.</h1>
            </div>
            <p>Here&apos;s what&apos;s happening with your projects today.</p>
          </div>
          <div className="studio-page-actions">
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
            <button
              className="studio-button"
              onClick={() => setView("AI Assistant")}
              title="Open AI Project Coordinator"
            >
              <Bot size={16} className="text-primary" />
              AI Insights
            </button>
            <button
              className="studio-button"
              onClick={() => setView(member ? "My Work" : "Daily Work")}
            >
              <CalendarCheck size={16} />
              {member ? "My Work" : "Daily Work"}
              <span className="studio-button-count">
                {visibleTasks.filter(isActiveTask).length}
              </span>
            </button>
            {!member && (
              <>
                <button
                  className="studio-button"
                  onClick={() => setQuickTaskOpen(true)}
                >
                  <Plus size={16} />
                  New Task
                </button>
                <button
                  className="studio-button studio-button--primary"
                  onClick={() =>
                    onCreateProject ? onCreateProject() : setView("Projects")
                  }
                >
                  <Plus size={16} />
                  New Project
                </button>
              </>
            )}
          </div>
        </header>
        <DashboardGreeting
          now={now}
          role={role}
          tasks={visibleTasks}
          projects={projects}
        />
        {!member && viewMode === "overview" && teams.length > 0 && (
          <DepartmentCards
            projects={allProjects ?? projects}
            teams={teams}
            selectedTeamId={selectedTeamId}
            onTeamChange={onTeamChange}
            now={now}
          />
        )}
        <div
          className={`studio-metrics ${member ? "studio-metrics--member" : ""}`}
        >
          {(member ? memberMetrics : allMetrics).map((metric) => (
            <MetricCard key={metric.label} {...metric} />
          ))}
        </div>

        {/* Dashboard Body: If Team Member (or TaskMaster Hub mode), show dedicated TeamMemberDashboard */}
        {member || viewMode === "member" ? (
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
          />
        ) : (
          /* 2-Column Linear Workspace Layout: Primary Projects on Left, Triage/Insights on Right */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Main Operational Column: Projects Table (7 cols on lg, 8 cols on xl) */}
            <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-5 min-w-0">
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
            <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-5 min-w-0">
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
          open={quickTaskOpen}
          onClose={() => setQuickTaskOpen(false)}
          projects={projects}
          people={people}
          profileId={profileId}
          notify={notify}
          onRefresh={onRefresh}
        />
      </div>
    </LazyMotion>
  );
}
