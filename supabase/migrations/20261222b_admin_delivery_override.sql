-- Apply once after 20261222_quality_operations.sql.
-- Admins may mark a project Delivered/Closed without a QA release (Danish, 22 Dec 2026).
-- Team leads (and operations leads) still need the full QA sheet + lead release.
-- Every admin override is written to the project's QA history.
begin;
set local lock_timeout='5s';

create or replace function public.qa_open() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare reason text;
begin
 if tg_op='INSERT' then
  if new.status in ('closed','delivered','completed') then raise exception 'Open a project and complete QA before delivery'; end if;
  if new.status='cancelled' then return new; end if;
  reason:='opened';
 elsif new.status in ('delivered','closed','completed') then
  if old.status not in ('delivered','closed','completed') and
   (new.leader_id is distinct from old.leader_id or new.requirements is distinct from old.requirements or new.description is distinct from old.description or
   not exists(select from public.project_quality where project_id=new.id and stage='released' for update))
  then
   if not public.is_admin() then
    raise exception 'Complete the QA sheet and lead release before delivery';
   end if;
   -- Admin override: allowed, but recorded.
   insert into public.project_quality(project_id,version,history)
   values(new.id,1,jsonb_build_array(jsonb_build_object('action','admin_delivery','name',(public.current_profile()).name,'actor',(public.current_profile()).id,'version',1,'at',clock_timestamp(),'data',jsonb_build_object('note','Marked '||new.status||' by admin without QA release','from',old.status))))
   on conflict(project_id) do update set version=project_quality.version+1,
    history=project_quality.history||jsonb_build_object('action','admin_delivery','name',(public.current_profile()).name,'actor',(public.current_profile()).id,'version',project_quality.version+1,'at',clock_timestamp(),'data',jsonb_build_object('note','Marked '||new.status||' by admin without QA release','from',old.status));
  end if;
  return new;
 elsif new.status='cancelled' then return new;
 elsif (new.status is distinct from old.status and (new.status='open' or old.status in ('closed','cancelled','delivered','completed'))) or new.leader_id is distinct from old.leader_id or new.requirements is distinct from old.requirements or new.description is distinct from old.description then
  reason:='reset';
 elsif new.status='revisions' and old.status is distinct from new.status then
  update public.project_quality set stage='work',checks=null,version=version+1,history=history||jsonb_build_object('action','return','name','Project revision','version',version+1,'at',clock_timestamp(),'data',jsonb_build_object('note','Revision opened'))
  where project_id=new.id and stage<>'brief';
  if found then perform public.qa_notify(new.id,'return','Repeat QA after revision');end if;
  return new;
 else return new;
 end if;
 insert into public.project_quality(project_id,version,history) values(new.id,1,jsonb_build_array(jsonb_build_object('action',reason,'name','Project workflow','version',1,'at',clock_timestamp(),'data','{}'::jsonb)))
 on conflict(project_id) do update set brief=null,folder=null,checks=null,designer_id=null,stage='brief',version=project_quality.version+1,history=project_quality.history||jsonb_build_object('action','reset','name','Project workflow','version',project_quality.version+1,'at',clock_timestamp(),'data','{}'::jsonb);
 perform public.qa_notify(new.id,'opened','Complete the opening QA brief');
 return new;
end $$;

notify pgrst, 'reload schema';
commit;
select 'Admin delivery override ready' as result;
