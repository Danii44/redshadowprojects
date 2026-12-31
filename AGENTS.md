# Red Shadow Projects - Codebase Index & Architecture Memory

This document serves as an immediate, fast reference index for the codebase to eliminate deep file searches and speed up turn responses.

---

## 1. Project Tech Stack
- **Framework**: Next.js 16 (App Router with Turbopack) + React 19
- **Backend / Database**: Supabase (`@supabase/supabase-js`)
- **Styling**: Tailwind CSS with custom design tokens (`components.json`)
- **Icons**: Lucide React

---

## 2. Key File Map & Responsibilities

### Views (`components/views/`)
- `dashboard.tsx`: Main dashboard router. Renders `TeamMemberDashboard` for Team Members (or TaskMaster Hub toggle), and `ProjectTable` + companion panels for Admins/Managers.
- `personal-tasks-view.tsx` (**"My Work"**): Single hub for Team Members merging My Tasks + Daily Work + Work History. Contains tabs:
  - *Today & Daily Log*: Tasks due today + "Log Daily Progress" button with progress modal.
  - *All Assigned Tasks*: Full personal task list.
  - *Team Tasks*: Department/project tasks overview.
  - *Work History*: Timesheet and daily updates log history.
- `projects-view.tsx`: Project portfolio grid/table, status filters (`Priority`, `Active`, `Open`, `In Progress`, `Revisions`, etc.), and `ProjectDetailDrawer`.
- `tasks-view.tsx`: Management task board & list view with status grouping (`Open`, `In Progress`, `Review / Revision`, `Finished`).
- `revisions-view.tsx`: Single **List View** for both Project Revisions and Task Reviews with approve/request-work actions.
- `notifications-view.tsx`: Notification list with read/unread, sound toggle, and action shortcuts.
- `calendar-view.tsx`: Monthly/weekly calendar for deadlines and task deliverables.

### Dashboard Components (`components/dashboard/`)
- `team-member-dashboard.tsx`: Dedicated dashboard for Team Members with calendar day grid, quick task adder, personal task list, and assigned projects.
- `project-table.tsx`: Main table showing projects, track selector (fixed/hourly), search, and status filters (`Priority`, `Active`, etc.).
- `data.ts`: Data transform helpers (`filterProjects`, `projectCounts`, `isActiveProject`, `daysLeft`, `attentionProjects`).

### Navigation & Layout
- `components/sidebar.tsx`: Collapsible navigation sidebar. Role-tailored: Team Member sees `["Dashboard", "My Work", "Projects", "Calendar", "Revisions"]`.
- `components/header.tsx`: Global search, department scope switcher, theme toggle, and notification bell.
- `app/page.tsx`: Root page routing views based on active sidebar item and user role.

### Utilities, Constants & Notifications (`lib/`)
- `lib/types.ts`: TypeScript contracts (`Project`, `Task`, `User`, `Revision`, `Role`, `View`).
- `lib/constants.ts`: Status lists (`PROJECT_STATUSES`, `TASK_STATES`, `NAV_ITEMS`, `VISIBLE_VIEWS_BY_ROLE`).
- `lib/utils.ts`:
  - `normalizeProjectStatus(status)`: Maps legacy/raw statuses to standard `ProjectStatus`.
  - `isProjectInRevision(project)`: Checks if a project is in revisions or review (status `revisions`/`in_review` or active child revisions).
- `lib/task-message-parser.ts`: Natural language message-to-task parser extracting assignee, project, deliverable title, due date, and priority.
- `components/tasks/prompt-to-task-bar.tsx`: Quick prompt input bar with live detection badges for 1-click message-to-task creation.
- `lib/notifications.ts`: Notification dispatching, deduplication, and sound triggers.

---

## 3. Core Business Rules

1. **Priority Queue**:
   - The `Priority` filter (in `ProjectTable` and `ProjectsView`) strictly **excludes** orders/projects that are in revisions (`isProjectInRevision(p) === true`).
   - Sorted by deadline (soonest first).
2. **Revisions**:
   - Revisions page uses only **List View** (Table and Grid options removed).
   - Shows active project revisions and tasks submitted for review.
3. **Role Scoping**:
   - Team Members only see their own assigned tasks, personal projects, and department activities.
   - Admins/Managers have full portfolio visibility and approval controls.

---

## 4. Verification Commands
- **Unit / Regression Tests**: `node scripts/dashboard-data.test.mjs; node scripts/theme.test.mjs`
- **TypeScript Check**: `npx tsc --noEmit`
- **ESLint**: `npm run lint`
- **Build**: `npm run build`

<!-- BEGIN:efficient-project-workflow -->
## Efficient AI workflow (Codex and Claude)
- Start by reading PROJECT_STATUS.md and TASKS.md. Work on one explicitly selected bounded task; do not repeat completed audits or start background work just because a task is listed.
- Search narrowly; avoid dependencies, caches, generated builds/renders, archives, large logs and unrelated project folders unless directly needed. Use the relevant installed skill only.
- Respect current branch and other agents' edits. If concurrent edits overlap, stop and coordinate. Preserve originals, existing project-specific rules and credentials; never print secrets.
- Prefer targeted tests and concise evidence. Use small batches; do not rerun broad tests after every minor edit. Do not claim verification without actual evidence.
- Update PROJECT_STATUS.md and TASKS.md briefly after material work. Keep decisions, changed files, verified result, blocker and next action. Start a fresh named chat for a different task instead of growing one endlessly.
- No external message, publication, deployment, production changes, purchases, destructive operation or permission expansion without applicable authorization. Stop when acceptance criteria are met.

## Project-specific scope
- Preserve existing AGENTS architecture and role scoping, database/RLS rules, QA and milestone flow. Inspect exact code and schema; use targeted tests. Never alter production Supabase records, schema, deploy or expose employee/client data without specific scope; test with safe fixtures.
- Recommended model: Sonnet medium / Sol medium; Opus/Astra only for complex architecture.
<!-- END:efficient-project-workflow -->

<!-- BEGIN:workspace-routing -->
## Working directory (REDSHADOW-10)
Canonical path: C:\Users\RedShadow-10\Desktop\redshadowprojects-main
Scope: Portal code, Supabase schema, attendance and QA. Work from this actual folder, not a shortcut or unrelated chat. Project directory index: D:\Projects\_AI Project Hub\PROJECT-DIRECTORY-MAP.csv (read only when routing a task).
<!-- END:workspace-routing -->
