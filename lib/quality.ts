import { projectDepartmentIds } from "./team-scope";
import type { Project, Role, Task, Team, TeamMember, User } from "./types";
export const checks = [
  "Client requirements, dimensions and tolerances verified",
  "Fit, assembly mates and interference checked",
  "2D drawings, GD&T, title blocks and BOM reviewed",
  "Required STEP, STL, DXF, PDF and render exports generated",
  "Prototype or test print checked",
  "Final files shared via Zoho Cliq with clear names",
];
export type Check = { answer: string; note: string };
export type QaAction =
  "brief" | "log" | "check" | "design" | "verify" | "release" | "return";
export type QAEvent = {
  actor?: string;
  name: string;
  at: string;
  action: QaAction | "opened" | "reset" | "admin_delivery" | "milestone";
  data: {
    designerName?: string;
    note?: string;
    from?: string;
    entry?: number;
    pass?: boolean;
    brief?: string;
    checks?: Check[];
    startChecklist?: string;
  };
  version: number;
};
export type Sheet = {
  project_id: string;
  version: number;
  stage: "brief" | "work" | "verify" | "release" | "released";
  designer_id?: string;
  brief?: string;
  checks?: Check[];
  history: QAEvent[];
};
export const stages = {
  brief: "Opening brief",
  work: "Pre-delivery check",
  verify: "Lead verification",
  release: "Lead release",
  released: "Cleared for delivery",
};
export const actions = {
  opened: "Project opened",
  brief: "Brief submitted",
  log: "Work recorded",
  check: "Work reviewed",
  design: "Build checklist signed",
  verify: "Verification signed",
  release: "Release approved",
  return: "Changes requested",
  reset: "Sign-off reset",
  admin_delivery: "Delivered by admin (QA override)",
  milestone: "Milestone delivered – next milestone started",
};
export type Workspace = {
  projects: Project[];
  people: User[];
  pastStaff?: User[];
  tasks: Task[];
  teams: Team[];
  members: TeamMember[];
  role: Role;
  me: string;
};
export function eligible(p: Project, tasks: Task[]) {
  return new Set(
    [
      p.leader_id,
      ...(p.project_members ?? []).map((m) => m.user_id),
      ...tasks.filter((t) => t.project_id === p.id).map((t) => t.assignee_id),
    ].filter(Boolean),
  );
}
export function department(
  p: Project | undefined,
  person: string | undefined | null,
  teams: Team[],
  members: TeamMember[],
) {
  if (p) {
    const departments = projectDepartmentIds(p, teams, members);
    if (departments.size === 1) return [...departments][0];
    if (departments.size > 1) return "other";
  }
  const ids = teams.filter(
    (t) =>
      t.leader_id === person ||
      members.some((m) => m.team_id === t.id && m.user_id === person),
  );
  return ids.length === 1 ? ids[0].id : "other";
}
export function validChecks(values: Check[]) {
  return (
    values.length === checks.length &&
    values.every(
      (c) => c.answer === "Yes" || (c.answer === "N/A" && !!c.note.trim()),
    )
  );
}
export function lastReset(s: Sheet) {
  return (
    s.history
      .filter((h) => ["return", "reset", "brief", "milestone"].includes(h.action))
      .at(-1)?.version ?? 0
  );
}
export function pendingLog(s: Sheet) {
  return s.history.filter(
    (e) =>
      e.action === "log" &&
      e.version > lastReset(s) &&
      !s.history.some(
        (h) => h.action === "check" && Number(h.data.entry) === e.version,
      ),
  );
}
export function manages(p: Project, w: Workspace) {
  return (
    w.role === "Operations Lead" ||
    (w.role === "Project Leader" && p.leader_id === w.me)
  );
}
export function hasAction(p: Project, s: Sheet, w: Workspace) {
  return manages(p, w) && s.stage !== "released";
}
export function emptySheet(id: string): Sheet {
  return { project_id: id, version: 0, stage: "brief", history: [] };
}
export type Payload = {
  designer?: string;
  brief?: string;
  note?: string;
  checks?: Check[];
  entry?: number;
  pass?: boolean;
};
export function demoAction(
  s: Sheet,
  action: QaAction,
  d: Payload,
  u: User,
): Sheet {
  const data = JSON.parse(JSON.stringify(d));
  const history = [
    ...s.history,
    {
      action,
      actor: u.id,
      name: u.name,
      at: new Date().toISOString(),
      data,
      version: s.version + 1,
    },
  ];
  return {
    ...s,
    history,
    version: s.version + 1,
    ...(action === "brief"
      ? {
          stage: "work",
          designer_id: d.designer,
          brief: d.brief,
        }
      : action === "design"
        ? { stage: "verify", checks: d.checks }
        : action === "verify"
          ? { stage: "release" }
          : action === "release"
            ? { stage: "released" }
            : action === "return"
              ? { stage: "work", checks: undefined }
              : {}),
  };
}
export function performance(
  w: Workspace,
  sheets: Sheet[],
  days: number,
  team: string,
  now = Date.now(),
) {
  const { me, role, teams, members } = w;
  const mine = role === "Team Member";
  const projects = w.projects.filter(
    (p) => role !== "Project Leader" || p.leader_id === me,
  );
  const byId = new Map(projects.map((p) => [p.id, p]));
  const visibleTasks = w.tasks.filter((t) =>
    mine
      ? t.assignee_id === me
      : role === "Admin" ||
        t.assignee_id === me ||
        !!(t.project_id && byId.has(t.project_id)),
  );
  const who = new Set([
    me,
    ...visibleTasks.map((t) => t.assignee_id),
    ...projects.map((p) => p.leader_id),
    ...projects.flatMap((p) => p.project_members?.map((m) => m.user_id) ?? []),
  ]);
  const inTeam = (p: Project | undefined, id?: string | null) =>
    team === "all" || department(p, id, teams, members) === team;
  const since = days ? now - days * 86400000 : -Infinity;
  const recent = (at?: string | null) =>
    !!at && Date.parse(at) >= since && Date.parse(at) <= now;
  const tasks = visibleTasks.filter((t) =>
    inTeam(byId.get(t.project_id ?? ""), t.assignee_id),
  );
  const done = (t: Task) => ["completed", "closed"].includes(t.status);
  const open = tasks.filter((t) => !done(t) && t.status !== "cancelled");
  const roster =
    role === "Admin" || role === "Operations Lead"
      ? [...w.people, ...(w.pastStaff ?? []).filter((u) => who.has(u.id))]
      : w.people;
  const people = roster.filter((u) =>
    mine
      ? u.id === me
      : role === "Admin" || role === "Operations Lead" || who.has(u.id),
  );
  return people
    .map((u) => {
      const own = tasks.filter((t) => t.assignee_id === u.id);
      const ongoing = open.filter((t) => t.assignee_id === u.id);
      const finished = own.filter(
        (t) => done(t) && (!days || recent(t.reviewed_at)),
      );
      const timed = finished.filter(
        (t) =>
          t.due_at &&
          t.submitted_at &&
          Number.isFinite(Date.parse(t.due_at)) &&
          Number.isFinite(Date.parse(t.submitted_at)),
      );
      const led = projects.filter(
        (p) => p.leader_id === u.id && inTeam(p, u.id),
      );
      const events = sheets
        .filter((s) => {
          const p = byId.get(s.project_id);
          return p && inTeam(p, p.leader_id);
        })
        .flatMap((s) => s.history)
        .filter((h) => h.actor === u.id && recent(h.at));
      const reviews = tasks.filter(
        (t) => t.reviewer_id === u.id && recent(t.reviewed_at),
      );
      return {
        user: u,
        led: led.filter(
          (p) => !["delivered", "closed", "cancelled"].includes(p.status ?? ""),
        ),
        ongoing,
        finished,
        undated: own.filter((t) => done(t) && !t.reviewed_at).length,
        overdue: ongoing.filter(
          (t) =>
            t.status !== "in_review" && t.due_at && Date.parse(t.due_at) < now,
        ),
        returned: ongoing.filter((t) => t.status === "in_revision"),
        timed,
        onTime: timed.filter(
          (t) => Date.parse(t.submitted_at!) <= Date.parse(t.due_at!),
        ),
        reviews,
        events,
        submitted: ongoing.filter((t) => t.status === "in_review"),
        inTeam:
          inTeam(undefined, u.id) ||
          own.length > 0 ||
          led.length > 0 ||
          events.length > 0 ||
          reviews.length > 0,
      };
    })
    .filter((r) => r.inTeam);
}
