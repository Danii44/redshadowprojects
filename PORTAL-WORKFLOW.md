# Portal workflow review

The [interactive sample](/preview/workflow) uses fictional data in one browser tab. Start as Sara, request a change on the grille drawing, switch to Zain and resubmit, then return to Sara to approve. Switch to Noor to see the admin queue. Reload resets the sample. No live messages or orders are sent.

## Role boundaries

| Work | Team member | Project leader | Admin |
| --- | --- | --- | --- |
| Personal tasks | Own | Own | Workspace oversight |
| Project tasks | Log work and submit own assignments | Review others on projects led, submit own tasks | Review across projects |
| Full project revisions | Read linked work, contact lead | Request, resubmit or approve on projects led | All projects |
| Directory | Active colleagues in chat | Related staff in Team | Account and department administration |
| Messages | Participants only | Participants only | Participants only |

A department filter helps a reviewer focus. Membership alone never grants approval. An admin reviews a lead’s own project tasks and full project resubmissions. A full project revision returns to active work after approval. Delivery stays a separate project decision. A personal task can be completed without a review.

Project details link to separate lists of task reviews and full project revisions for that project. Task details link back to the parent project. Reviewer feedback and resubmission notes appear separately.

## Findings and fixes

- app/page.tsx and components/views/daily-work-view.tsx previously returned tasks to Open. Revisions returned them to In Progress. Reviewers now request a written change. The task stays in revision until the assignee resubmits.
- components/views/personal-tasks-view.tsx and components/dashboard/team-member-dashboard.tsx let 100% bypass review. Assigned project tasks now go to review. Progress, history and daily updates share a transaction.
- components/views/revisions-view.tsx previously mixed task and full order queues, ignored failed project writes and reused revision number 1. Separate lists retain search and action filters. The database locks the project and checks its timestamp before writing.
- components/views/settings-view.tsx previously loaded the full directory for leaders. Department administration stays with admins. Work counts use profile IDs.
- hooks/use-workspace.ts previously truncated unread counts at 100 alerts. Recent history now includes older unread items. Notifications link to the appropriate task, project or conversation. Reading a notification alone never creates a message receipt.
- app/api/ai/execute-action/route.ts previously used an elevated client. Assistant reads and writes use the signed-in session and check the active profile. The assistant can draft an action but has no path to approve reviews, manage accounts, read messages or send them.
- lib/ai/studio-agent.ts previously chose the first active task and added seven days. Rescheduling requires one matching title and a date.

## Everyday use

Open the message bubble to search active coworkers. Minimize keeps the selected thread. Recent threads are ordered by their last message. Enter sends, Shift+Enter adds a line. Text only. Drafts stay in memory and sent messages live in Supabase. Desktop notifications depend on browser permission and an open session.

The built-in assistant recognizes limited English and Roman Urdu prompts such as “mere tasks”, “task banao check drawing kal”, “submit for review Check drawing” and “reschedule Check drawing to 2027-02-12”. It does not send chats to an external AI provider. The sample assistant supports listing and personal task creation only.

## Release checks

1. Review the migration against the actual database and back it up. Confirm that project ownership is correct and active profiles are linked to the right sign-ins. Run prior migrations first.
2. Apply supabase/migrations/20261218_messaging_reviews.sql once in staging before releasing the updated portal. The migration adds direct messages, participant policies, review checks, transactional progress, notifications and realtime publication entries.
3. Test two separate signed-in users and a third nonparticipant. Verify unread counts, read receipts, reconnect, mobile keyboard behavior, desktop alerts, inactive users and role changes. Verify that an old review cannot overwrite a newer one.
4. Repeat for one standalone task, a lead’s own task and an order with multiple open revisions. Check existing notification triggers for duplication and confirm team leads are actually assigned as project leaders.
5. Release the portal only after sign-off. If rollback is necessary, retain chat history and feedback. Do not drop the tables to roll back UI changes.

## Verification scope

Run `node scripts/portal-browser.test.cjs` with Chrome installed and @playwright/test 1.58.2 available via NODE_PATH. The default target is http://127.0.0.1:3188/preview/workflow. The test blocks external requests.

Headless Chrome passed at 320, 390, 768 and 1366 CSS pixels. The sample tests cover three roles, private conversations, unread counts, notification links, separate review queues, change requests, resubmissions, approvals, project history and confirmation of a personal task.

Local PostgreSQL tests use the repository schema and mock authentication. Component tests simulate role changes and interactions without browser rendering. The preview does not test real network delivery. Physical-device checks remain outstanding.

The standalone test scripts use jsdom 27 and @electric-sql/pglite 0.6.3 through NODE_PATH in a separate QA folder. They do not connect to Supabase.

## Connected database verification

The connected workspace already has both 20261218_messaging_reviews.sql and 20261221_task_workflow.sql. Do not rerun the one-time SQL Editor bundle. The portal frontend was built locally. Deployment remains separate.

- Three temporary Supabase Auth users signed in to the local portal in isolated Chrome sessions. Direct delivery, unread and Seen passed. The nonparticipant admin could not read the private message in the authenticated API test.
- Authenticated clients tested task assignment, progress, feedback, resubmission and approval. Project changes, lead resubmission and admin approval preserved task completion and returned the project to active work. Realtime delivery was observed for both flows.
- An initial member submission error was reproduced locally under restrictive task permissions. The follow-up functions check the signed-in assignee or reviewer and expected row version. The live retest passed.
- Legacy and new triggers can emit multiple task alerts. The local UI groups matching task events per recipient, task and transaction time. Grouping was regression-tested locally after live cleanup.
- Test accounts, test records and the temporary QA notification filter were removed. All 15 backed-up public tables matched the original record values, ignoring newly added null columns. The original 12 Auth accounts remain. This comparison covers portal rows, not Supabase audit logs or schema changes.
