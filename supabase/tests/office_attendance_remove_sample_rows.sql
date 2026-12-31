-- OFFICE ATTENDANCE – REMOVE SAMPLE ROWS.
-- Deletes ONLY rows of the two TEST profiles (test.member@ / test.lead@redshadowdesigns.com).
-- Rows of real staff are never touched.

delete from public.office_attendance
where user_id in (
  select id from public.users
  where email in ('test.member@redshadowdesigns.com', 'test.lead@redshadowdesigns.com')
);

-- Check: should return 0
select count(*) as test_rows_left
from public.office_attendance o join public.users u on u.id = o.user_id
where u.email in ('test.member@redshadowdesigns.com', 'test.lead@redshadowdesigns.com');
