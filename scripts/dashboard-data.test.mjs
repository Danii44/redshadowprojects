import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = resolve(import.meta.dirname, "..");
const requirePackage = createRequire(import.meta.url);
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  let source = readFileSync(file, "utf8");
  if (file.endsWith("use-workspace.ts"))
    source += "\nexport { mapProjects, mapTasks, dedupeNotifications };";
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const compiledModule = { exports: {} };
  cache.set(file, compiledModule.exports);
  const localRequire = (name) => {
    if (name === "@/lib/supabase") return { supabase: null };
    if (name === "@/lib/notifications") return { sendBrowserNotification() {} };
    if (!name.startsWith(".") && !name.startsWith("@/"))
      return requirePackage(name);
    const base = name.startsWith("@/")
      ? resolve(root, name.slice(2))
      : resolve(dirname(file), name);
    return load([base, `${base}.ts`, `${base}.tsx`].find(existsSync));
  };
  new Function("require", "module", "exports", output)(
    localRequire,
    compiledModule,
    compiledModule.exports,
  );
  cache.set(file, compiledModule.exports);
  return compiledModule.exports;
}

const { mapProjects, mapTasks } = load(resolve(root, "hooks/use-workspace.ts"));
const { Dashboard } = load(resolve(root, "components/views/dashboard.tsx"));
const people = new Map([
  ["member", "Sample Member"],
  ["leader", "Sample Leader"],
]);
const rows = [
  {
    id: "assigned",
    name: "Assigned membership project",
    leader_id: "leader",
    status: "in_progress",
    project_members: [{ user_id: "member" }],
  },
  {
    id: "led",
    name: "Led project",
    leader_id: "member",
    status: "open",
    project_members: [],
  },
  {
    id: "private",
    name: "Other person's project",
    leader_id: "other",
    project_members: [],
  },
];
const projects = mapProjects(rows, people, "member", "Team Member");
assert.deepEqual(
  projects.map((project) => project.id),
  ["assigned", "led"],
);
assert.deepEqual(projects[0].project_members, [{ user_id: "member" }]);
const tasks = mapTasks(
  [
    {
      id: "active",
      title: "Assigned active task",
      project_id: "assigned",
      assignee_id: "member",
      status: "in_progress",
    },
    {
      id: "done",
      title: "Finished task",
      assignee_id: "member",
      status: "completed",
    },
    {
      id: "review",
      title: "Review task",
      assignee_id: "member",
      status: "in_review",
    },
    {
      id: "other",
      title: "Another member's task",
      assignee_id: "other",
      status: "open",
    },
  ],
  new Map(projects.map((project) => [project.id, project.name])),
  people,
  new Set(projects.map((project) => project.id)),
  "member",
  "Team Member",
);
assert.deepEqual(
  tasks.map((task) => task.id),
  ["active", "done", "review"],
);
const html = renderToStaticMarkup(
  React.createElement(Dashboard, {
    projects,
    tasks,
    role: "Team Member",
    profileId: "member",
    userName: "Sample Member",
    setView() {},
    notify() {},
  }),
);
assert.match(html, /Assigned membership project/);
assert.match(html, /Led project/); // The richer portfolio includes healthy active work.
assert.match(html, /Assigned active task/);
assert.match(html, /Review task/);
// A member gets one "My Work" header and one checklist: no second greeting, task list or counter tiles.
assert.equal(html.match(/<h1/g).length, 1);
assert.match(html, /<h1>My Work<\/h1>/);
assert.match(html, /aria-label="Next task"/);
assert.doesNotMatch(html, /My active tasks|Today Tasks|studio-metric|studio-briefing|Start Your Day|TaskMaster/);
assert.equal(html.match(/>AI Insights</g).length, 1);
assert.doesNotMatch(
  html,
  /Another member&#x27;s task|Other person&#x27;s project|No active tasks assigned|not assigned to any projects/,
);
assert.equal(mapProjects(rows, people, "member", "Admin").length, 3);
assert.equal(mapProjects(rows, people, "member", "Project Leader").length, 2);
const {
  isActiveProject,
  projectCounts,
  filterProjects,
  daysLeft,
  upcomingProjects,
  attentionProjects,
  projectProgress,
} = load(resolve(root, "components/dashboard/data.ts"));
assert.equal(isActiveProject({ ...projects[0], status: "open" }), true);
assert.equal(isActiveProject({ ...projects[0], status: "open", archived_at: "2026-10-01" }), false);
assert.equal(isActiveProject({ ...projects[0], status: "closed" }), false);
const { StatusBadge } = load(resolve(root, "components/ui/status-badge.tsx"));
const { calculateTimeLeft, projectStatusColor } = load(resolve(root, "lib/utils.ts"));
const renderTaskStatus = (status) =>
  renderToStaticMarkup(React.createElement(StatusBadge, { status, task: true }));
