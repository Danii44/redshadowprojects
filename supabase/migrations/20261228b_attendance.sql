-- Attendance + login log + daily report (Danish, 28 Dec 2026). Apply once. No existing data changed.
-- * Everyone checks in (Office / Home) and checks out each working day.
-- * Check-out asks 3 short lines: done today, blockers, plan for tomorrow  → this IS the daily report.
-- * Every portal sign-in / app open is logged once per hour (time, device/browser, timezone).
-- Admins, operations leads and team leads see everyone; team members see only their own rows.
begin;
set local lock_timeout='5s';

create table public.attendance(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.users(id) on delete cascade,
 work_date date not null,
 mode text not null default 'home' check(mode in ('office','home','field')),
 check_in_at timestamptz not null default now(),
 check_out_at timestamptz,
 check_in_note text check(length(check_in_note)<=500),
 done_today text check(length(done_today)<=2000),
 blockers text check(length(blockers)<=1000),
 plan_tomorrow text check(length(plan_tomorrow)<=1000),
 timezone text,
 device text,
 unique(user_id,work_date)
);
create index attendance_date_idx on public.attendance(work_date);
alter table public.attendance enable row level security;
revoke all on public.attendance from public,anon,authenticated;
grant select on public.attendance to authenticated;

create table public.login_events(
 id bigint generated always as identity primary key,
 user_id uuid not null references public.users(id) on delete cascade,
 at timestamptz not null default now(),
 device text,
 timezone text
);
create index login_events_user_at_idx on public.login_events(user_id,at desc);
alter table public.login_events enable row level security;
revoke all on public.login_events from public,anon,authenticated;
grant select on public.login_events to authenticated;

create function public.can_see_attendance() returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select public.is_admin() or public.is_operations_lead() or exists(
  select from public.users u where u.auth_user_id=auth.uid() and u.active and u.role='project_leader')
$$;
revoke all on function public.can_see_attendance() from public,anon;
grant execute on function public.can_see_attendance() to authenticated;

create policy attendance_read on public.attendance for select to authenticated using (
 user_id=(select id from public.current_profile()) or (select public.can_see_attendance()));
create policy login_events_read on public.login_events for select to authenticated using (
 user_id=(select id from public.current_profile()) or (select public.can_see_attendance()));
alter publication supabase_realtime add table public.attendance;

-- Check in for today (local date sent by the browser). Second call on the same day only updates mode / note.
create function public.attendance_check_in(day date, work_mode text, note text, tz text, agent text) returns public.attendance
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; a public.attendance%rowtype;
begin
 select * into me from public.current_profile();
 if me.id is null then raise exception 'Sign in required'; end if;
 if day is null or day < current_date-1 or day > current_date+1 then raise exception 'Check the date on your computer'; end if;
 if work_mode not in ('office','home','field') then raise exception 'Choose Office, Home or Field'; end if;
 insert into public.attendance(user_id,work_date,mode,check_in_note,timezone,device)
 values(me.id,day,work_mode,nullif(btrim(left(note,500)),''),left(tz,64),left(agent,200))
 on conflict(user_id,work_date) do update set mode=excluded.mode,
  check_in_note=coalesce(excluded.check_in_note,attendance.check_in_note)
 returning * into a;
 return a;
end $$;
revoke all on function public.attendance_check_in(date,text,text,text,text) from public,anon;
grant execute on function public.attendance_check_in(date,text,text,text,text) to authenticated;

-- Check out with the daily report. Can be repeated the same day to correct the report.
create function public.attendance_check_out(day date, done text, blocked text, plan text) returns public.attendance
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; a public.attendance%rowtype;
begin
 select * into me from public.current_profile();
 if me.id is null then raise exception 'Sign in required'; end if;
 if coalesce(length(btrim(done)),0)=0 then raise exception 'Write what you did today'; end if;
 update public.attendance set check_out_at=now(), done_today=btrim(left(done,2000)),
  blockers=nullif(btrim(left(blocked,1000)),''), plan_tomorrow=nullif(btrim(left(plan,1000)),'')
 where user_id=me.id and work_date=day returning * into a;
 if not found then raise exception 'Check in first'; end if;
 -- Blockers go to the admins + operations leads right away.
 if a.blockers is not null then
  insert into public.notifications(user_id,type,severity,title,body,entity_type,entity_id)
  select u.id,'attendance_blocker','warning'::public.alert_level,me.name||' reported a blocker',left(a.blockers,300),'attendance',a.id
  from public.users u where u.active and u.id<>me.id and (u.role='admin' or exists(select from public.operations_leads o where o.user_id=u.id));
 end if;
 return a;
end $$;
revoke all on function public.attendance_check_out(date,text,text,text) from public,anon;
grant execute on function public.attendance_check_out(date,text,text,text) to authenticated;

-- Login log: at most one row per person per hour.
create function public.log_portal_login(tz text, agent text) returns void
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id;
begin
 if me is null then return; end if;
 if exists(select from public.login_events where user_id=me and at > now()-interval '1 hour') then return; end if;
 insert into public.login_events(user_id,device,timezone) values(me,left(agent,200),left(tz,64));
end $$;
revoke all on function public.log_portal_login(text,text) from public,anon;
grant execute on function public.log_portal_login(text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
select 'Attendance ready' as result;
