# Role and department review (1 Jan 2027)

Base: `0002ef1` (deployed). This file is the checkpoint; results are appended at the end.

## Inventory (from code and repo SQL; live database not queried)
- Stored roles: `admin`, `project_leader`, `team_member`. "Operations Lead" = project leader listed in `operations_leads`.
- Teams: Mechanical, PCB, Render and Animation, Marketing, House Keeping, HR.
- Nav: member = Dashboard, My Work, Projects, Calendar, Revisions, Quality, Attendance; others add Tasks, My Tasks, Team.
- Dashboard: non-members get "Management" (department cards, project metrics, project table, side panels); members get TeamMemberDashboard.

### Server rules that shape what a screen can honestly show
| Rule | Effect |
|---|---|
| `tasks_read`: admin, project access, or assignee | A task with no project is readable only by admins and its assignee |
| `ops_task_read` needs `project_id` | Operations lead cannot read other people's no-project tasks |
| `projects` insert: admin / operations lead | A plain project leader cannot create projects |
| `guard_task_review` | Project lead may approve every task in own project, **including own** (Danish, 25 Dec) |
| `guard_task_review` returns early when `project_id` is null | Assignee may complete or edit own no-project task |

## Problems found
1. Department cards only list teams with active **projects**, so Marketing, House Keeping and HR never appear.
2. Selecting a department without projects leaves a project dashboard with zeros and no task queue.
3. Members without any project still see project metrics and engineering navigation.
4. Plain project leaders are offered "New Project", which the database refuses.

## Decisions
- Department summaries come from configured team rows; no names are needed for a new department to work.
- A department with no active project shows its task queue in place of the project layout.
- Task-title suggestions are optional hints by department name, with a generic fallback.
- No SQL, role, permission or account change. UI filters are not treated as security.

## Implemented (approved for deploy after final tests; updated after the screenshot review)
| Role | Dashboard now |
|---|---|
| Admin, Operations lead | "All departments": one card per team. With a team picked: button switcher, that team's queue first, other cards folded under "All departments overview". |
| Project leader | Own next task, compact team card, team queue, led projects, approvals. No "New Project". |
| Member | One "My Work" header (Add task, Log progress; AI Insights only with project work). Next actionable task, then one checklist: Overdue, Due today, Changes requested, Blocked, Next up, Waiting for review. A row shows a percentage only when the stored value is above 0. |
| Member with projects | Also keeps progress chart, timeline, calendar, projects and kickoff card. Removed for members: second header, "Today Tasks", "My active tasks", quick-prompt bar, counter tiles. |

## Data rules
- Deadlines use Asia/Karachi. A date without a time (stored as midnight UTC) lasts the whole day; a timed deadline passes at its time. A task is overdue or due today, never both. Submitted (in review) work is neither.
- Used by the dashboard, My Work, Daily Work and task cards. Calendar and project deadlines were not changed.
- Progress is shown only when stored above 0, or 100 for finished work. The column is `NOT NULL DEFAULT 0`, so a logged 0% cannot be told apart from never logged; both show no percentage. The quick status buttons no longer write 50% or 85%.
- Dashboard date labels use a fixed locale and Karachi time.
- "Needs attention" lists projects due within 2 days plus tasks that are overdue, blocked or sent back.

Not changed: SQL, RLS, roles, permissions, attendance, accounts, Office Manager data.

## Files
- New: `lib/department-summary.ts`, `components/dashboard/department-work.tsx`, `scripts/department-access-db.test.cjs`
- Changed: `lib/task-focus.ts`, `app/page.tsx`, `app/styles/dashboard.css`, `components/sidebar.tsx`, `components/task-card.tsx`, `components/ui/modal.tsx`, `components/views/{dashboard,daily-work-view,personal-tasks-view}.tsx`, `components/dashboard/{department-cards,deadline-panels,project-table,quick-task-modal,team-member-dashboard}.tsx`, `scripts/dashboard-data.test.mjs`
- Old assertions changed on purpose: no member counter tiles; no "today" for an overdue task; no "New Project" for a plain leader.

## Verification
- Passed: six script tests, ESLint, `tsc`, `npm run build`.
- In-memory database, made-up users: admin assigns a task, assignee logs progress, submits, lead requests changes, assignee resubmits, lead approves; a task without a project completes at 100%; other departments cannot read it.
- Headless Chrome, fictional data, mocked backend: seven departments at 390, 768 and 1366 in dark and light; keyboard switcher and dialogs (title focused on open, focus returned on Escape); create-task and log-progress requests match what the database test uses. No console errors.
- Not covered: real staff logins, screen readers, approval buttons clicked in a browser (that code is unchanged; the database function is tested).

## Follow-ups (not changed; need Danish's decision)
- Who besides admins should see department tasks that have no project.
- Whether project-lead self-completion (approved 25 Dec) stays.
- Whether tasks without a project need a review step.