assert.match(renderTaskStatus("In Revision"), /studio-status--revisions/);
assert.match(renderTaskStatus("Cancelled"), /studio-status--cancelled/);
assert.equal(projectStatusColor("open"), "slate");
assert.equal(projectStatusColor("in_progress"), "blue");
assert.equal(projectStatusColor("in_review"), "purple");
assert.equal(projectStatusColor("on_hold"), "amber");
assert.equal(projectStatusColor("delivered"), "green");
assert.equal(projectStatusColor("cancelled"), "slate");
const originalDateNow = Date.now;
const urgencyNow = new Date(2026, 9, 5, 12).getTime();
Date.now = () => urgencyNow;
try {
  assert.equal(calculateTimeLeft(new Date(urgencyNow - 60 * 60 * 1000).toISOString()).urgencyLevel, "overdue");
  assert.equal(calculateTimeLeft(new Date(urgencyNow + 47 * 60 * 60 * 1000).toISOString()).urgencyLevel, "soon");
  assert.equal(calculateTimeLeft(new Date(2026, 9, 6, 17).toISOString()).urgencyLevel, "soon");
  assert.equal(calculateTimeLeft(new Date(2026, 9, 7, 17).toISOString()).label, "2d left");
  assert.equal(calculateTimeLeft(new Date(2026, 9, 8, 17).toISOString()).urgencyLevel, "normal");
} finally {
  Date.now = originalDateNow;
}
const projectRowStyles = readFileSync(resolve(root, "components/views/project-appearance.css"), "utf8");
const projectRowComponent = readFileSync(resolve(root, "components/views/project-table-row.tsx"), "utf8");
assert.match(projectRowStyles, /\.project-cell-editor\s*\{[^}]*position:\s*absolute/s);
assert.match(projectRowStyles, /\.project-list-row\s*>\s*\.project-cell-open\s*\{[^}]*z-index:\s*20/s);
assert.match(projectRowStyles, /\.project-list-row\[data-urgency="alert"\] td/);
assert.match(projectRowComponent, /document\.addEventListener\("pointerdown", handlePointerDown\)/);
assert.match(projectRowComponent, /target\.closest\(\`\[data-project-editor="\$\{editingField\}"\]\`\)/);
assert.match(projectRowComponent, /if \(event\.key === "Escape"\) setEditingField\(null\)/);
const now = new Date(2026, 9, 5, 12).getTime();
const dated = (id, status, day) => ({
  ...projects[0],
  id,
  status,
  deadline: new Date(2026, 9, day, 17).toISOString(),
});
const deadlineProjects = [
  dated("closed-late", "closed", 1),
  dated("late", "open", 3),
  dated("today", "in_review", 5),
  dated("soon", "revisions", 7),
  dated("next-week", "open", 12),
  dated("later", "open", 13),
];
assert.deepEqual(
  attentionProjects(deadlineProjects, now).map((project) => project.id),
  ["late", "today", "soon"],
);
assert.deepEqual(
  upcomingProjects(deadlineProjects, now).map((project) => project.id),
  ["today", "soon", "next-week"],
);
assert.equal(daysLeft(deadlineProjects[0], now).urgent, false);
assert.equal(daysLeft(deadlineProjects[1], now).label, "2d overdue");
assert.equal(
  projectProgress({ ...projects[0], completion_percentage: undefined }),
  null,
);
assert.equal(projectProgress({ ...projects[0], completion_percentage: 0 }), 0);
assert.equal(
  projectProgress({ ...projects[0], completion_percentage: 73 }),
  73,
);
assert.equal(projectCounts(deadlineProjects).closed, 1);
assert.equal(filterProjects(deadlineProjects, "membership", "open").length, 3);

// Verify that projects in revisions/review are excluded from the "priority" filter
const revisionSampleProjects = [
  { ...projects[0], id: "rev-1", name: "In Revision Project", status: "revisions", priority: "critical" },
  { ...projects[0], id: "rev-2", name: "In Review Project", status: "in_review", priority: "high" },
  { ...projects[0], id: "open-1", name: "Active Open Project", status: "open", priority: "high" },
  { ...projects[0], id: "prog-1", name: "Active In Progress", status: "in_progress", priority: "normal" },
];
const priorityFiltered = filterProjects(revisionSampleProjects, "", "priority");
assert.equal(priorityFiltered.length, 2);
assert.equal(priorityFiltered.some((p) => p.status === "revisions" || p.status === "in_review"), false);
const manyProjects = Array.from({ length: 34 }, (_, index) => ({
  ...projects[0],
  id: `test-${index}`,
  name: `Pagination sample ${index + 1}`,
}));
const adminHtml = renderToStaticMarkup(
  React.createElement(Dashboard, {
    projects: manyProjects,
    tasks,
    people: [],
    role: "Admin",
    profileId: "leader",
    userName: "Sample Admin",
    setView() {},
    notify() {},
  }),
);
assert.match(adminHtml, /All Projects/);
assert.equal((adminHtml.match(/aria-label="Select Pagination sample /g) ?? []).length, 15);
assert.match(adminHtml, /Search dashboard projects/);
const { ProjectTable } = load(resolve(root, "components/dashboard/project-table.tsx"));
const tableHtml = renderToStaticMarkup(React.createElement(ProjectTable, { projects: manyProjects, people: [], now, onSelect() {}, onCalendar() {} }));
assert.match(tableHtml, /of 34 projects/);
assert.equal((tableHtml.match(/aria-label="Select Pagination sample /g) ?? []).length, 15);
assert.match(adminHtml, /Request Changes/);
assert.match(adminHtml, /New Project/);
assert.doesNotMatch(html, /Request Changes|New Project/);
const leaderHtml = renderToStaticMarkup(React.createElement(Dashboard, {
  projects, tasks, role: "Project Leader", profileId: "member", userName: "Sample Leader", setView() {}, notify() {},
}));
assert.doesNotMatch(leaderHtml, /Request Changes/, "Leads cannot approve their own personal task");
const assignedReview = {...tasks.find(t=>t.status==="in_review"),project_id:"led",assignee_id:"other"};
const scopedLead = renderToStaticMarkup(React.createElement(Dashboard, {
  projects, tasks:[assignedReview], role:"Project Leader", profileId:"member", userName:"Sample Leader", setView(){}, notify(){},
}));
assert.match(scopedLead, /Request Changes/, "Leads can review submissions in projects they lead");
// projects insert: admins and operations leads only (see scripts/department-access-db.test.cjs).
assert.doesNotMatch(leaderHtml, /New Project/);
assert.match(leaderHtml, /New Task/);
const emptyHtml = renderToStaticMarkup(React.createElement(Dashboard, {
  projects: [], tasks: [], role: "Team Member", profileId: "member", userName: "Sample Member", setView() {}, notify() {},
}));
assert.match(emptyHtml, /Nothing assigned right now/);
console.log(
  "Dashboard regression passed: role visibility, membership, task counts, real progress, urgency ordering, 7-day window, and 15-row pagination.",
);

const { TasksView } = load(resolve(root, "components/views/tasks-view.tsx"));
const taskFixture = { id: "panel-task", title: "Panel task", state: "Open", status: "open", owner: "Sample Member", assignee_id: "member", project_id: "panel-project", project: "Assigned project", initials: "SM", due: "No deadline", created_by: "leader" };
const taskPanelProps = { detailOnly: true, tasks: [taskFixture], projects: [], people: [{id:"member", name:"Sample Member", role:"team_member"}], profileId:"member", updateTask() {}, notify() {} };
const memberPanelHtml = renderToStaticMarkup(React.createElement(TasksView, {...taskPanelProps, role:"Team Member"}));
assert.match(memberPanelHtml, /Log Work/);
assert.doesNotMatch(memberPanelHtml, /Delete task|Status for Panel task|Assign Panel task|Task filters/);
const managerPanelHtml = renderToStaticMarkup(React.createElement(TasksView, {...taskPanelProps, role:"Admin"}));
assert.match(managerPanelHtml, /Status for Panel task/);
assert.match(managerPanelHtml, /Assign Panel task/);
assert.match(managerPanelHtml, /Edit Panel task/);
assert.doesNotMatch(managerPanelHtml, /Log Work/);
const finishedPanelHtml = renderToStaticMarkup(React.createElement(TasksView, {...taskPanelProps, tasks:[{...taskFixture, state:"Completed", status:"completed"}], role:"Team Member"}));
assert.match(finishedPanelHtml, /Panel task/);
assert.doesNotMatch(finishedPanelHtml, /Log Work|No tasks found/);
console.log("Task panel regression passed: member/manager controls, finished task visibility, and compact presentation.");

const { scopeWorkspaceToTeam } = load(resolve(root, "lib/team-scope.ts"));
const scopeTasks = [
  { id: "a", assignee_id: "member", project_id: "p1" },
  { id: "b", assignee_id: "leader", project_id: null },
  { id: "c", assignee_id: "other", project_id: "p1" },
  { id: "d", assignee_id: null },
  { id: "e", assignee_id: "member", project_id: "p2" },
  { id: "f", assignee_id: "member", project_id: "p3" },
  { id: "g", assignee_id: "member", project_id: "p4" },
  { id: "h", assignee_id: "other", project_id: "p4" },
  { id: "l", assignee_id: "member", project_id: null },
];
const scopeProjects = [
  { id: "p1", team_id: "t1" },
  { id: "p2", team_id: "t1", project_members: [{ user_id: "member" }] },
  { id: "p3", team_id: "t2", leader_id: "other" },
  { id: "p4" },
];
const scopePeople = [{ id: "member" }, { id: "leader" }, { id: "other" }];
const memberships = [{ team_id: "t1", user_id: "member" }, { team_id: "t2", user_id: "other" }];
const scoped = scopeWorkspaceToTeam({ id: "t1", leader_id: "leader" }, memberships, scopeTasks, scopeProjects, scopePeople);
// "l" has no project but its assignee is a member; "b" belongs to a lead who is not a member.
assert.deepEqual(scoped.tasks.map(task => task.id), ["a", "c", "e", "g", "l"]);
const { ownDepartmentId } = load(resolve(root, "lib/team-scope.ts"));
const departments = [{ id: "t1" }, { id: "t2" }];
assert.equal(ownDepartmentId("Team Member", "member", departments, memberships), "t1");
assert.equal(ownDepartmentId("Project Leader", "other", departments, memberships), "t2");
assert.equal(ownDepartmentId("Admin", "member", departments, memberships), "all");
assert.equal(ownDepartmentId("Team Member", "nobody", departments, memberships), "all");
assert.equal(ownDepartmentId("Team Member", "member", departments, [...memberships, { team_id: "t2", user_id: "member" }]), "all");
assert.deepEqual(scoped.projects.map(project => project.id), ["p1", "p2", "p4"]);
assert.deepEqual(scoped.people.map(person => person.id), ["member", "leader"]);
assert.deepEqual(scoped.teamPeople.map(person => person.id), ["member", "leader"]);
assert.equal(scopeWorkspaceToTeam(undefined, memberships, scopeTasks, scopeProjects, scopePeople).tasks, scopeTasks);
assert.equal(scopeWorkspaceToTeam({ id: "empty" }, memberships, scopeTasks, scopeProjects, scopePeople).tasks.length, 0);
console.log("Department scope regressions passed: project departments and legacy assignee fallback work, and other-department tasks are excluded, and tasks without a project follow their assignee's department.");

const { summarizeDepartments, workQueue, taskFlag, taskSuggestions } = load(resolve(root, "lib/department-summary.ts"));
const now0 = Date.parse("2027-01-05T12:00:00");
const six = ["Mechanical Design Team", "PCB Design Team", "Render and Animation Team", "Marketing", "House Keeping", "HR"].map((name, i) => ({ id: `d${i}`, name }));
const extra = [...six, { id: "d9", name: "Quality Lab" }];
const crew = [{ team_id: "d3", user_id: "mk" }, { team_id: "d9", user_id: "ql" }];
const work = [
  { id: "1", assignee_id: "mk", project_id: null, status: "in_progress", state: "In Progress", due_at: "2027-01-04T10:00:00" },
  { id: "2", assignee_id: "mk", project_id: null, status: "in_progress", state: "In Progress", blocked_reason: "waiting" },
  { id: "3", assignee_id: "mk", project_id: null, status: "completed", state: "Completed" },
  { id: "4", assignee_id: "ql", project_id: null, status: "open", state: "Open" },
];
const cards = summarizeDepartments(extra, crew, [], work, [{ id: "mk" }, { id: "ql" }], now0);
assert.equal(cards.length, 7, "every configured department appears, including empty and new ones");
const marketing = cards.find(c => c.team.name === "Marketing");
assert.deepEqual([marketing.members, marketing.tasks, marketing.overdue, marketing.blocked, marketing.projects], [1, 2, 1, 1, 0]);
assert.equal(cards.find(c => c.team.name === "Quality Lab").tasks, 1);
assert.equal(cards.find(c => c.team.name === "HR").tasks, 0);
assert.deepEqual(workQueue(work, now0).map(t => t.id), ["1", "2", "4"]);
assert.equal(taskFlag({ status: "in_review", state: "In Review", due_at: "2027-01-01" }, now0), "review");
assert.deepEqual(taskSuggestions("Quality Lab"), ["Task: "]);
assert.ok(taskSuggestions("Marketing").every(s => !/send /i.test(s) || /do not send/i.test(s)));
const marketingHtml = renderToStaticMarkup(React.createElement(Dashboard, {
  projects: [], tasks: work.slice(0, 3), allTasks: work, teams: extra, teamMembers: crew, selectedTeamId: "d3", teamName: "Marketing",
  teamPeople: [{ id: "mk", name: "Sample Marketer" }], people: [{ id: "mk", name: "Sample Marketer" }], role: "Admin", profileId: "boss", userName: "Sample Admin", setView() {}, notify() {},
}));
assert.match(marketingHtml, /Marketing · work queue/);
assert.match(marketingHtml, /Lead research/);
assert.doesNotMatch(marketingHtml, /Total Projects|studio-project-table|My day/);
const soloHtml = renderToStaticMarkup(React.createElement(Dashboard, {
  projects: [], tasks: work.slice(0, 1), role: "Team Member", profileId: "mk", userName: "Sample Member", setView() {}, notify() {},
}));
assert.match(soloHtml, /aria-label="Next task"/);
assert.doesNotMatch(soloHtml, /Assigned Projects|Active Projects|My Projects|New Project/);
const { dueState, recordedProgress, matchesTaskFocus: focusMatch } = load(resolve(root, "lib/task-focus.ts"));
const noon = Date.parse("2027-01-05T07:00:00Z"); // 12:00 in Karachi
assert.equal(dueState("2027-01-05T00:00:00+00:00", noon), "today", "a date-only deadline lasts the whole day");
assert.equal(dueState("2027-01-05", noon), "today");
assert.equal(dueState("2027-01-04T00:00:00.000Z", noon), "overdue");
assert.equal(dueState("2027-01-05T06:00:00Z", noon), "overdue", "a timed deadline passes at its time");
assert.equal(dueState("2027-01-05T12:00:00Z", noon), "today");
assert.equal(dueState("2027-01-05T20:00:00Z", noon), "upcoming", "already the next day in Karachi");
assert.equal(dueState(null, noon), null);
// Karachi midnight is 19:00 UTC.
const beforeMidnight = Date.parse("2027-01-05T18:59:00Z"), afterMidnight = Date.parse("2027-01-05T19:01:00Z");
assert.equal(dueState("2027-01-05", beforeMidnight), "today");
assert.equal(dueState("2027-01-05", afterMidnight), "overdue");
assert.equal(dueState("2027-01-06", afterMidnight), "today");
const { dateLabel } = load(resolve(root, "components/dashboard/data.ts"));
assert.equal(dateLabel("2027-01-05T00:00:00+00:00"), "Jan 5, 2027");
assert.equal(dateLabel("2027-01-05T19:30:00Z"), "Jan 6, 2027", "labels use the Karachi day");
const submitted = { state: "In Review", status: "in_review", due_at: "2027-01-01" };
assert.ok(!focusMatch(submitted, "overdue", noon), "submitted work is not overdue for the assignee");
assert.equal(recordedProgress({ state: "In Progress", completion_percentage: 0 }), null);
assert.equal(recordedProgress({ state: "In Review" }), null);
assert.equal(recordedProgress({ state: "Open", completion_percentage: 40 }), 40);
assert.equal(recordedProgress({ state: "Completed", status: "completed" }), 100);

// Real-shaped fictional rows, rendered for each role.
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10) + "T00:00:00+00:00";
const row = (id, title, assignee_id, extra = {}) => ({ id, title, assignee_id, project_id: null, status: "open", state: "Open", priority: "normal", completion_percentage: 0, due_at: day(3), due: day(3), ...extra });
const hrRows = [row("h1", "Onboarding step: desk setup", "hr"), row("h2", "Office policy task: review", "hr", { status: "in_review", state: "In Review", due_at: day(-2) })];
const view = (props) => renderToStaticMarkup(React.createElement(Dashboard, { projects: [], tasks: [], userName: "Sample", setView() {}, notify() {}, ...props }));
const hrHtml = view({ role: "Team Member", profileId: "hr", tasks: hrRows, teamName: "HR" });
assert.match(hrHtml, /Due today \(0\)/, "future work is never listed as due today");
assert.match(hrHtml, /Next up \(1\)/);
assert.doesNotMatch(hrHtml, /\d+%|Not logged/, "a stored 0 is shown as no percentage");
assert.match(hrHtml, /Waiting for review \(1\)/);
assert.doesNotMatch(hrHtml, /Overdue \(|AI Insights|New Project/);
assert.equal(hrHtml.split("Office policy task: review").length - 1, 1, "each task is listed once");

const companyTeams = [{ id: "d3", name: "Marketing" }, { id: "d5", name: "HR" }];
const opsHtml = view({ role: "Operations Lead", profileId: "ops", teams: companyTeams, teamMembers: [], selectedTeamId: "d3", tasks: [] });
assert.match(opsHtml, /aria-label="Department"/);
assert.match(opsHtml, /All departments overview/);
assert.ok(opsHtml.indexOf("work queue") < opsHtml.indexOf("All departments overview"), "the chosen queue comes before the other cards");
assert.match(opsHtml, /account can read/);
assert.doesNotMatch(opsHtml, /Add task:|studio-briefing/);

const lateRows = [row("o1", "Late follow-up", "mk", { due_at: day(-1) })];
const cardsHtml = view({ role: "Admin", profileId: "boss", teams: companyTeams, teamMembers: [{ team_id: "d3", user_id: "mk" }], projects, tasks: lateRows, allTasks: lateRows, people: [{ id: "mk", name: "Sample Marketer", role: "team_member" }] });
assert.match(cardsHtml, /Needs attention[\s\S]*Late follow-up/, "overdue tasks counted on cards are also listed");

// Suggested-task dialog: rendered only, nothing is submitted.
const { QuickTaskModal } = load(resolve(root, "components/dashboard/quick-task-modal.tsx"));
const dialog = (props) => renderToStaticMarkup(React.createElement(QuickTaskModal, { open: true, onClose() {}, projects: [], profileId: "boss", notify() {}, people: [{ id: "mk", name: "Sample Marketer", role: "team_member" }], ...props }));
assert.match(dialog({ initialTitle: "Follow-up: " }), /value="Follow-up: "/);
assert.match(dialog({ initialAssigneeId: "mk" }), /<option value="mk" selected="">Sample Marketer/);
console.log("Role and department view regressions passed.");

const { TaskDeadlineEditor } = load(resolve(root, "components/tasks/task-deadline-editor.tsx"));
const deadlineProps = { task: { id: "deadline-task", title: "Sample deadline task" }, notify() {}, onRefresh() {} };
assert.match(renderToStaticMarkup(React.createElement(TaskDeadlineEditor, { ...deadlineProps, role: "Admin" })), /Change deadline/);
for (const role of ["Project Leader", "Team Member"]) {
  assert.equal(renderToStaticMarkup(React.createElement(TaskDeadlineEditor, { ...deadlineProps, role })), "");
}
console.log("Admin deadline control visibility regressions passed.");

const listProps = { ...taskPanelProps, projects: [{ id: "panel-project", team_id: "dept" }], detailOnly: false, role: "Admin", onOpenTask() {}, teams: [{ id: "dept", name: "Design" }], teamMembers: [{ team_id: "dept", user_id: "member" }], selectedTeamId: "dept", onTeamChange() {} };
const listHtml = renderToStaticMarkup(React.createElement(TasksView, listProps));
assert.match(listHtml, /Filter tasks by department team/);
assert.match(listHtml, /Filter tasks by team member/);
assert.match(listHtml, /aria-pressed="false">Sample Member<\/button>/);
assert.match(listHtml, /aria-pressed="true">All members<\/button>/);
assert.match(listHtml, /class="task-list-row"/);
assert.match(listHtml, /aria-label="Edit Panel task"/);
assert.match(listHtml, /task-extra-filters[^>]*hidden/);
assert.doesNotMatch(listHtml, /Delete task|Change deadline|Assign Panel task|Status for Panel task|Task overview/);
const departmentTaskHtml = renderToStaticMarkup(React.createElement(TasksView, {
  ...listProps,
  projects: [
    { id: "shared-project", team_id: "dept" },
    { id: "other-project", team_id: "other-dept" },
  ],
  tasks: [
    { ...taskFixture, id: "department-task", title: "Design department task", project_id: "shared-project" },
    { ...taskFixture, id: "other-task", title: "Other department task", assignee_id: "other", owner: "Other Member", project_id: "other-project" },
  ],
}));
assert.match(departmentTaskHtml, /Design department task/);
assert.doesNotMatch(departmentTaskHtml, /Other department task/);
const emptyTeamHtml = renderToStaticMarkup(React.createElement(TasksView, { ...listProps, teams: [{ id: "empty-dept", name: "Empty department" }], selectedTeamId: "empty-dept", teamMembers: [] }));
assert.match(emptyTeamHtml, /No tasks found/);
assert.match(emptyTeamHtml, /Reset filters/);
assert.match(managerPanelHtml, /Change deadline/);
assert.match(memberPanelHtml, /Submit for review/);
assert.match(html, /studio-greeting-title/);
assert.equal((html.match(/class="studio-metric"/g) ?? []).length, 0, "members see no duplicate counter tiles");
console.log("Simplified task UX regressions passed: department filtering, empty states, compact list, and role-specific detail actions.");

const { matchesTaskFocus } = load(resolve(root, "lib/task-focus.ts"));
const focusNow = new Date(2026, 9, 7, 12).getTime();
const overdueTask = { ...taskFixture, due_at: new Date(focusNow - 3600000).toISOString(), blocked_reason: "Waiting for client dimensions" };
assert.equal(matchesTaskFocus(overdueTask, "overdue", focusNow), true);
assert.equal(matchesTaskFocus(overdueTask, "today", focusNow), false, "an overdue task is not also due today");
assert.equal(matchesTaskFocus(overdueTask, "blocked", focusNow), true);
for (const status of ["completed", "closed", "cancelled"]) {
  for (const focus of ["overdue", "today", "blocked", "unassigned", "review"]) {
    assert.equal(matchesTaskFocus({ ...overdueTask, status, assignee_id: null }, focus, focusNow), false);
  }
}
assert.equal(matchesTaskFocus({ ...taskFixture, status: "in_revision" }, "review", focusNow), false);
assert.equal(matchesTaskFocus({ ...taskFixture, status: "in_review" }, "review", focusNow), true);
assert.equal(matchesTaskFocus({ ...taskFixture, due_at: "invalid" }, "overdue", focusNow), false);
const focusHtml = renderToStaticMarkup(React.createElement(TasksView, { ...listProps, tasks: [overdueTask], initialFocus: "review" }));
assert.match(focusHtml, /No tasks found/);
assert.match(focusHtml, /Clear work queue/);
const { ApprovalPanel } = load(resolve(root, "components/dashboard/approval-panel.tsx"));
const queueHtml = renderToStaticMarkup(React.createElement(ApprovalPanel, { tasks: [
  { ...taskFixture, id: "revision", title: "Revision work", status: "in_revision" },
  { ...taskFixture, id: "recent", title: "Recent submission", status: "in_review", submitted_at: new Date(focusNow - 3600000).toISOString() },
  { ...taskFixture, id: "old", title: "Old submission", status: "in_review", submitted_at: new Date(focusNow - 3 * 86400000).toISOString() },
], projects: [], people: [], now: focusNow, onViewAll() {} }));
assert.doesNotMatch(queueHtml, /Revision work/);
assert.ok(queueHtml.indexOf("Old submission") < queueHtml.indexOf("Recent submission"));
assert.match(queueHtml, /Waiting 3d/);
const sixReviewHtml = renderToStaticMarkup(React.createElement(ApprovalPanel, {
  tasks: Array.from({ length: 6 }, (_, index) => ({ ...taskFixture, id: `review-${index}`, title: `Review item ${index + 1}`, status: "in_review" })),
  projects: [], people: [], now: focusNow, onViewAll() {},
}));
assert.equal((sixReviewHtml.match(/aria-roledescription="slide"/g) ?? []).length, 6);
assert.match(sixReviewHtml, /6 of 6: Review item 6/);
assert.match(sixReviewHtml, /Previous review/);
assert.match(sixReviewHtml, /Next review/);
assert.doesNotMatch(sixReviewHtml, /Showing 4 of/);

const { projectAttentionReasons } = load(resolve(root, "components/dashboard/data.ts"));
assert.deepEqual(projectAttentionReasons({ id: "done", status: "closed" }, [overdueTask], focusNow), []);
assert.ok(projectAttentionReasons({ id: "work", status: "open", leader_id: "member", deadline: null }, [{ ...overdueTask, project_id: "work" }], focusNow).includes("1 blocked task"));
console.log("Dashboard action regressions passed: terminal states excluded, exact review queue, oldest-first submissions, focused navigation, and project warning reasons.");

const { ProjectPortfolio } = load(resolve(root, "components/dashboard/project-portfolio.tsx"));
const portfolioProps = { projects: [{ ...projects[0], completion_percentage: null }], tasks: [], people: [], now: focusNow, onSelect() {}, onViewAll() {} };
const unknownProgressHtml = renderToStaticMarkup(React.createElement(ProjectPortfolio, portfolioProps));
assert.match(unknownProgressHtml, /Not recorded/);
assert.doesNotMatch(unknownProgressHtml, /<progress/);
const zeroProgressHtml = renderToStaticMarkup(React.createElement(ProjectPortfolio, { ...portfolioProps, projects: [{ ...projects[0], completion_percentage: 0 }] }));
assert.match(zeroProgressHtml, /<progress value="0" max="100"/);
const { WorkDistribution, RecentUpdates } = load(resolve(root, "components/dashboard/work-insights.tsx"));
const distributionHtml = renderToStaticMarkup(React.createElement(WorkDistribution, { tasks: [{ ...taskFixture, status: "completed" }, { ...taskFixture, id: "cancelled", status: "cancelled" }] }));
assert.match(distributionHtml, /Completed: 1 of 2 tasks/);
assert.match(distributionHtml, /Cancelled: 1 of 2 tasks/);
const updatesHtml = renderToStaticMarkup(React.createElement(RecentUpdates, { projects: [], tasks: [
  { ...taskFixture, id: "older", title: "Older update", updated_at: new Date(focusNow - 86400000).toISOString() },
  { ...taskFixture, id: "newer", title: "Newer update", updated_at: new Date(focusNow).toISOString() },
  { ...taskFixture, id: "invalid", title: "Invalid update", updated_at: "not-a-date" },
], onSelectProject() {} }));
assert.ok(updatesHtml.indexOf("Newer update") < updatesHtml.indexOf("Older update"));
assert.doesNotMatch(updatesHtml, /Invalid update/);
assert.match(adminHtml, /Team overview/);
assert.doesNotMatch(html, /Team workload/);
console.log("Rich dashboard regressions passed: bounded portfolio, unknown versus zero progress, task distribution, recent update ordering, and role-specific workload.");

// Visibility is based on IDs, including projects related only by assigned tasks.
const taskLinked = mapProjects([...rows, { id: "task-only", name: "Task-linked project", project_members: [] }], people, "member", "Team Member", new Set(["task-only"]));
assert.deepEqual(taskLinked.map(project => project.id), ["assigned", "led", "task-only"]);
const { accessibleTeamDirectory } = load(resolve(root, "lib/team-scope.ts"));
const departmentRows = [{ id: "own", name: "Design", leader_id: "leader" }, { id: "led", name: "CAD", leader_id: "member" }, { id: "other", name: "Finance", leader_id: "other" }];
const membershipRows = [{ team_id: "own", user_id: "member" }, { team_id: "own", user_id: "peer" }, { team_id: "other", user_id: "other" }];
const memberDirectory = accessibleTeamDirectory("Team Member", "member", departmentRows, membershipRows);
assert.deepEqual(memberDirectory.teams.map(team => team.id), ["own", "led"]);
assert.ok(memberDirectory.personIds.has("peer"));
assert.ok(memberDirectory.personIds.has("leader"));
assert.ok(!memberDirectory.personIds.has("other"));
assert.equal(accessibleTeamDirectory("Admin", "admin", departmentRows, membershipRows).teams.length, 3);
assert.equal(accessibleTeamDirectory("Team Member", "no-team", departmentRows, membershipRows).teams.length, 0);
const duplicateNameHtml = renderToStaticMarkup(React.createElement(Dashboard, {
 projects: [], tasks: [{ ...taskFixture, id: "other-person", assignee_id: "other", owner: "Sample Member", title: "Private same-name task" }],
 role: "Team Member", profileId: "member", userName: "Sample Member", setView() {}, notify() {},
}));
assert.doesNotMatch(duplicateNameHtml, /Private same-name task/);
const { DashboardGreeting } = load(resolve(root, "components/views/dashboard-greeting.tsx"));
const todayMorning = new Date(focusNow); todayMorning.setHours(0, 0, 0, 0);
const briefingHtml = renderToStaticMarkup(React.createElement(DashboardGreeting, {
 now: focusNow, role: "Admin", projects: [{ id:"today", status:"open", deadline:todayMorning.toISOString() }],
 tasks: [{ ...taskFixture, status:"completed", state:"Open", due_at:new Date(focusNow-86400000).toISOString() }],
}));
assert.match(briefingHtml, /No active tasks/);
assert.doesNotMatch(briefingHtml, /task overdue|project past deadline/);
const { loadWorkspaceRows } = load(resolve(root, "lib/workspace-data.ts"));
const allRows = Array.from({length:1201}, (_,id) => ({id}));
const pageStarts = [];
const loaded = await loadWorkspaceRows({ range(from,to) { pageStarts.push(from); return Promise.resolve({data:allRows.slice(from,Math.min(to+1,from+200)),error:null,count:allRows.length}); } });
assert.equal(loaded.data.length, 1201);
assert.deepEqual(pageStarts, [0,200,400,600,800,1000,1200]);
const failedLoad = await loadWorkspaceRows({range() {return Promise.resolve({data:null,error:{message:"Failed query"}});}});
assert.equal(failedLoad.data, null);
assert.match(failedLoad.error.message, /Failed query/);
console.log("Accuracy and access checks passed: ID-only tasks, task-linked projects, private department scope, calendar-day project deadlines, complete pagination, and load errors.");

{
 const sharedLead = departmentRows.map(d=>({...d,leader_id:"ops"}));
 const project = {id:"new",leader_id:"ops",project_members:[{user_id:"member"}]};
 const { department, performance: stats }=load(resolve(root,"lib/quality.ts"));
 assert.equal(department(project,"ops",sharedLead,membershipRows),"own");
 assert.equal(department({...project,project_members:[]},"ops",sharedLead,membershipRows),"other");
 assert.equal(scopeWorkspaceToTeam(sharedLead[2],membershipRows,[],[project],[],sharedLead).projects.length,0);
 const sample={role:"Operations Lead",me:"ops",people:[{id:"ops",active:true}],pastStaff:[{id:"past",active:false}],teams:sharedLead,members:membershipRows,projects:[project],tasks:[{project_id:"new",assignee_id:"past",status:"completed"}]};
 assert.equal(stats(sample,[],0,"own").find(r=>r.user.id==="past").finished.length,1);
 assert.equal(stats({...sample,role:"Team Member"},[],0,"all").length,1);
}
const crossTeamProject = {id:"cross-team",team_id:"own",leader_id:"outsider",project_members:[{user_id:"member"}]};
const crossTeamScope = scopeWorkspaceToTeam({id:"own",leader_id:"leader"}, membershipRows, [], [crossTeamProject], [{id:"member"},{id:"leader"},{id:"outsider"}]);
assert.ok(crossTeamScope.people.some(person => person.id === "outsider"));
assert.ok(!crossTeamScope.teamPeople.some(person => person.id === "outsider"));
assert.match(html, /My Projects/);
{
 const assigned = {id:"project",team_id:"other",project_members:[{user_id:"member"}]};
 assert.equal(scopeWorkspaceToTeam(departmentRows[0],membershipRows,[],[assigned],[]).projects.length,0);
 const { department } = load(resolve(root,"lib/quality.ts"));
 assert.equal(department(assigned,"member",departmentRows,membershipRows),"other");
 assert.equal(department({...assigned,team_id:null},"outsider",departmentRows,membershipRows),"own");
 assert.equal(department({...assigned,team_id:null,project_members:[{user_id:"member"},{user_id:"other"}]},"outsider",departmentRows,membershipRows),"other");
 assert.equal(department({...assigned,team_id:null},"outsider",departmentRows.slice(0,1),membershipRows),"own");
}

{
  const {dedupeNotifications} = load(resolve(root, "hooks/use-workspace.ts"));
  const generic = {id:"1",user_id:"u",entity_type:"task",entity_id:"t",created_at:"2026-12-21T10:00:00Z",type:"task_status_changed"};
  const specific = {...generic,id:"2",type:"task_review",read_at:generic.created_at};
  for (const rows of [[generic,specific],[specific,generic]]) {
    const [n] = dedupeNotifications(rows);
    assert.equal(n.type,"task_review");
    assert.deepEqual(n.groupIds.sort(),["1","2"]);
    assert.equal(n.read_at,null);
  }
  assert.equal(dedupeNotifications([generic,specific,{...generic,id:"3",user_id:"v"},{...generic,id:"4",created_at:"later"}]).length,3);
  const assignment={...generic,type:"task_assigned"};
  assert.equal(dedupeNotifications([assignment,{...assignment,id:"5"}]).length,1);
  console.log("Task notification grouping passed");
}
