-- ============================================================
-- CREATE TEST ACCOUNTS  (TEST Lead + TEST Member + 1 test project)
-- Run once in Supabase → SQL Editor.
--
-- BEFORE RUNNING: replace the two passwords below with your own.
-- The script refuses to run while they still say CHANGE_ME.
-- Remove later with: supabase/tests/delete_test_accounts.sql
-- ============================================================

do $$
declare
  -- ▼▼▼ EDIT THESE TWO LINES ▼▼▼
  pw_lead   text := 'CHANGE_ME_LEAD';
  pw_member text := 'CHANGE_ME_MEMBER';
  -- ▲▲▲ ---------------------- ▲▲▲

  lead_email   text := 'test.lead@redshadowdesigns.com';
  member_email text := 'test.member@redshadowdesigns.com';
  mech_team    uuid := 'f65c11b2-dd48-4355-ab34-0fbcf35b976e';  -- Mechanical Design Team

  acc record;
  auth_id uuid;
  lead_uid uuid;
  member_uid uuid;
  pid uuid;
begin
  if pw_lead like 'CHANGE_ME%' or pw_member like 'CHANGE_ME%' then
    raise exception 'Set both passwords at the top of the script first.';
  end if;
  if length(pw_lead) < 8 or length(pw_member) < 8 then
    raise exception 'Passwords must be at least 8 characters.';
  end if;

  for acc in
    select * from (values
      (lead_email,   'TEST Lead',   pw_lead,   'project_leader'),
      (member_email, 'TEST Member', pw_member, 'team_member')
    ) as t(email, name, pw, role)
  loop
    select id into auth_id from auth.users where email = acc.email;

    if auth_id is null then
      auth_id := gen_random_uuid();

      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at,
        confirmation_token, email_change, email_change_token_new, recovery_token
      ) values (
        '00000000-0000-0000-0000-000000000000', auth_id, 'authenticated', 'authenticated',
        acc.email, extensions.crypt(acc.pw, extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('name', acc.name),
        now(), now(), '', '', '', ''
      );

      insert into auth.identities (
        id, user_id, provider_id, identity_data, provider,
        last_sign_in_at, created_at, updated_at
      ) values (
        gen_random_uuid(), auth_id, auth_id::text,
        jsonb_build_object('sub', auth_id::text, 'email', acc.email, 'email_verified', true),
        'email', now(), now(), now()
      );
      raise notice 'Created login %', acc.email;
    else
      raise notice 'Login % already exists – password NOT changed', acc.email;
    end if;

    -- The on_auth_user_created trigger makes the profile as team_member; set name/role here.
    insert into public.users (auth_user_id, email, name, role, active)
    values (auth_id, acc.email, acc.name, acc.role::public.app_role, true)
    on conflict (email) do update
      set auth_user_id = excluded.auth_user_id,
          name         = excluded.name,
          role         = excluded.role,
          active       = true,
          updated_at   = now();
  end loop;

  select id into lead_uid   from public.users where email = lead_email;
  select id into member_uid from public.users where email = member_email;

  -- Both in the Mechanical Design Team (so department filters work)
  insert into public.team_members (team_id, user_id)
  select mech_team, u from unnest(array[lead_uid, member_uid]) as u
  where not exists (select 1 from public.team_members tm where tm.team_id = mech_team and tm.user_id = u);

  -- One test project: TEST Lead = leader, TEST Member on the team
  select id into pid from public.projects where name = 'ZZ TEST - Lead & Member Walkthrough (ignore)';
  if pid is null then
    -- code is not FDI-T…, so the real project numbering is not affected
    insert into public.projects (code, name, status, leader_id, team_id, type, priority, deadline, start_date,
                                 description, internal_notes)
    values ('ZZ-TEST-01', 'ZZ TEST - Lead & Member Walkthrough (ignore)', 'in_progress', lead_uid, mech_team,
            'DFM', 'normal', current_date + 14, current_date,
            'Test project for checking the lead and member workflow. Ignore.',
            'TEST ONLY – remove with delete_test_accounts.sql')
    returning id into pid;
  end if;

  insert into public.project_members (project_id, user_id)
  values (pid, member_uid)
  on conflict (project_id, user_id) do nothing;

  raise notice 'Done. Lead profile %, Member profile %, project %', lead_uid, member_uid, pid;
end $$;

-- Check
select u.name, u.email, u.role, u.active, (u.auth_user_id is not null) as can_log_in
from public.users u
where u.email in ('test.lead@redshadowdesigns.com', 'test.member@redshadowdesigns.com');

select code, name, status from public.projects
where name = 'ZZ TEST - Lead & Member Walkthrough (ignore)';
