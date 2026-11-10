"use client";

import React, { useEffect, useState } from "react";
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
import type { Project, Task, View } from "@/lib/types";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (view: View) => void;
  projects?: Project[];
  tasks?: Task[];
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
  onSelectProject,
  onOpenTask,
  onCreateTask,
  onCreateProject,
}: CommandPaletteProps) {
  const { theme, setTheme } = useTheme();
  const [search, setSearch] = useState("");

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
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

  return (
    <div className="fixed inset-0 z-[120] flex items-start justify-center pt-24 px-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="fixed inset-0"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />
      <div className="relative w-full max-w-xl rounded-2xl border border-border bg-[#1b1d24] shadow-2xl overflow-hidden z-10 animate-in zoom-in-95 duration-150">
        <Command
          value={search}
          onValueChange={setSearch}
          className="w-full flex flex-col bg-transparent text-foreground"
        >
          <div className="flex items-center gap-2.5 px-4 border-b border-border">
            <Search size={16} className="text-muted-foreground shrink-0" />
            <Command.Input
              autoFocus
              placeholder="Type a command, search projects, or jump to views..."
              className="w-full py-3.5 text-sm bg-transparent outline-none text-foreground placeholder:text-muted-foreground font-medium"
            />
            <button
              onClick={() => onOpenChange(false)}
              className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2 space-y-1">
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
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
                >
                  <Plus size={14} className="text-[#7c6af2]" />
                  <span>Create new task</span>
                  <span className="ml-auto text-[10px] text-muted-foreground font-mono">
                    N
                  </span>
                </Command.Item>
              )}

              {onCreateProject && (
                <Command.Item
                  onSelect={() => {
                    onCreateProject();
                    onOpenChange(false);
                  }}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
                >
                  <CommandIcon size={14} className="text-[#7c6af2]" />
                  <span>Create new project</span>
                </Command.Item>
              )}

              <Command.Item
                onSelect={() => {
                  setTheme(theme === "dark" ? "light" : "dark");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
              >
                {theme === "dark" ? (
                  <Sun size={14} className="text-amber" />
                ) : (
                  <Moon size={14} className="text-purple" />
                )}
                <span>Toggle theme ({theme === "dark" ? "Light" : "Dark"})</span>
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
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
              >
                <LayoutDashboard size={14} />
                <span>Dashboard</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("Projects");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
              >
                <CommandIcon size={14} />
                <span>Projects</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("Tasks");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
              >
                <ListTodo size={14} />
                <span>Tasks</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("My Tasks");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
              >
                <UserRoundCheck size={14} />
                <span>My Tasks</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("Calendar");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
              >
                <CalendarDays size={14} />
                <span>Calendar</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  onNavigate("AI Assistant");
                  onOpenChange(false);
                }}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-[#7c6af2] hover:bg-[#262933] cursor-pointer"
              >
                <Bot size={14} className="text-[#7c6af2]" />
                <span>AI Assistant</span>
              </Command.Item>
            </Command.Group>

            {/* Projects */}
            {projects.length > 0 && (
              <Command.Group
                heading="Projects"
                className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
              >
                {projects.slice(0, 6).map((project) => (
                  <Command.Item
                    key={project.id}
                    onSelect={() => {
                      if (onSelectProject) onSelectProject(project.id);
                      else onNavigate("Projects");
                      onOpenChange(false);
                    }}
                    className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-2 w-2 rounded-full bg-[#7c6af2]" />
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
                {tasks.slice(0, 6).map((task) => (
                  <Command.Item
                    key={task.id}
                    onSelect={() => {
                      if (onOpenTask) onOpenTask(task);
                      else onNavigate("Tasks");
                      onOpenChange(false);
                    }}
                    className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-[#262933] cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 size={13} className="text-muted-foreground" />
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
          </Command.List>

          <div className="flex items-center justify-between px-4 py-2 border-t border-border bg-[#14151a] text-[11px] text-muted-foreground">
            <span>Navigation: ↑ ↓ · Select: Enter · Close: Esc</span>
            <span className="font-mono">Ctrl + K</span>
          </div>
        </Command>
      </div>
    </div>
  );
}
