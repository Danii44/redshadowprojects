-- Apply after 20261225_milestones_kickoff.sql (Danish, 25 Dec 2026).
-- The team start checklist no longer blocks anything. Leads can always release QA and
-- change status; the portal only SHOWS who has / has not filled it, and the release
-- record stores that summary ("startChecklist") for later reference.
begin;
set local lock_timeout='5s';

create or replace function public.record_project_quality(pid uuid,expected integer,decision text,details jsonb)
returns public.project_quality language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 me public.users%rowtype; p public.projects%rowtype; q public.project_quality%rowtype;
 payload jsonb:='{}'; title text; item jsonb; worker uuid; latest int; entry_id int; cycle int;
begin
 select * into me from public.current_profile();
 if me.id is null or me.role<>'project_leader' then raise exception 'Active team lead required';end if;
 select * into p from public.projects where id=pid and (leader_id=me.id or public.is_operations_lead()) for update;
 if not found or p.status in ('delivered','completed','closed','cancelled') then raise exception 'Active assigned project required';end if;
 if jsonb_typeof(details) is distinct from 'object' or length(details::text)>18000 then raise exception 'Invalid form';end if;
 insert into public.project_quality(project_id) values(pid) on conflict do nothing;
 select * into q from public.project_quality where project_id=pid for update;
 if q.version is distinct from expected then raise exception 'This sheet changed. Check the latest record before retrying.';end if;
 select coalesce(max((e->>'version')::int),0) into cycle from jsonb_array_elements(q.history)e where e->>'action' in ('return','reset','brief','milestone');
 if decision='brief' and q.stage='brief' then
  worker:=(details->>'designer')::uuid;
  if not exists(select from public.users u where id=worker and active and (id=me.id or id=p.leader_id or exists(select from public.project_members m where m.project_id=pid and m.user_id=u.id) or exists(select from public.tasks t where t.project_id=pid and t.assignee_id=u.id))) then raise exception 'Choose an active project designer';end if;
  q.designer_id:=worker;q.brief:=btrim(details->>'brief');
  if coalesce(length(q.brief),0) not between 1 and 4000 then raise exception 'Brief required';end if;
  q.stage:='work';title:='Project QA brief submitted';
  payload:=jsonb_build_object('designer',worker,'note',(select name from public.users where id=worker),'brief',q.brief,'deadline',p.deadline,'title',p.name);
 elsif decision='log' and q.stage='work' then
  if coalesce(length(btrim(details->>'note')),0) not between 1 and 1200 then raise exception 'Describe the work';end if;
  payload:=jsonb_build_object('note',btrim(details->>'note'),'designerName',(select name from public.users where id=q.designer_id));
 elsif decision='check' and q.stage='work' then
  entry_id:=(details->>'entry')::int;
  if jsonb_typeof(details->'pass') is distinct from 'boolean' or entry_id<=cycle or not exists(select from jsonb_array_elements(q.history)e where e->>'action'='log' and (e->>'version')::int=entry_id) or exists(select from jsonb_array_elements(q.history)e where e->>'action'='check' and (e->'data'->>'entry')::int=entry_id) then raise exception 'Select an unchecked entry';end if;
  payload:=jsonb_build_object('entry',entry_id,'pass',details->'pass');
 elsif decision='design' and q.stage='work' then
  select max((e->>'version')::int) into latest from jsonb_array_elements(q.history)e where e->>'action'='log' and (e->>'version')::int>cycle;
  if latest is null or not exists(select from jsonb_array_elements(q.history)e where e->>'action'='check' and (e->'data'->>'entry')::int=latest and e->'data'->>'pass'='true')
  or exists(select from jsonb_array_elements(q.history)e where e->>'action'='log' and (e->>'version')::int>cycle and not exists(select from jsonb_array_elements(q.history)h where h->>'action'='check' and h->'data'->>'entry'=e->>'version')) then raise exception 'Log the current work and pass the latest entry';end if;
  if jsonb_typeof(details->'checks') is distinct from 'array' or jsonb_array_length(details->'checks')<>6 then raise exception 'All six checks required';end if;
  for item in select * from jsonb_array_elements(details->'checks') loop
   if coalesce(item->>'answer','') not in ('Yes','N/A') or jsonb_typeof(item->'note') is distinct from 'string' or length(item->>'note')>400 or (item->>'answer'='N/A' and btrim(item->>'note')='') then raise exception 'Check every item and explain N/A';end if;
  end loop;
  q.checks:=details->'checks';payload:=jsonb_build_object('checks',q.checks);q.stage:='verify';title:='Pre-delivery checklist completed';
 elsif decision='verify' and q.stage='verify' then
  q.stage:='release';title:='Lead verification signed';
 elsif decision='release' and q.stage='release' then
  if p.status='revisions' or exists(select from public.revisions r where r.project_id=pid and r.state not in ('closed','approved','completed','cancelled')) then raise exception 'Resolve project revisions before release';end if;
  q.stage:='released';title:='QA release approved for delivery';
 elsif decision='return' and q.stage in ('verify','release','released') then
  if coalesce(length(btrim(details->>'note')),0) not between 1 and 1200 then raise exception 'Reason required';end if;
  q.stage:='work';q.checks:=null;payload:=jsonb_build_object('note',btrim(details->>'note'));title:='QA changes requested';
 else raise exception 'Invalid QA transition';end if;
 update public.project_quality set version=q.version+1,stage=q.stage,brief=q.brief,designer_id=q.designer_id,checks=q.checks,
 history=q.history||jsonb_build_object('version',q.version+1,'actor',me.id,'name',me.name,'at',clock_timestamp(),'action',decision,'data',payload)
 where project_id=pid returning * into q;
 if title is not null then perform public.qa_notify(pid,decision,title);end if;
 return q;
