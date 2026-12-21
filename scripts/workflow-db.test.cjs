// Run with @electric-sql/pglite available via NODE_PATH. No network or real credentials.
/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS test with a temporary NODE_PATH */
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const assert = require("node:assert/strict");
(async () => {
  const db = new PGlite();
  const run = (q) => db.exec(q);
  const scalar = async (q) => (await db.query(q)).rows[0].value;
  const uid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const as = (n) => run("set role authenticated; set app.uid='" + uid(n) + "'");
  await run(
    "create role authenticated; create role anon; create schema auth; create table auth.users(id uuid primary key,email text, raw_user_meta_data jsonb); create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.uid',true),'')::uuid $$; grant usage on schema auth to authenticated; create publication supabase_realtime;",
  );
  await run(
    fs
      .readFileSync("supabase/schema.sql", "utf8")
      .replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", ""),
  );
  await run(
    "grant all on all tables in schema public to authenticated; alter table auth.users disable trigger user;",
  );
  for (const [index, role] of [
    "admin",
    "project_leader",
    "team_member",
    "team_member",
    "project_leader",
  ].entries()) {
    const id = uid(index + 1);
    await run(
      "insert into auth.users(id) values('" +
        id +
        "'); insert into users(id,auth_user_id,name,role) values('" +
        id +
        "','" +
        id +
        "','User " +
        index +
        "','" +
        role +
        "');",
    );
  }
  // The connected legacy schema requires a phase and has no default alert severity.
  await run(
    "alter table revisions alter column phase_id set not null; alter table notifications alter column severity drop default;",
  );
  await run(
    fs.readFileSync(
      "supabase/migrations/20261218_messaging_reviews.sql",
      "utf8",
    ),
  );
  const pid = uid(7),
    tid = uid(8);
  await run(
    "insert into projects(id,code,name,leader_id,status) values('" +
      pid +
      "','TEST','Test project','" +
      uid(2) +
      "','in_review');insert into tasks(id,project_id,title,assignee_id) values('" +
      tid +
      "','" +
      pid +
      "','Task','" +
      uid(3) +
      "')",
  );
  await as(3);
  await run(
    "insert into direct_messages(recipient_id,body) values('" +
      uid(4) +
      "','Test message')",
  );
  await assert.rejects(
    run(
      "insert into direct_messages(sender_id,recipient_id,body) values('" +
        uid(2) +
        "','" +
        uid(4) +
        "','fake')",
    ),
  );
  await assert.rejects(run("update tasks set status='completed'"));
  // Reproduce the legacy read-only task policy without granting broader table writes.
  await run("reset role; drop policy tasks_assignee_update on tasks; drop policy tasks_leader_manage on tasks");
  await as(3);
  await assert.rejects(run("select log_task_progress(id,100,2,'ready','',true,updated_at) from tasks"), /Task changed/);
  await run("reset role");
  await run(fs.readFileSync("supabase/migrations/20261221_task_workflow.sql","utf8"));
  await as(2);
  await assert.rejects(run("select log_task_progress(id,100,2,'ready','',true,updated_at) from tasks"), /Task changed/);
  await as(3);
  await assert.rejects(run("select log_task_progress(id,100,2,'ready','',true,updated_at - interval '1 second') from tasks"), /Task changed/);
  const decide = (d) => "select review_task(id,updated_at,'"+d+"','Fix size') from tasks";
  await run(
    "select log_task_progress(id,100,2,'ready','',true,updated_at) from tasks",
  );
  assert.equal(await scalar("select status as value from tasks"), "in_review");
  await as(1);
  assert.equal(
    await scalar("select count(*)::int as value from direct_messages"),
    0,
  );
  await as(4);
  assert.equal(
    await scalar(
      "select unread::int as value from message_inbox() where peer='" +
        uid(3) +
        "'",
    ),
    1,
  );
  await run("select read_conversation('" + uid(3) + "',now())");
  assert.equal(
    await scalar(
      "select unread::int as value from message_inbox() where peer='" +
        uid(3) +
        "'",
    ),
    0,
  );
  await as(5);
  await assert.rejects(
    run("select review_project('" + pid + "',now(),'approved','')"),
  );
  await as(2);
  assert.equal(
    await scalar(
      "select count(*)::int as value from notifications where type='task_review'",
    ),
    1,
  );
  await run(decide("changes_requested"));
  await as(3);
  assert.equal(
    await scalar(
      "select count(*)::int as value from notifications where type='task_in_revision'",
    ),
    1,
  );
  await assert.rejects(run(decide("approved")), /access denied/);
  await run(decide("submitted"));
  await assert.rejects(run(decide("approved")), /access denied/);
  await as(2);
  await run(decide("approved"));
  assert.equal(
    await scalar("select completion_percentage as value from tasks"),
    100,
  );
  const review = (decision) =>
    "select review_project(id,updated_at,'" +
    decision +
    "','Check fit') from projects";
  await run(review("changes_requested"));
  await assert.rejects(run(review("approved")));
  await run(review("submitted"));
  await assert.rejects(run(review("approved")),/admin must review/);
  await as(1);
  await run(review("approved"));
  assert.equal(
    await scalar("select status as value from projects"),
    "in_progress",
  );
  assert.equal(await scalar("select count(*)::int as value from revisions"), 1);
  await db.close();
  console.log(
    "PASS private messaging, unread sync, progress, task and full project review permissions",
  );
})().catch((e) => {
  console.error(
    e.message,
    e.detail,
    e.where,
    e.position,
    e.query?.slice(
      Math.max(0, Number(e.position || 0) - 70),
      Number(e.position || 0) + 110,
    ),
  );
  process.exitCode = 1;
});
