-- Office attendance from the office attendance machine (Danish, 31 Dec 2026). Apply once.
-- The separate "Office Manager" app writes here with the service_role key (server side only).
-- The portal only READS this table:
--   * every signed-in person sees their own rows,
--   * admins (is_admin()) see everyone.
--   Project leaders and operations leads see only their own rows (can_see_attendance() is NOT used).
-- No existing table, data or function is changed.
begin;
set local lock_timeout = '5s';

create table public.office_attendance (
  user_id            uuid        not null references public.users(id),
  work_date          date        not null,
  status             text        not null
                     check (status in ('present','late','absent','half_day','weekend','leave','holiday')),
  work_location      text        not null default 'office'
                     check (work_location in ('office','home')),
  check_in_at        timestamptz null,   -- empty for absent, leave and holidays
  check_out_at       timestamptz null,
  late_minutes       integer     not null default 0,
  total_work_minutes integer     null,
  synced_at          timestamptz not null default now(),
  primary key (user_id, work_date)       -- sending a day again updates it (upsert), no duplicates
);
create index office_attendance_work_date_idx on public.office_attendance (work_date);

-- Access: Row Level Security + explicit grants.
alter table public.office_attendance enable row level security;
revoke all on public.office_attendance from public, anon, authenticated;
grant select on public.office_attendance to authenticated;
grant select, insert, update, delete on public.office_attendance to service_role;

-- Read rule: own rows (user_id is users.id → matched through current_profile(), i.e. users.auth_user_id = auth.uid()),
-- or every row for an admin. No insert / update / delete policy exists, and authenticated has no write grant.
create policy office_attendance_read on public.office_attendance
  for select to authenticated
  using (
    user_id = (select id from public.current_profile())
    or (select public.is_admin())
  );

notify pgrst, 'reload schema';
commit;

select 'Office attendance table ready' as result;
