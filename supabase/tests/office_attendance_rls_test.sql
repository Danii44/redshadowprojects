-- OFFICE ATTENDANCE – ACCESS TEST. Saves NOTHING.
-- Run in Supabase → SQL Editor AFTER the migration 20261231_office_attendance.sql (paste all, click Run).
-- At the end it shows "ERROR: OFFICE ATTENDANCE TEST RESULTS ..." ON PURPOSE: the error undoes every change
-- (the 4 temporary test rows and the temporary operations-lead entry, if one was needed).
-- Copy that whole message back to Claude.
--
-- Acts as: admin (Danish Ahmad), project leader (Ahmad Shujaat), team member (Nouman),
-- operations lead (an existing one, or Ahmad Shujaat temporarily for this test only), and a signed-out visitor (anon).
-- If Ahmad is already an operations lead, he is removed from operations_leads only for check 2 and put back before check 4.
-- The temporary rows use the far-future date 2099-01-15 so they can never mix with real days.

do $$
declare
  adm public.users%rowtype; lead public.users%rowtype; mem public.users%rowtype; tm public.users%rowtype;
  ops public.users%rowtype; ops_temp boolean := false; lead_was_ops boolean := false;
  d date := date '2099-01-15';
  n int; res text := '';
  ok text := 'OK    '; bad text := 'FAILED';
