"use client";

import React, { useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { useWorkspaceView } from "@/hooks/use-workspace-view";
import dynamic from "next/dynamic";
import { CommandPalette } from "@/components/command-palette";
import { Header } from "@/components/header";
import { Dashboard } from "@/components/views/dashboard";
import { ProjectsView } from "@/components/views/projects-view";
import { CalendarView } from "@/components/views/calendar-view";
import { TasksView } from "@/components/views/tasks-view";
import type { Project, Task, Role, User } from "@/lib/types";

const mockProjects = [
  {
    id: "proj-1",
    name: "Mobile Banking App Redesign",
    code: "MBR-01",
    status: "in_progress",
    priority: "high",
    client: "Apex Financial",
    start_date: "2026-10-15",
    deadline: "2026-11-20",
    completion_percentage: 65,
    project_type: "Design & Dev",
    description: "Complete UI/UX overhaul and mobile client implementation.",
  },
  {
    id: "proj-2",
    name: "Enterprise Design System",
    code: "EDS-02",
    status: "in_review",
    priority: "critical",
    client: "Acme Global",
    start_date: "2026-09-01",
    deadline: "2026-11-04",
    completion_percentage: 90,
    project_type: "System",
    description: "Tokenized UI component library for web and mobile.",
  },
  {
    id: "proj-3",
    name: "E-Commerce Checkout Flow",
    code: "ECC-03",
    status: "open",
    priority: "medium",
    client: "Nordic Goods",
    start_date: "2026-11-01",
    deadline: "2026-11-30",
    completion_percentage: 20,
    project_type: "Web App",
    description: "Frictionless one-click checkout and payments integration.",
  },
  {
    id: "proj-4",
    name: "SaaS Analytics Dashboard",
    code: "SAD-04",
    status: "delivered",
    priority: "high",
    client: "CloudScale Inc",
    start_date: "2026-08-10",
    deadline: "2026-10-25",
    completion_percentage: 100,
    project_type: "Dashboard",
    description: "Real-time metrics and event stream telemetry dashboards.",
  },
  {
    id: "proj-5",
    name: "Brand Identity & Guidelines",
    code: "BIG-05",
    status: "in_progress",
    priority: "urgent",
    client: "VenturePulse",
    start_date: "2026-10-01",
    deadline: "2026-11-05",
    completion_percentage: 85,
    project_type: "Branding",
    description:
      "Comprehensive logo, typography, color palette and brand guide.",
  },
] as unknown as Project[];

const mockTasks = [
  {
    id: "101",
    project_id: "proj-1",
    title: "Implement biometric authentication screen",
    status: "in_progress",
    state: "In Progress",
    priority: "high",
    due_at: "2026-11-10T17:00:00Z",
    due: "Nov 10",
    assignee_id: "user-1",
    owner: "Alex Mercer",
    completion_percentage: 50,
  },
  {
    id: "102",
    project_id: "proj-2",
    title: "Review accessibility contrast for dark mode tokens",
    status: "in_review",
    state: "In Review",
    priority: "critical",
    due_at: "2026-11-03T17:00:00Z",
    due: "Nov 3",
    assignee_id: "user-1",
    owner: "Alex Mercer",
    completion_percentage: 95,
  },
  {
    id: "103",
    project_id: "proj-5",
    title: "Finalize export assets for social media kit",
    status: "in_progress",
    state: "In Progress",
    priority: "urgent",
    due_at: "2026-11-05T12:00:00Z",
    due: "Nov 5",
    assignee_id: "user-2",
    owner: "Sarah Chen",
    completion_percentage: 80,
  },
  {
    id: "104",
    project_id: "proj-3",
    title: "Stripe Payment Element integration",
    status: "open",
    state: "Open",
    priority: "high",
    due_at: "2026-11-18T18:00:00Z",
    due: "Nov 18",
    assignee_id: "user-3",
    owner: "David Miller",
    completion_percentage: 10,
  },
] as unknown as Task[];

const mockPeople: User[] = [
  {
    id: "user-1",
    name: "Alex Mercer",
    email: "alex@redshadow.design",
    role: "admin",
    active: true,
  },
  {
    id: "user-2",
    name: "Sarah Chen",
    email: "sarah@redshadow.design",
    role: "project_leader",
    active: true,
  },
  {
    id: "user-3",
    name: "David Miller",
    email: "david@redshadow.design",
    role: "team_member",
    active: true,
  },
];

export default dynamic(() => Promise.resolve(PreviewPage), { ssr: false });

function PreviewPage() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [view, setView] = useWorkspaceView("Admin", "preview", () => {
    setMenuOpen(false);
    setPalette(false);
  });
  const [projectId, pickProject] = useState<string | null>(null);
  const showProject = (id: string) => {
    pickProject(id);
    setView("Projects");
  };
  const [role] = useState<Role>("Admin");

  return (
    <div className="relative min-h-screen w-full bg-background text-foreground">
      <CommandPalette
        open={palette}
        onOpenChange={setPalette}
        projects={mockProjects}
        tasks={mockTasks}
        onNavigate={setView}
        onSelectProject={showProject}
        onOpenTask={() => setView("Tasks")}
      />
      {menuOpen && (
        <button
          aria-label="Dismiss menu"
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <Sidebar
        view={view}
        setView={setView}
        role={role}
        userName="Alex Mercer"
        notifications={[]}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        setAccountPanel={() => {}}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
      />

      <div
        className={`min-w-0 min-h-screen ${
          sidebarCollapsed ? "lg:pl-[68px]" : "lg:pl-[232px]"
        }`}
      >
        <Header
          role={role}
          view={view}
          userName="Alex Mercer"
          currentUser={mockPeople[0]}
          projects={mockProjects}
          tasks={mockTasks}
          people={mockPeople}
          notifications={[]}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          setAccountPanel={() => {}}
          setView={setView}
          onProject={showProject}
          onTask={() => setView("Tasks")}
          onOpenCmdk={() => setPalette(true)}
          onToggleAi={() => {}}
        />

        <main
          key={view}
          className="workspace-content workspace-view min-w-0 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6"
        >
          {view === "Calendar" ? (
            <CalendarView
              preview
              projects={mockProjects}
              tasks={mockTasks}
              onSelectProject={showProject}
              onTasks={() => setView("Tasks")}
            />
          ) : view === "Tasks" ? (
            <TasksView
              tasks={mockTasks}
              projects={mockProjects}
              people={mockPeople}
              profileId="user-1"
              role={role}
              updateTask={() => {}}
              notify={(msg) => console.log(msg)}
              onOpenTask={(task) => console.log("Open task", task)}
            />
          ) : view === "Projects" ? (
            <ProjectsView
              initialProjectId={projectId}
              onClearInitialProject={() => pickProject(null)}
              projects={mockProjects}
              teams={[]}
              teamMembers={[]}
              tasks={mockTasks}
              role={role}
              people={mockPeople}
              profileId="user-1"
              notify={(msg) => console.log(msg)}
            />
          ) : (
            <Dashboard
              role={role}
              projects={mockProjects}
              tasks={mockTasks}
              people={mockPeople}
              profileId="user-1"
              userName="Alex Mercer"
              setView={setView}
              notify={(msg) => console.log(msg)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