end $$;
revoke all on function public.record_project_quality(uuid,integer,text,jsonb) from public,anon;
grant execute on function public.record_project_quality(uuid,integer,text,jsonb) to authenticated;

create or replace function public.submit_qa_release(pid uuid, expected integer, designer uuid, checks jsonb, note text)
returns public.project_quality language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; p public.projects%rowtype; q public.project_quality%rowtype; item jsonb; i int:=0; bad text:=''; kick text;
begin
 select * into me from public.current_profile();
 if me.id is null or me.role<>'project_leader' then raise exception 'Only the team lead can release QA'; end if;
 select * into p from public.projects where id=pid and (leader_id=me.id or public.is_operations_lead()) for update;
 if not found then raise exception 'You are not the team lead of this project'; end if;
 if p.status in ('delivered','completed','closed','cancelled') then raise exception 'This project is already %', p.status; end if;
 if p.status='revisions' or exists(select from public.revisions r where r.project_id=pid and r.state not in ('closed','approved','completed','cancelled')) then
  raise exception 'Close the open revision first (Reviews & revisions), then release';
 end if;
 if not exists(select from public.users u where id=designer and active and (id=me.id or id=p.leader_id
   or exists(select from public.project_members m where m.project_id=pid and m.user_id=u.id)
   or exists(select from public.tasks t where t.project_id=pid and t.assignee_id=u.id))) then
  raise exception 'Choose the responsible designer (a person on this project)';
 end if;
 if coalesce(length(btrim(note)),0)=0 then raise exception 'Write what was done / delivered'; end if;
 if length(note)>1200 then raise exception 'Note: 1,200 characters max'; end if;
 if jsonb_typeof(checks) is distinct from 'array' or jsonb_array_length(checks)<>6 then raise exception 'Answer all 6 checks'; end if;
 for item in select * from jsonb_array_elements(checks) loop
  i:=i+1;
  if coalesce(item->>'answer','') not in ('Yes','N/A') then bad:=bad||' '||i||' (no answer)';
  elsif item->>'answer'='N/A' and btrim(coalesce(item->>'note',''))='' then bad:=bad||' '||i||' (N/A needs a reason)';
  end if;
  if length(coalesce(item->>'note',''))>400 then bad:=bad||' '||i||' (note too long)'; end if;
 end loop;
 if bad<>'' then raise exception 'Fix check%', bad; end if;
 -- Start checklist is information only (Danish 25 Dec): record who had not confirmed, never block.
 select string_agg(u.name||': '||coalesce(case when k.status='clear' and k.brief_version is not distinct from p.brief_version and k.milestone_seq is not distinct from public.current_milestone_seq(pid) then 'clear' when k.user_id is null then 'not filled' when k.status='clear' then 'old brief/milestone' else replace(k.status,'_',' ') end,'not filled'),', ' order by u.name)
 into kick from public.users u left join public.project_kickoff k on k.project_id=pid and k.user_id=u.id
 where u.active and (u.id=designer or exists(select from public.project_members m where m.project_id=pid and m.user_id=u.id)
  or exists(select from public.tasks t where t.project_id=pid and t.assignee_id=u.id and t.status not in ('completed','closed','cancelled')));
 insert into public.project_quality(project_id) values(pid) on conflict do nothing;
 select * into q from public.project_quality where project_id=pid for update;
 if q.version is distinct from expected then raise exception 'Someone else updated this QA record. Refresh and try again.'; end if;
 update public.project_quality set version=version+1, stage='released', designer_id=designer,
  brief=coalesce(brief,btrim(note)), checks=submit_qa_release.checks,
  history=history||jsonb_build_object('version',version+1,'actor',me.id,'name',me.name,'at',clock_timestamp(),'action','release',
   'data',jsonb_build_object('note',btrim(note),'checks',submit_qa_release.checks,'designerName',(select name from public.users where id=designer),'startChecklist',kick))
 where project_id=pid returning * into q;
 perform public.qa_notify(pid,'release','QA release approved for delivery');
 return q;
end $$;
revoke all on function public.submit_qa_release(uuid,integer,uuid,jsonb,text) from public,anon;
grant execute on function public.submit_qa_release(uuid,integer,uuid,jsonb,text) to authenticated;

notify pgrst, 'reload schema';
commit;
select 'Start checklist is now information only' as result;
