-- ============================================================
-- DELETE TEST ACCOUNTS  (undo create_test_accounts.sql)
-- Run in Supabase → SQL Editor when testing is finished.
--
-- Removes ONLY:
--   • test.lead@redshadowdesigns.com and test.member@redshadowdesigns.com
--   • projects named 'ZZ TEST - ...' whose leader is TEST Lead
--     (and their tasks, milestones, checklists, QA, notes – via cascade)
--   • their attendance, login log and notifications
-- Real projects and real people are not touched.
-- If something still points to a test user, that user is deactivated
-- and blocked from logging in instead of deleted.
-- ============================================================

do $$
declare
  emails text[] := array['test.lead@redshadowdesigns.com', 'test.member@redshadowdesigns.com'];
  uids   uuid[];
  aids   uuid[];
  n      int;
  r      record;
begin
  select array_agg(id), array_agg(auth_user_id) into uids, aids
  from public.users where email = any(emails);

  select array_agg(id) || coalesce(aids, '{}') into aids
  from auth.users where email = any(emails);
  aids := array(select distinct x from unnest(aids) x where x is not null);

  if uids is null and cardinality(aids) = 0 then
    raise notice 'No test accounts found – nothing to do.';
    return;
  end if;

  -- 1. Test projects (only 'ZZ TEST - ...' led by a test user)
  delete from public.projects
  where name like 'ZZ TEST - %' and leader_id = any(uids);
  get diagnostics n = row_count;
  raise notice 'Deleted % test project(s)', n;

  -- 2. Personal rows of the test users (tables may not exist yet – skip if missing)
  for r in select unnest(array['attendance', 'login_events', 'notifications', 'project_kickoff']) as t loop
    if to_regclass('public.' || r.t) is not null then
      execute format('delete from public.%I where user_id = any($1)', r.t) using uids;
    end if;
  end loop;

  -- 3. Profiles (team links + project memberships cascade)
  begin
    delete from public.users where id = any(uids);
    raise notice 'Deleted test profiles';
  exception when foreign_key_violation then
    update public.users set active = false, updated_at = now() where id = any(uids);
    raise notice 'Profiles still referenced elsewhere – deactivated instead';
  end;

  -- 4. Logins
  begin
    delete from auth.users where id = any(aids);   -- identities/sessions cascade
    raise notice 'Deleted test logins';
  exception when others then
    update auth.users set banned_until = 'infinity' where id = any(aids);
    raise notice 'Logins could not be deleted – blocked instead (%).', sqlerrm;
  end;
end $$;

-- Check: both should return no rows (or active = false)
select email, active from public.users
where email in ('test.lead@redshadowdesigns.com', 'test.member@redshadowdesigns.com');
select email from auth.users
where email in ('test.lead@redshadowdesigns.com', 'test.member@redshadowdesigns.com');
