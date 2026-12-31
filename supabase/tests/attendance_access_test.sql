-- PORTAL ATTENDANCE – ACCESS TEST. Saves NOTHING.
-- Run in Supabase → SQL Editor AFTER 20261231b_attendance_admin_only.sql (paste all, click Run).
-- It ends with "ERROR: ATTENDANCE ACCESS TEST RESULTS ..." ON PURPOSE: the error undoes every change
-- (temporary rows dated 2099-01-15 and the temporary operations-lead entry).
-- Accounts are picked by role, not by name. office_attendance has its own test (office_attendance_rls_test.sql).
do $$
declare
  adm public.users%rowtype; lead public.users%rowtype; mem public.users%rowtype; p public.users%rowtype;
  d date := date '2099-01-15'; t timestamptz := '2099-01-15 04:00+00';
  n int; m int; res text := ''; label text; step int;
begin
  select * into adm  from public.users where role='admin' and active and auth_user_id is not null order by created_at limit 1;
  select * into lead from public.users where role='project_leader' and active and auth_user_id is not null order by created_at limit 1;
  select * into mem  from public.users where role='team_member' and active and auth_user_id is not null order by created_at limit 1;
  if adm.id is null or lead.id is null or mem.id is null then raise exception 'Need an active admin, project leader and team member with logins'; end if;

  insert into public.attendance(user_id,work_date,check_in_at) values (adm.id,d,t),(lead.id,d,t),(mem.id,d,t);
  insert into public.login_events(user_id,at) values (adm.id,t),(lead.id,t),(mem.id,t);

  select count(*) into n from pg_policies where schemaname='public' and tablename in ('attendance','login_events');
  res := res || E'\n' || case when n=2 then 'OK    ' else 'FAILED' end || '  0  Exactly one policy on each table (' || n || ' in total)';

  for step in 1..4 loop
    delete from public.operations_leads where user_id=lead.id;
    if step=1 then p := adm; label := 'Admin sees all 3';
    elsif step=2 then p := lead; label := 'Project leader sees own only';
    elsif step=3 then p := lead; label := 'Operations lead sees own only';
      insert into public.operations_leads(user_id) values (lead.id);
    else p := mem; label := 'Team member sees own only';
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub',p.auth_user_id::text,'role','authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', p.auth_user_id::text, true);
    set local role authenticated;
    select count(*) into n from public.attendance where work_date=d;
    select count(*) into m from public.login_events where at=t;
    res := res || E'\n' || case
      when step=1 and n=3 and m=3 then 'OK    '
      when step>1 and n=1 and m=1
        and not exists(select from public.attendance where user_id<>p.id)
        and not exists(select from public.login_events where user_id<>p.id) then 'OK    '
      else 'FAILED' end || '  ' || step || '  ' || label || ' (attendance ' || n || ', logins ' || m || ')';
    reset role;
  end loop;

  perform set_config('request.jwt.claims', json_build_object('role','anon')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    select count(*) into n from public.attendance;
    res := res || E'\n' || case when n=0 then 'OK    ' else 'FAILED' end || '  5  Signed-out visitor attendance rows: ' || n;
  exception when insufficient_privilege then res := res || E'\nOK      5  Signed-out visitor blocked from attendance'; end;
  begin
    select count(*) into n from public.login_events;
    res := res || E'\n' || case when n=0 then 'OK    ' else 'FAILED' end || '  6  Signed-out visitor login rows: ' || n;
  exception when insufficient_privilege then res := res || E'\nOK      6  Signed-out visitor blocked from login log'; end;
  reset role;

  raise exception E'ATTENDANCE ACCESS TEST RESULTS (this error is on purpose – nothing was saved):%', res;
end $$;
