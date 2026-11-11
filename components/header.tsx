import { Bell, Menu as MenuIcon, Bot, Command as CommandIcon, FileClock } from "lucide-react";
import type {
  Notification,
  Role,
  View,
  Project,
  Task,
  User,
} from "@/lib/types";
import { GlobalSearch } from "@/components/global-search";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { normalizeProjectStatus } from "@/lib/utils";

interface HeaderProps {
  role: Role;
  view: View;
  menuOpen: boolean;
  userName: string;
  currentUser?: User;
  projects: Project[];
  tasks: Task[];
  people: User[];
  setView: (view: View) => void;
  onProject: (id: string) => void;
  onTask: (task: Task) => void;
  notifications: Notification[];
  setMenuOpen: (open: boolean) => void;
  setAccountPanel: (panel: "profile" | "password" | null) => void;
  onToggleAi?: () => void;
  onOpenCmdk?: () => void;
}
export function Header({
  role,
  view,
  menuOpen,
  projects,
  tasks,
  people,
  setView,
  onProject,
  onTask,
  notifications,
  setMenuOpen,
  onToggleAi,
  onOpenCmdk,
}: HeaderProps) {
  const unread = notifications.filter(
    (notification) => !notification.read_at,
  ).length;

  const revisionCount = projects.filter(
    (project) => normalizeProjectStatus(project.status) === "revisions",
  ).length;
  return (
    <header className="workspace-toolbar studio-toolbar">
      <button
        className="studio-icon-button studio-mobile-nav"
        onClick={() => setMenuOpen(true)}
        aria-label="Open navigation"
        aria-expanded={menuOpen}
        aria-controls="workspace-navigation"
      >
        <MenuIcon size={21} />
      </button>
      <span className="studio-toolbar-title">{view}</span>
      <div className="flex-1 max-w-md mx-2 flex items-center gap-2">
        <GlobalSearch
          projects={projects}
          tasks={tasks}
          people={people}
          role={role}
          onProject={onProject}
          onTask={onTask}
          onView={setView}
        />
        {onOpenCmdk && (
          <button
            onClick={onOpenCmdk}
            title="Open command palette (Ctrl+K)"
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-border bg-[#1b1d24] px-2 py-1.5 text-[11px] font-mono text-muted-foreground hover:text-foreground hover:border-[#7c6af2] transition cursor-pointer"
          >
            <CommandIcon size={12} />
            <span>K</span>
          </button>
        )}
      </div>
      <div className="studio-toolbar-actions">
        <button
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
            view === "Revisions"
              ? "border-[#7C6AF2] bg-[#7C6AF2]/15 text-[#7C6AF2]"
              : "border-border bg-card text-secondary-foreground hover:border-[#7C6AF2]/50 hover:text-foreground"
          }`}
          aria-label="Open Revisions"
          title="Client Revisions"
          onClick={() => setView("Revisions")}
        >
          <FileClock size={14} className={view === "Revisions" ? "text-[#7C6AF2]" : "text-purple"} />
          <span className="hidden sm:inline">Revisions</span>
          {revisionCount > 0 && (
            <span className="rounded-full bg-purple-soft px-1.5 py-0.2 text-[10px] font-bold text-purple">
              {revisionCount}
            </span>
          )}
        </button>

        {onToggleAi && (
          <button
            className="studio-icon-button relative hover:bg-[#7c6af2]/10"
            aria-label="Open AI Assistant"
            title="Open AI Assistant"
            onClick={onToggleAi}
          >
            <Bot size={18} className="text-[#7c6af2]" />
          </button>
        )}
        <button
          className="studio-icon-button"
          aria-label={`Open notifications${unread ? `, ${unread} unread` : ""}`}
          title="Notifications"
          onClick={() => setView("Notifications")}
        >
          <Bell size={19} />
          {unread > 0 && <span className="studio-notification-dot" />}
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
}
