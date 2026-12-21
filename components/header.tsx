import { Bell, Menu as MenuIcon, Bot, Search, FileClock } from "lucide-react";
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
import { isProjectInRevision } from "@/lib/utils";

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

  const revisionCount =
    projects.filter(isProjectInRevision).length +
    tasks.filter((t) => ["in_review", "in_revision"].includes(t.status)).length;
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
      <div className="studio-search-slot">
        <GlobalSearch
          projects={projects}
          tasks={tasks}
          people={people}
          role={role}
          onProject={onProject}
          onTask={onTask}
          onView={setView}
        />
      </div>
      <div className="studio-toolbar-actions">
        {onOpenCmdk && (
          <button
            type="button"
            aria-label="Search and commands"
            title="Search and commands (Ctrl+K)"
            className="studio-icon-button studio-search-launcher"
            onClick={onOpenCmdk}
          >
            <Search size={19} />
          </button>
        )}
        <button
          className={`studio-reviews flex items-center gap-1.5 rounded-lg border px-2.5 min-h-10 py-1 text-xs font-semibold transition cursor-pointer ${
            view === "Revisions"
              ? "border-primary bg-primary/15 text-primary"
              : "border-border bg-card text-secondary-foreground hover:border-primary/50 hover:text-foreground"
          }`}
          aria-label={`Open Revisions, ${revisionCount} pending`}
          title="Task reviews and project revisions"
          onClick={() => setView("Revisions")}
        >
          <FileClock size={14} className="text-primary" />
          <span className="hidden md:inline">Revisions</span>
          {revisionCount > 0 && (
            <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
              {revisionCount}
            </span>
          )}
        </button>

        {onToggleAi && (
          <button
            className="studio-icon-button relative hover:bg-primary/10"
            aria-label="Open AI Assistant"
            title="Open AI Assistant"
            onClick={onToggleAi}
          >
            <Bot size={18} className="text-primary" />
          </button>
        )}
        <button
          className="studio-icon-button relative"
          aria-label={`Open notifications${unread ? `, ${unread} unread` : ""}`}
          title="Notifications"
          onClick={() => setView("Notifications")}
        >
          <Bell size={19} />
          {unread > 0 && (
            <span
              key={unread}
              className="portal-count absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
}
