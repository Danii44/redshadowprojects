-- Apply once after 20261222b_admin_delivery_override.sql.
-- Latest handoff package per project (brief + client chat zip posted in Cliq).
-- Shown in the project list as "Brief v3 · 22 Dec" (Danish, 22 Dec 2026).
-- Plain columns: no trigger reads them, so updating them never resets QA.
begin;
set local lock_timeout='5s';
alter table public.projects
  add column if not exists brief_version integer check (brief_version is null or brief_version >= 1),
  add column if not exists brief_updated_at timestamptz;
comment on column public.projects.brief_version is 'Latest handoff brief version (1 = new project, 2+ = change round)';
comment on column public.projects.brief_updated_at is 'When the latest handoff zip was made';
notify pgrst, 'reload schema';
commit;
select 'Brief version columns ready' as result;
