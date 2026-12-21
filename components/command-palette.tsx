"use client";

import React, { useEffect, useRef } from "react";
import { Command } from "cmdk";
import {
  Search,
  LayoutDashboard,
  Command as CommandIcon,
  ListTodo,
  UserRoundCheck,
  CalendarDays,
  Bot,
  Plus,
  Moon,
  Sun,
  CheckCircle2,
  X,
} from "lucide-react";
import { useTheme } from "next-themes";
import type { Project, Task, User, View } from "@/lib/types";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (view: View) => void;
  projects?: Project[];
  tasks?: Task[];
  people?: User[];
  onSelectProject?: (id: string) => void;
  onOpenTask?: (task: Task) => void;
  onCreateTask?: () => void;
  onCreateProject?: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  projects = [],
  tasks = [],
  people = [],
  onSelectProject,
  onOpenTask,
  onCreateTask,
  onCreateProject,
}: CommandPaletteProps) {
  const { theme, setTheme } = useTheme();
  const [query, setQuery] = React.useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current;
    if (!open || !el) return;
    const previous = document.activeElement as HTMLElement | null;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => {
      el.close();
      setQuery("");
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (!open && document.querySelector("dialog[open]")) return;
        e.preventDefault();
        setQuery("");
        onOpenChange(!open);
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;
  const words = query.toLowerCase().trim().split(/\s+/);
  const matches = (text: string) =>
    words.every((word) => text.toLowerCase().includes(word));
  const foundProjects = projects
    .filter((p) => matches([p.name, p.code, p.client].join(" ")))
    .slice(0, 12);
  const foundTasks = tasks
    .filter((t) => matches([t.title, t.owner, t.project].join(" ")))
    .slice(0, 12);
  const foundPeople = query.trim()
    ? people.filter((p) => matches(p.name)).slice(0, 8)
    : [];

  return (
    <dialog
      ref={modal}
      aria-label="Search and commands"
      className="portal-palette"
      onCancel={(e) => {
        e.preventDefault();
        onOpenChange(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div className="bg-card rounded-2xl border border-border shadow-2xl overflow-hidden">
        <Command
          label="Search and commands"
          className="w-full flex flex-col bg-transparent text-foreground"
        >
          <div className="flex items-center gap-2.5 px-4 border-b border-border">
            <Search size={16} className="text-muted-foreground shrink-0" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              aria-label="Search commands, projects and tasks"
              placeholder="Type a command, search projects, or jump to views…"
              className="w-full py-3.5 text-sm bg-transparent outline-none text-foreground placeholder:text-muted-foreground font-medium"
            />
            <button
              aria-label="Close search"
              onClick={() => onOpenChange(false)}
              className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <Command.List className="max-h-[min(52dvh,24rem)] overflow-y-auto overscroll-contain p-2 space-y-1">
            <Command.Empty className="p-6 text-center text-xs text-muted-foreground">
              No results found.
            </Command.Empty>

            {/* Quick Actions */}
            <Command.Group
              heading="Quick Actions"
              className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            >
              {onCreateTask && (
                <Command.Item
                  onSelect={() => {
                    onCreateTask();
                    onOpenChange(false);
                  }}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
                >
                  <Plus size={14} className="text-primary" />
                  <span>Create new task</span>
                </Command.Item>
              )}

              {onCreateProject && (
                <Command.Item
                  onSelect={() => {
                    onCreateProject();
                    onOpenChange(false);
                  }}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
                >
                  <CommandIcon size={14} className="text-primary" />
                  <span>Create new project</span>
                </Command.Item>
              )}

              <Command.Item
                onSelect={() => {
                  setTheme(theme === "dark" ? "light" : "dark");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                {theme === "dark" ? (
                  <Sun size={14} className="text-amber" />
                ) : (
                  <Moon size={14} className="text-purple" />
                )}
                <span>
                  Toggle theme ({theme === "dark" ? "Light" : "Dark"})
                </span>
              </Command.Item>
            </Command.Group>

            {/* Navigation */}
            <Command.Group
              heading="Views"
              className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            >
              <Command.Item
                onSelect={() => {
                  onNavigate("Dashboard");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                <LayoutDashboard size={14} />
                <span>Dashboard</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("Projects");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                <CommandIcon size={14} />
                <span>Projects</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("Tasks");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                <ListTodo size={14} />
                <span>Tasks</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("My Tasks");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                <UserRoundCheck size={14} />
                <span>My Tasks</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("Calendar");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                <CalendarDays size={14} />
                <span>Calendar</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("AI Assistant");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-primary hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
              >
                <Bot size={14} className="text-primary" />
                <span>AI Assistant</span>
              </Command.Item>
            </Command.Group>

            {/* Projects */}
            {projects.length > 0 && (
              <Command.Group
                heading="Projects"
                className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
              >
                {foundProjects.map((project) => (
                  <Command.Item
                    key={project.id}
                    value={`project ${project.name} ${project.code} ${project.client ?? ""} ${project.id}`}
                    onSelect={() => {
                      if (onSelectProject) onSelectProject(project.id);
                      else onNavigate("Projects");
                      onOpenChange(false);
                    }}
                    className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-2 w-2 rounded-full bg-primary" />
                      <span className="truncate">{project.name}</span>
                    </div>
                    {project.client && (
                      <span className="text-[10px] text-muted-foreground">
                        {project.client}
                      </span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Tasks */}
            {tasks.length > 0 && (
              <Command.Group
                heading="Tasks"
                className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
              >
                {foundTasks.map((task) => (
                  <Command.Item
                    key={task.id}
                    value={`task ${task.title} ${task.project ?? ""} ${task.owner ?? ""} ${task.id}`}
                    onSelect={() => {
                      if (onOpenTask) onOpenTask(task);
                      else onNavigate("Tasks");
                      onOpenChange(false);
                    }}
                    className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-subtle data-[selected=true]:bg-subtle cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2
                        size={13}
                        className="text-muted-foreground"
                      />
                      <span className="truncate">{task.title}</span>
                    </div>
                    {task.due_at && (
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(task.due_at).toLocaleDateString()}
                      </span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {foundPeople.length > 0 && (
              <Command.Group
                heading="Team"
                className="px-2 text-xs text-muted-foreground"
              >
                {foundPeople.map((person) => (
                  <Command.Item
                    key={person.id}
                    value={person.name + " " + person.id}
                    className="flex items-center px-2.5 rounded-lg text-foreground cursor-pointer"
                    onSelect={() => {
                      onOpenChange(false);
                      onNavigate("Team");
                    }}
                  >
                    {person.name}
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>

          <div className="flex items-center justify-between px-4 py-2 border-t border-border bg-subtle text-[11px] text-muted-foreground">
            <span>Navigation: ↑ ↓ · Select: Enter · Close: Esc</span>
            <span className="font-mono">Ctrl + K</span>
          </div>
        </Command>
      </div>
    </dialog>
  );
}
