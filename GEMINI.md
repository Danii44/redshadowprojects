# Project Instructions & Codebase Memory

Refer to [AGENTS.md](./AGENTS.md) for the complete architecture map, file responsibilities, and core business rules for this workspace.

### Key Rules:
1. Always run `node scripts/dashboard-data.test.mjs; node scripts/theme.test.mjs` to verify changes.
2. In the "Priority" tab/filter, never show projects/orders that are in revisions (`isProjectInRevision(p)`).
3. Revisions page uses strictly List View.
4. Team Members work from "My Work" (`personal-tasks-view.tsx`) and TaskMaster Hub (`team-member-dashboard.tsx`).

