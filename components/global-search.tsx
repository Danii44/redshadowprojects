import { useCallback, useEffect, useRef, useState } from "react";
import { Command } from "cmdk";
import { Search, Folder, ListTodo, Users } from "lucide-react";
import type { Project, Task, User, View } from "@/lib/types";
import { visibleViewsByRole } from "@/lib/constants";
import type { Role } from "@/lib/types";

function filterSearchResult(value: string, search: string) {
  const searchWords = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!searchWords.length) return 0;

  const indexedWords = value.toLowerCase().split(/\s+/);
  const scores = searchWords.map((searchWord) => {
    if (indexedWords.some((word) => word.startsWith(searchWord))) return 1;
    if (indexedWords.some((word) => word.includes(searchWord))) return 0.5;
    return 0;
  });

  return scores.every(Boolean)
    ? scores.reduce<number>((total, score) => total + score, 0) / scores.length
    : 0;
}

export function GlobalSearch({
  projects,
  tasks,
  people,
  role,
  onProject,
  onTask,
  onView,
}: {
  projects: Project[];
  tasks: Task[];
  people: User[];
  role: Role;
  onProject: (id: string) => void;
  onTask: (task: Task) => void;
  onView: (view: View) => void;
}) {
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const closeSearch = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) closeSearch();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [closeSearch, open]);

  const run = (action: () => void) => {
    closeSearch();
    setSearchQuery("");
    action();
  };

  return (
    <div className="studio-global-search-container" ref={searchRef}>
      <Command
        className="studio-global-search"
        label="Search projects, tasks or team members"
        filter={filterSearchResult}
      >
        <Search size={16} aria-hidden="true" />
        <Command.Input
          ref={inputRef}
          value={searchQuery}
          onValueChange={(value) => {
            setSearchQuery(value);
            setOpen(Boolean(value.trim()));
          }}
          onFocus={() => setOpen(Boolean(searchQuery.trim()))}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeSearch();
          }}
          placeholder="Search projects, tasks or team members…"
          aria-label="Search projects, tasks or team members"
        />
        <kbd>⌘ / Ctrl K</kbd>
        {open && searchQuery.trim() && (
          <Command.List className="studio-search-dropdown">
            <Command.Empty>No results found.</Command.Empty>
            <Command.Group heading="Projects">
              {projects.map((project) => (
                <Command.Item
                  key={project.id}
                  value={`project ${project.name} ${project.code} ${project.client ?? ""}`}
                  onSelect={() => run(() => onProject(project.id))}
                >
                  <Folder size={16} />
                  <span>{project.name}</span>
                  <span className="studio-meta">Project</span>
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="Tasks">
              {tasks.map((task) => (
                <Command.Item
                  key={task.id}
                  value={`task ${task.title} ${task.owner} ${task.project}`}
                  onSelect={() => run(() => onTask(task))}
                >
                  <ListTodo size={16} />
                  <span>{task.title}</span>
                  <span className="studio-meta">{task.owner}</span>
                </Command.Item>
              ))}
            </Command.Group>
            {visibleViewsByRole[role].includes("Team") && (
              <Command.Group heading="Team">
                {people.map((person) => (
                  <Command.Item
                    key={person.id}
                    value={`team ${person.name} ${person.role}`}
                    onSelect={() => run(() => onView("Team"))}
                  >
                    <Users size={16} />
                    <span>{person.name}</span>
                    <span className="studio-meta">{person.role}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        )}
      </Command>
    </div>
  );
}
