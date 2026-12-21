-- Separate account cutover. Run once after deploying the compatible portal frontend.
-- The access grant follows a single confirmed profile UUID, never a display name in application code.
begin;
set local lock_timeout='5s';
do $$
declare target uuid;
begin
 select id into strict target from public.users where active and auth_user_id is not null and lower(trim(name))='ahmad shujaat' for update;
 if not exists(select from public.users where id=target and role='admin') then raise exception 'Expected the current administrator profile. Review account before proceeding.';end if;
 if not exists(select from public.users where id<>target and role='admin' and active and auth_user_id is not null) then raise exception 'Another active administrator is required';end if;
 update public.users set role='project_leader',updated_at=now() where id=target;
 insert into public.operations_leads(user_id)values(target);
end $$;
notify pgrst, 'reload schema';
commit;
select 'Operations lead assigned' as result;
