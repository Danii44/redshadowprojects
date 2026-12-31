// Attendance access on an in-memory database with made-up users. No network or real credentials.
// Run with @electric-sql/pglite available via NODE_PATH.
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
  const [ADMIN, LEAD, OPS, MEMBER] = [1, 2, 3, 4];

  await run(
    "create role authenticated; create role anon; create role service_role; create schema auth; create table auth.users(id uuid primary key,email text, raw_user_meta_data jsonb); create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated, anon; create publication supabase_realtime;",
  );
  await run(read("schema.sql").replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", ""));
  await run("grant all on all tables in schema public to authenticated; alter table auth.users disable trigger user;");
  for (const [n, role] of [[ADMIN, "admin"], [LEAD, "project_leader"], [OPS, "project_leader"], [MEMBER, "team_member"]]) {
    await run(`insert into auth.users(id) values('${uid(n)}'); insert into users(id,auth_user_id,name,role) values('${uid(n)}','${uid(n)}','User ${n}','${role}')`);
  }
  for (const f of ["20261218_messaging_reviews", "20261221_task_workflow", "20261222_quality_operations", "20261228b_attendance", "20261231_office_attendance"]) {
    await run(read("migrations/" + f + ".sql"));
  }
  await run(`insert into operations_leads(user_id) values('${uid(OPS)}')`);

  // Everyone checks in and logs a portal login through the real functions.
  for (const n of [ADMIN, LEAD, OPS, MEMBER]) {
    await as(n);
    await run("select attendance_check_in(current_date,'office','','Asia/Karachi','test'); select log_portal_login('Asia/Karachi','test')");
  }

  // Before the patch: leads see everyone (this is what is being fixed).
  for (const n of [LEAD, OPS]) {
    await as(n);
    assert.equal(await count("attendance"), 4);
    assert.equal(await count("login_events"), 4);
  }

  await run("reset role");
  await run(read("migrations/20261231b_attendance_admin_only.sql"));

  await as(ADMIN);
  assert.equal(await count("attendance"), 4);
  assert.equal(await count("login_events"), 4);
  await assert.rejects(run("update attendance set mode='home'"), /permission denied/);

  for (const n of [LEAD, OPS, MEMBER]) {
    await as(n);
    assert.equal(await count("attendance"), 1);
    assert.equal(await count(`attendance where user_id<>'${uid(n)}'`), 0);
    assert.equal(await count("login_events"), 1);
    assert.equal(await count(`login_events where user_id<>'${uid(n)}'`), 0);
    await run("select attendance_check_out(current_date,'done','blocked on something','')");
    assert.equal(await count("attendance where check_out_at is not null"), 1);
    await assert.rejects(run("update attendance set mode='home'"), /permission denied/);
    await assert.rejects(run("delete from login_events"), /permission denied/);
  }

  await run("reset role");
  assert.equal(await count(`notifications where type='attendance_blocker' and user_id='${uid(ADMIN)}'`), 3);
  assert.equal(await count(`notifications where type='attendance_blocker' and user_id<>'${uid(ADMIN)}'`), 0);

  await run("set request.jwt.claim.sub=''; set role anon");
  await assert.rejects(run("select * from attendance"), /permission denied/);
  await assert.rejects(run("select * from login_events"), /permission denied/);
  await assert.rejects(run("select attendance_check_out(current_date,'x','','')"), /permission denied/);
  await run("reset role");

  // The SQL Editor script for later must report only OK and leave nothing behind.
  const before = await count("attendance");
  await assert.rejects(run(read("tests/attendance_access_test.sql")), (e) => {
    assert.match(e.message, /ATTENDANCE ACCESS TEST RESULTS/);
    assert.doesNotMatch(e.message, /FAILED/);
    console.log(e.message);
    return true;
  });
  await run("rollback").catch(() => {});
  assert.equal(await count("attendance"), before);

  console.log("PASS attendance access: admin all; lead, ops lead, member own only; anon nothing");
  await db.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
