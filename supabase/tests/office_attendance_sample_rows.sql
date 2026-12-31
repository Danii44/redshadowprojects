-- OFFICE ATTENDANCE – SAMPLE ROWS for checking the page (Danish, 31 Dec 2026).
-- Adds rows ONLY for the two TEST profiles (test.member@ / test.lead@redshadowdesigns.com).
-- These profiles are inactive and have no login; they are NOT reactivated here – the rows are only
-- for viewing the page as an admin. Remove with office_attendance_remove_sample_rows.sql.

do $$
declare
  tm uuid := (select id from public.users where email = 'test.member@redshadowdesigns.com');
  tl uuid := (select id from public.users where email = 'test.lead@redshadowdesigns.com');
  m  date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;   -- 1st of the current month (Karachi)
begin
  if tm is null or tl is null then
    raise exception 'TEST Member / TEST Lead profiles not found – no sample rows added.';
  end if;

  insert into public.office_attendance
    (user_id, work_date, status, work_location, check_in_at, check_out_at, late_minutes, total_work_minutes, synced_at)
  values
    -- TEST Member: one of each case
    (tm, m,     'present',  'office', (m     + time '09:02') at time zone 'Asia/Karachi', (m     + time '18:05') at time zone 'Asia/Karachi',  0, 543, now()),
    (tm, m + 1, 'late',     'office', (m + 1 + time '09:47') at time zone 'Asia/Karachi', null,                                                47, null, now()),
    (tm, m + 2, 'absent',   'office', null, null, 0, null, now()),
    (tm, m + 3, 'half_day', 'home',   (m + 3 + time '09:00') at time zone 'Asia/Karachi', (m + 3 + time '13:00') at time zone 'Asia/Karachi',  0, 240, now()),
    (tm, m + 4, 'leave',    'office', null, null, 0, null, now()),
    -- TEST Lead
    (tl, m,     'present',  'office', (m     + time '08:55') at time zone 'Asia/Karachi', (m     + time '17:30') at time zone 'Asia/Karachi',  0, 515, now()),
    (tl, m + 1, 'holiday',  'office', null, null, 0, null, now()),
    -- Late-evening check-in: shows that the date stays the work_date (no time-zone shift to the next day)
    (tl, m + 2, 'present',  'home',   (m + 2 + time '23:30') at time zone 'Asia/Karachi', null,                                                 0, null, now() - interval '5 minutes')
  on conflict (user_id, work_date) do update set
    status = excluded.status, work_location = excluded.work_location, check_in_at = excluded.check_in_at,
    check_out_at = excluded.check_out_at, late_minutes = excluded.late_minutes,
    total_work_minutes = excluded.total_work_minutes, synced_at = excluded.synced_at;
end $$;

select u.name, o.work_date, o.status, o.work_location,
       to_char(o.check_in_at  at time zone 'Asia/Karachi', 'HH24:MI') as check_in_karachi,
       to_char(o.check_out_at at time zone 'Asia/Karachi', 'HH24:MI') as check_out_karachi,
       o.late_minutes, o.total_work_minutes
from public.office_attendance o join public.users u on u.id = o.user_id
where u.email in ('test.member@redshadowdesigns.com', 'test.lead@redshadowdesigns.com')
order by o.work_date, u.name;
