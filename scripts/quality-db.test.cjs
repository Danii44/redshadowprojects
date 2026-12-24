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
  const legacy = uid(77);
  await run(
    "insert into projects(id,code,name,leader_id,status) values('" +
      legacy +
      "','OLD','Existing project','" +
      uid(1) +
      "','revisions')",
  );
  for (const file of [
    "20261218_messaging_reviews",
    "20261221_task_workflow",
    "20261222_quality_operations",
    "20261224_qa_remove_studio_folder",
  ])
    await run(fs.readFileSync("supabase/migrations/" + file + ".sql", "utf8"));
  await run(
    "update users set role='admin', name='Ahmad Shujaat' where id='" +
      uid(2) +
      "'",
  );
  await run(
    fs.readFileSync("supabase/operations/assign-operations-lead.sql", "utf8"),
  );
  const pid = uid(8),
    tid = uid(9);
  await as(1);
  await run(
    "insert into projects(id,code,name,leader_id) values('" +
      pid +
      "','QA','Demo','" +
      uid(5) +
      "')",
  );
  await run("reset role");
  assert.equal(
    await scalar(
      "select count(*)::int as value from notifications where type='qa_opened'",
    ),
    2,
  );
  await as(2);
  await run("update projects set status='in_review' where id='" + pid + "'");
  await run("reset role");
  assert.equal(
    await scalar(
      "select count(*)::int as value from notifications where type='qa_due'",
    ),
    3,
  );
  await as(1);
  const action = (a, d = {}, v = "version") =>
    "select record_project_quality('" +
    pid +
    "'," +
    v +
    ",'" +
    a +
    "','" +
    JSON.stringify(d) +
    "'::jsonb) from project_quality where project_id='" +
    pid +
    "'";
  const doQA = (...args) => run(action(...args));
  const deliver = () =>
    run("update projects set status='delivered' where id='" + pid + "'");
  await assert.rejects(deliver(), /QA sheet/);
  await as(2);
  assert.equal(await scalar("select is_admin() as value"), false);
  assert.equal(await scalar("select is_operations_lead() as value"), true);
  assert.equal(await scalar("select count(*)::int as value from projects"), 2);
  await run("update users set role='admin' where id='" + uid(2) + "'");
  assert.equal(await scalar("select is_admin() as value"), false);
  await run(
    "insert into tasks(id,project_id,title,assignee_id,created_by) values('" +
      tid +
      "','" +
      pid +
      "','Check','" +
      uid(3) +
      "','" +
      uid(2) +
      "')",
  );
  await as(3);
  await run(
    "select log_task_progress(id,100,1,'Done','',true,updated_at) from tasks where id='" +
      tid +
      "'",
  );
  await assert.rejects(
    run("select record_project_quality('" + pid + "',1,'brief','{}')"),
    /team lead/,
  );
  await as(2);
  await run(
    "select review_task(id,updated_at,'approved','') from tasks where id='" +
      tid +
      "'",
  );
  await assert.rejects(
    doQA("brief", { designer: uid(2), brief: "   " }),
    /Brief required/,
  );
  await doQA("brief", {
    designer: uid(2),
    brief: "Build a bracket",
  });
  await assert.rejects(doQA("log", { note: "Resize" }, 1), /sheet changed/);
  await doQA("log", { note: "Resize" });
  const checks = Array.from({ length: 6 }, () => ({ answer: "Yes", note: "" }));
  await assert.rejects(doQA("design", { checks }), /pass/);
  await doQA("check", { entry: 3, pass: true });
  await assert.rejects(
    doQA("design", {
      checks: [...checks.slice(1), { answer: "N/A", note: "" }],
    }),
    /explain/,
  );
  await doQA("design", { checks });
  await assert.rejects(doQA("release"), /transition/);
  await doQA("verify");
  await doQA("release");
  await as(1);
  assert.equal(
    await scalar(
      "select count(*)::int as value from notifications where type in ('qa_brief','qa_release')",
    ),
    2,
  );
  await run("update tasks set title='Recheck' where id='" + tid + "'");
  await assert.rejects(deliver(), /QA sheet/);
  await as(2);
  await assert.rejects(doQA("design", { checks }), /pass/);
  await doQA("log", { note: "Checked again" });
  await doQA("check", { entry: 9, pass: true });
  await doQA("design", { checks });
  await doQA("verify");
  await doQA("release");
  await deliver();
  assert.equal(
    await scalar("select status as value from projects where code='QA'"),
    "delivered",
  );
  await run("update projects set status='open' where id='" + pid + "'");
  assert.equal(
    await scalar("select stage as value from project_quality"),
    "brief",
  );
  await assert.rejects(deliver(), /QA sheet/);
  assert.equal(
    await scalar(
      "select count(*)::int as value from project_quality where project_id='" +
        legacy +
        "'",
    ),
    0,
  );
  const brief = JSON.stringify({
    designer: uid(2),
    brief: "Legacy project",
  });
  await run(
    "select record_project_quality('" + legacy + "',0,'brief','" + brief + "')",
  );
  assert.equal(
    await scalar(
      "select stage as value from project_quality where project_id='" +
        legacy +
        "'",
    ),
    "work",
  );
  const legacyDecision = (decision) =>
    run(
      "select review_project(id,updated_at,'" +
        decision +
        "','Work done') from projects where id='" +
        legacy +
        "'",
    );
  await legacyDecision("submitted");
  await assert.rejects(legacyDecision("approved"), /admin must review/);
  await as(1);
  await legacyDecision("approved");
  assert.equal(
    await scalar(
      "select status as value from projects where id='" + legacy + "'",
    ),
    "in_progress",
  );
  await as(4);
  assert.equal(
    await scalar("select count(*)::int as value from project_quality"),
    0,
  );
  await db.close();
  console.log(
    "PASS non-admin operations, cross-department review, QA forms, reports, invalidation, release and reopening",
  );
})().catch((e) => {
  console.error(
    e.message,
    e.where,
    e.position,
    e.stack?.split("\n").slice(0, 5),
  );
  process.exitCode = 1;
});
