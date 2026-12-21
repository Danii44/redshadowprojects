"use client";
import { useState } from "react";
import { QualityView } from "@/components/views/quality-view";
import type { Sheet } from "@/lib/quality";
import type { Project, Task, User, Role } from "@/lib/types";
const now = Date.now(),
  date = (days: number) => new Date(now + days * 86400000).toISOString();
const people: User[] = ["Omar Ali", "Sara", "Zain", "Noor"].map((name, i) => ({
  name,
  id: String(i + 1),
  role: ["project_leader", "project_leader", "team_member", "admin"][i],
  active: true,
  email: null,
}));
const teams = ["Mechanical Design", "PCB Design", "Render and Animation"].map(
  (name, i) => ({ name, id: String(i + 1) }),
);
const members = people
  .slice(0, 3)
  .map((u, i) => ({ id: u.id, user_id: u.id, team_id: String(i + 1) }));
const projects = ["Drive housing", "Controller board", "Assembly render"].map(
  (name, i) => ({
    id: String(i + 1),
    team_id: String(i + 1),
    code: "SAMPLE-0" + (i + 1),
    name,
    leader_id: i === 1 ? "2" : "1",
    leader: i === 1 ? "Sara" : "Omar Ali",
    status: "open",
    created_at: date(-1),
    deadline: date(4 + i),
    requirements: "Check fit and dimensions against the approved brief.",
    project_members: [{ user_id: "3" }],
  }),
) as Project[];
const tasks = projects.flatMap((p, i) =>
  [0, 1].map((j) => ({
    id: p.id + j,
    title: ["Check dimensions", "Prepare files"][j],
    project_id: p.id,
    project: p.name,
    assignee_id: i === 0 ? "1" : "3",
    due_at: date(j ? 1 : -2),
    status: j ? "in_progress" : "completed",
    state: j ? "In progress" : "Completed",
    reviewer_id: j ? null : "2",
    submitted_at: j ? null : date(-3),
    reviewed_at: j ? null : date(-1),
  })),
) as Task[];
const roles: Role[] = [
  "Operations Lead",
  "Project Leader",
  "Team Member",
  "Admin",
];
export default function Preview() {
  const [idx, pick] = useState(0),
    [demo, setDemo] = useState<Sheet[]>([]);
  const me = people[idx].id;
  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-8">
      <header className="qa-line qa-hide mb-7 border-b border-border pb-4">
        <div>
          <b className="text-primary">RED SHADOW · QA PREVIEW</b>
          <p className="qa-muted">
            Sample projects only. Switch roles to view reports. Reload to reset.
          </p>
        </div>
        <select
          className="max-w-full rounded-xl border border-border p-3"
          aria-label="Preview role"
          value={idx}
          onChange={(e) => pick(+e.target.value)}
        >
          {roles.map((r, i) => (
            <option key={r} value={i}>
              {people[i].name} · {r}
            </option>
          ))}
        </select>
      </header>
      <QualityView
        key={me}
        preview
        demo={demo}
        setDemo={setDemo}
        workspace={{
          me,
          role: roles[idx],
          people,
          teams,
          members,
          projects:
            idx === 1 ? projects.filter((p) => p.leader_id === me) : projects,
          tasks: idx === 2 ? tasks.filter((t) => t.assignee_id === me) : tasks,
        }}
      />
    </main>
  );
}
