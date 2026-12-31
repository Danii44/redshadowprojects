-- Attendance visibility: admins only (Danish, 31 Dec 2026). Needs 20261228b_attendance.sql. No data is changed.
--   * Admins see everyone's portal check-ins, daily reports and login log.
--   * Everyone else (team members, project leaders, operations leads) sees only their own rows.
--   * Own check-in / check-out / login log keep working (RPCs unchanged in behaviour).
--   * office_attendance is already admin / own and is not touched.
-- A future HR / manager grant must be a separate, explicit change to can_see_attendance()
-- (and to the office_attendance_read policy).
begin;
set local lock_timeout='5s';

-- attendance_read and login_events_read both call this function, so the policies stay as they are.
create or replace function public.can_see_attendance() returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select public.is_admin()
$$;

-- Same function as before, except: the blocker notification (part of the daily report) goes to admins only.
create or replace function public.attendance_check_out(day date, done text, blocked text, plan text) returns public.attendance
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
 -- Blockers go to the admins right away.
 if a.blockers is not null then
  insert into public.notifications(user_id,type,severity,title,body,entity_type,entity_id)
  select u.id,'attendance_blocker','warning'::public.alert_level,me.name||' reported a blocker',left(a.blockers,300),'attendance',a.id
  from public.users u where u.active and u.id<>me.id and u.role='admin';
 end if;
 return a;
end $$;

notify pgrst, 'reload schema';
commit;
select 'Attendance is now admin / own only' as result;