begin
  select * into adm  from public.users where role = 'admin' and active and auth_user_id is not null and name = 'Danish Ahmad' limit 1;
  select * into lead from public.users where role = 'project_leader' and active and auth_user_id is not null and name = 'Ahmad Shujaat' limit 1;
  select * into mem  from public.users where role = 'team_member' and active and auth_user_id is not null and name = 'Nouman' limit 1;
  select * into tm   from public.users where email = 'test.member@redshadowdesigns.com' limit 1;
  if adm.id is null or lead.id is null or mem.id is null then raise exception 'Test users not found (Danish Ahmad / Ahmad Shujaat / Nouman)'; end if;

  -- 0. Table setup checks (as postgres)
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relname = 'office_attendance' and c.relrowsecurity;
  res := res || E'\n' || case when n = 1 then ok else bad end || '  0a Row Level Security is ON';
  res := res || E'\n' || case when not has_table_privilege('anon','public.office_attendance','SELECT')
                              and not has_table_privilege('anon','public.office_attendance','INSERT')
                              and not has_table_privilege('anon','public.office_attendance','UPDATE')
                              and not has_table_privilege('anon','public.office_attendance','DELETE')
                         then ok else bad end || '  0b anon has NO privileges (select/insert/update/delete)';
  res := res || E'\n' || case when has_table_privilege('authenticated','public.office_attendance','SELECT')
                              and not has_table_privilege('authenticated','public.office_attendance','INSERT')
                              and not has_table_privilege('authenticated','public.office_attendance','UPDATE')
                              and not has_table_privilege('authenticated','public.office_attendance','DELETE')
                         then ok else bad end || '  0c authenticated has SELECT only';
  res := res || E'\n' || case when has_table_privilege('service_role','public.office_attendance','SELECT')
                              and has_table_privilege('service_role','public.office_attendance','INSERT')
                              and has_table_privilege('service_role','public.office_attendance','UPDATE')
                              and has_table_privilege('service_role','public.office_attendance','DELETE')
                         then ok else bad end || '  0d service_role has select/insert/update/delete';

  -- Temporary rows (rolled back): admin, project leader, team member (+ TEST Member if the profile exists)
  insert into public.office_attendance(user_id, work_date, status, check_in_at, check_out_at, late_minutes, total_work_minutes)
  values (adm.id,  d, 'present', '2099-01-15 04:00+00', '2099-01-15 13:00+00', 0, 540),
         (lead.id, d, 'late',    '2099-01-15 04:30+00', null,                   30, null),
         (mem.id,  d, 'present', '2099-01-15 04:05+00', '2099-01-15 12:00+00', 0, 475);
  if tm.id is not null then
    insert into public.office_attendance(user_id, work_date, status) values (tm.id, d, 'absent');
  end if;

  -- Operations lead: use an existing one (may be Ahmad Shujaat himself); otherwise make Ahmad one for this test only.
  select u.* into ops from public.operations_leads o join public.users u on u.id = o.user_id
   where u.active and u.role = 'project_leader' and u.auth_user_id is not null limit 1;
  -- For the plain project-leader check (2), Ahmad must not be an operations lead: remove him for the test only.
  lead_was_ops := exists(select from public.operations_leads where user_id = lead.id);
  if lead_was_ops then delete from public.operations_leads where user_id = lead.id; end if;

  -- 1. ADMIN sees everyone
  perform set_config('request.jwt.claims', json_build_object('sub', adm.auth_user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', adm.auth_user_id::text, true);
  set local role authenticated;
  select count(*) into n from public.office_attendance where work_date = d;
  res := res || E'\n' || case when n = 3 + (tm.id is not null)::int then ok else bad end || '  1  Admin sees all temporary rows (' || n || ')';
  reset role;

  -- 2. PROJECT LEADER sees only own row
  perform set_config('request.jwt.claims', json_build_object('sub', lead.auth_user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', lead.auth_user_id::text, true);
  set local role authenticated;
  select count(*) into n from public.office_attendance where work_date = d;
  res := res || E'\n' || case when n = 1 and not exists(select from public.office_attendance where work_date = d and user_id <> lead.id)
                         then ok else bad end || '  2  Project leader sees only own row (' || n || ')' || case when lead_was_ops then ' – tested as plain project leader' else '' end;
  reset role;

  -- 3. TEAM MEMBER sees only own row and cannot write
  perform set_config('request.jwt.claims', json_build_object('sub', mem.auth_user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem.auth_user_id::text, true);
  set local role authenticated;
  select count(*) into n from public.office_attendance where work_date = d;
  res := res || E'\n' || case when n = 1 and not exists(select from public.office_attendance where work_date = d and user_id <> mem.id)
                         then ok else bad end || '  3  Team member sees only own row (' || n || ')';
  begin
    insert into public.office_attendance(user_id, work_date, status) values (mem.id, d + 1, 'present');
    res := res || E'\n' || bad || '  3b Team member could INSERT (should be blocked)';
  exception when others then res := res || E'\n' || ok || '  3b Team member INSERT blocked (' || sqlerrm || ')'; end;
  begin
    update public.office_attendance set status = 'absent' where user_id = mem.id and work_date = d;
    res := res || E'\n' || bad || '  3c Team member could UPDATE (should be blocked)';
  exception when others then res := res || E'\n' || ok || '  3c Team member UPDATE blocked (' || sqlerrm || ')'; end;
  begin
    delete from public.office_attendance where user_id = mem.id and work_date = d;
    res := res || E'\n' || bad || '  3d Team member could DELETE (should be blocked)';
  exception when others then res := res || E'\n' || ok || '  3d Team member DELETE blocked (' || sqlerrm || ')'; end;
  reset role;
  select count(*) into n from public.office_attendance where user_id = mem.id and work_date = d and status = 'present';
  res := res || E'\n' || case when n = 1 then ok else bad end || '  3e Team member row unchanged after the write attempts';

  -- 4. OPERATIONS LEAD sees only own row
  if lead_was_ops then
    insert into public.operations_leads(user_id) values (lead.id);   -- back to how it really is
  end if;
  if ops.id is null then
    insert into public.operations_leads(user_id) values (lead.id);
    ops := lead; ops_temp := true;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ops.auth_user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', ops.auth_user_id::text, true);
  set local role authenticated;
  select count(*) into n from public.office_attendance where work_date = d;
  res := res || E'\n' || case when public.is_operations_lead()
                                and n = (select count(*) from public.office_attendance where work_date = d and user_id = ops.id)
                                and not exists(select from public.office_attendance where work_date = d and user_id <> ops.id)
                         then ok else bad end
             || '  4  Operations lead (' || ops.name || case when ops_temp then ', temporary for this test' else '' end
             || ') sees only own row (' || n || ')';
  reset role;

  -- 5. SIGNED-OUT VISITOR (anon) sees nothing
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    select count(*) into n from public.office_attendance;
    res := res || E'\n' || case when n = 0 then ok else bad end || '  5  Signed-out visitor sees ' || n || ' rows';
  exception when others then res := res || E'\n' || ok || '  5  Signed-out visitor blocked (' || sqlerrm || ')'; end;
  begin
    insert into public.office_attendance(user_id, work_date, status) values (mem.id, d + 2, 'present');
    res := res || E'\n' || bad || '  5b Signed-out visitor could INSERT';
  exception when others then res := res || E'\n' || ok || '  5b Signed-out visitor INSERT blocked'; end;
  reset role;

  raise exception E'OFFICE ATTENDANCE TEST RESULTS (this error is on purpose – nothing was saved):%', res;
end $$;
