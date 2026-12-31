// What each role can really read and write (repo SQL, in-memory database, made-up users). This records
// current behaviour, including gaps the screens cannot close. Run with @electric-sql/pglite on NODE_PATH.
/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS test with a temporary NODE_PATH */
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const assert = require("node:assert/strict");

(async () => {
  const db = new PGlite();
  const run = (q) => db.exec(q);
  const read = (f) => fs.readFileSync("supabase/" + f, "utf8");
  const count = async (q) => (await db.query("select count(*)::int as n from " + q)).rows[0].n;
  const uid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const as = (n) => run("reset role; set request.jwt.claim.sub='" + uid(n) + "'; set role authenticated");
  const [ADMIN, LEADER, OPS, MARKETER, ENGINEER] = [1, 2, 3, 4, 5];
  const [LED, OTHER] = [uid(20), uid(21)];

  await run(
    "create role authenticated; create role anon; create role service_role; create schema auth; create table auth.users(id uuid primary key,email text, raw_user_meta_data jsonb); create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated, anon; create publication supabase_realtime;",
  );
  await run(read("schema.sql").replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", ""));
  await run("grant all on all tables in schema public to authenticated; alter table auth.users disable trigger user;");
  for (const [n, role] of [[ADMIN, "admin"], [LEADER, "project_leader"], [OPS, "project_leader"], [MARKETER, "team_member"], [ENGINEER, "team_member"]]) {
    await run(`insert into auth.users(id) values('${uid(n)}'); insert into users(id,auth_user_id,name,role) values('${uid(n)}','${uid(n)}','User ${n}','${role}')`);
  }
  for (const f of ["20260930_allow_standalone_tasks", "20261008_scope_team_visibility", "20261110_auto_progress_on_task_assignment", "20261218_messaging_reviews", "20261221_task_workflow", "20261222_quality_operations", "20261225_milestones_kickoff", "20261228_task_lead_complete"]) {
    await run(read("migrations/" + f + ".sql"));
  }
  await run(`insert into operations_leads(user_id) values('${uid(OPS)}')`);
  await run(`insert into teams(id,name,leader_id) values('${uid(30)}','Mechanical','${uid(LEADER)}'),('${uid(31)}','Marketing','${uid(ADMIN)}');
    insert into team_members(team_id,user_id) values('${uid(30)}','${uid(ENGINEER)}'),('${uid(31)}','${uid(MARKETER)}');
    insert into projects(id,code,name,leader_id) values('${LED}','A','Led project','${uid(LEADER)}'),('${OTHER}','B','Other project','${uid(ADMIN)}')`);
  await run(`insert into tasks(id,title,project_id,assignee_id,status) values('${uid(40)}','engineer standalone',null,'${uid(ENGINEER)}','open'),('${uid(41)}','marketing standalone',null,'${uid(MARKETER)}','open'),('${uid(42)}','led task','${LED}','${uid(LEADER)}','in_review')`);

  // Members: own work only, their own team only, no way into an unrelated project.
  await as(MARKETER);
  assert.equal(await count("tasks"), 1);
  assert.equal(await count("projects"), 0);
  assert.equal(await count("teams"), 1);
  await assert.rejects(run(`insert into tasks(title,project_id,assignee_id,created_by) values('sneak','${OTHER}','${uid(MARKETER)}','${uid(MARKETER)}')`), /Project access required/);
  await assert.rejects(run(`insert into tasks(title,assignee_id,created_by) values('for someone else','${uid(ENGINEER)}','${uid(MARKETER)}')`), /row-level security|Assignment required/);
  await run(`insert into tasks(title,assignee_id,created_by) values('my own follow-up','${uid(MARKETER)}','${uid(MARKETER)}')`);
  assert.equal(await count("tasks"), 2);
  await assert.rejects(run(`insert into projects(code,name) values('X','x')`), /row-level security/);

  // Plain project leader: led projects, but not the team's tasks that have no project (server gap).
  await as(LEADER);
  assert.equal(await count("projects"), 1);
  assert.equal(await count(`tasks where id='${uid(40)}'`), 0, "GAP: team lead cannot read a member's no-project task");
  await assert.rejects(run(`insert into projects(code,name) values('Y','y')`), /row-level security/);
  // Existing approved rule (25 Dec): a lead may complete own task in a led project.
  await run(`update tasks set status='completed' where id='${uid(42)}'`);
  assert.equal(await count(`tasks where id='${uid(42)}' and status='completed'`), 1);

  // Operations lead: every project, but not other people's no-project tasks.
  await as(OPS);
  assert.equal(await count("projects"), 2);
  assert.equal(await count("tasks where project_id is null"), 0);

  await as(ADMIN);
  assert.equal(await count("tasks"), 4);
  assert.equal(await count("teams"), 2);
  console.log("PASS department access: members own only; no-project tasks admin + assignee only (lead / ops cannot read them)");
  // ---- end-to-end workflow, using the same rows and RPC arguments the screens send ----
  const one = async (q) => (await db.query(q)).rows[0];
  const state = (id) => one(`select status::text as status, completion_percentage as pct, updated_at::text as at, review_note from tasks where id='${id}'`);
  const log = async (id, pct, submit = false) =>
    run(`select public.log_task_progress('${id}', ${pct}, 1, 'fixture work note', '', ${submit}, '${(await state(id)).at}')`);
  const review = async (id, decision, note = "") => run(`select public.review_task('${id}', '${(await state(id)).at}', '${decision}', '${note}')`);

  // 1. Admin creates assigned tasks: one for a department without projects, one inside a led project.
  await as(ADMIN);
  const [JOB, PART] = [uid(50), uid(51)];
  await run(`insert into tasks(id,title,project_id,assignee_id,created_by,due_at,priority,status) values
    ('${JOB}','Follow-up: fixture',null,'${uid(MARKETER)}','${uid(ADMIN)}','2027-01-05T00:00:00.000Z','normal','in_progress'),
    ('${PART}','Fixture part',  '${LED}','${uid(ENGINEER)}','${uid(ADMIN)}','2027-01-05T00:00:00.000Z','normal','in_progress')`);

  // 2. Assignee only: visibility and progress. A logged 0% is stored exactly like never logged.
  await as(ENGINEER);
  assert.equal(await count(`tasks where id='${JOB}'`), 0, "another department's task is invisible");
  await as(LEADER);
  assert.equal(await count(`tasks where id='${JOB}'`), 0, "lead still cannot read a no-project task");
  await as(MARKETER);
  assert.equal(await count(`tasks where id='${PART}'`), 0, "no access to unrelated project work");
  assert.equal((await state(JOB)).pct, 0);
  await log(JOB, 0);
  assert.equal((await state(JOB)).pct, 0);
  await log(JOB, 40);
  assert.equal((await state(JOB)).pct, 40);
  // 3. No-project task completes at 100% with no review, as the database allows today.
  await log(JOB, 100);
  assert.equal((await state(JOB)).status, "completed");

  // 4. Project task: progress, submit, changes requested, resubmit, approve.
  await as(ENGINEER);
  await log(PART, 60);
  assert.deepEqual([(await state(PART)).status, (await state(PART)).pct], ["in_progress", 60]);
  await log(PART, 90, true);
  assert.equal((await state(PART)).status, "in_review");
  await assert.rejects(review(PART, "approved"), /access denied/, "assignee cannot approve own submission");
  await assert.rejects(log(PART, 95), /Check task status/, "no edits while in review");
  await as(MARKETER);
  await assert.rejects(run(`select public.review_task('${PART}', now(), 'approved', '')`), /access denied/);
  await as(LEADER);
  await assert.rejects(review(PART, "changes_requested"), /Describe the changes/);
  await review(PART, "changes_requested", "Fix the fixture tolerance");
  assert.deepEqual([(await state(PART)).status, (await state(PART)).review_note], ["in_revision", "Fix the fixture tolerance"]);
  await as(ENGINEER);
  await log(PART, 95, true);
  assert.equal((await state(PART)).status, "in_review");
  await as(LEADER);
  await review(PART, "approved");
  assert.deepEqual([(await state(PART)).status, (await state(PART)).pct], ["completed", 100]);
  console.log("PASS workflow: assign, log, submit, request changes, resubmit, approve; no-project completion; isolation");
  await db.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
