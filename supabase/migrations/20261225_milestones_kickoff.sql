-- Apply once after 20261224_qa_remove_studio_folder.sql (Danish, 25 Dec 2026).
-- 1) Project milestones: deliver one milestone without leaving "in progress" and
--    without wiping the QA sheet (brief + designer are kept, the sheet goes back to the work log).
-- 2) Team start checklist ("kickoff"): every designer confirms the brief, files and
--    requirements are clear before work starts. Questions go to the team lead.
--    The lead cannot sign the pre-delivery checklist until the responsible designer's
--    start checklist is "clear" for the current brief version + milestone.
-- No existing rows are changed. Nothing here touches projects.requirements/description,
-- so applying it never resets a QA sheet.
begin;
set local lock_timeout='5s';

-- ---------------------------------------------------------------- milestones
create table public.project_milestones(
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 seq integer not null check(seq between 1 and 20),
 title text not null check(length(btrim(title)) between 1 and 200),
 due_date date,
 status text not null default 'not_started' check(status in ('not_started','in_progress','delivered','approved','cancelled')),
 delivered_at timestamptz,
 delivered_by uuid references public.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(project_id,seq)
);
alter table public.project_milestones enable row level security;
revoke all on public.project_milestones from public,anon,authenticated;
grant select on public.project_milestones to authenticated;
create policy milestones_read on public.project_milestones for select to authenticated using (
 (select public.is_admin()) or (select public.is_operations_lead()) or public.can_access_project(project_id)
);
alter publication supabase_realtime add table public.project_milestones;

-- Who may plan / deliver milestones: admins, operations leads, the project's team lead.
create function public.can_lead_project(pid uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select public.is_admin() or public.is_operations_lead() or exists(
  select from public.projects p join public.users u on u.id=p.leader_id
  where p.id=pid and u.auth_user_id=auth.uid() and u.active and u.role='project_leader')
$$;
revoke all on function public.can_lead_project(uuid) from public,anon;
grant execute on function public.can_lead_project(uuid) to authenticated;

create function public.current_milestone_seq(pid uuid) returns integer language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select min(seq) from public.project_milestones where project_id=pid and status='in_progress'
$$;
revoke all on function public.current_milestone_seq(uuid) from public,anon;
grant execute on function public.current_milestone_seq(uuid) to authenticated;

-- Replace the milestone plan of a project. items = [{seq,title,due_date,status}].
-- Delivered / approved milestones cannot be removed or edited back.
create function public.save_project_milestones(pid uuid, items jsonb) returns setof public.project_milestones
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare item jsonb; s int; st text; keep int[]:='{}';
begin
 if not public.can_lead_project(pid) then raise exception 'Team lead or admin required'; end if;
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>20 then raise exception 'Up to 20 milestones'; end if;
 for item in select * from jsonb_array_elements(items) loop
  s:=(item->>'seq')::int; st:=coalesce(item->>'status','not_started');
  if s is null or s<1 or s>20 or s=any(keep) then raise exception 'Milestone numbers must be 1-20 and unique'; end if;
  if coalesce(length(btrim(item->>'title')),0) not between 1 and 200 then raise exception 'Milestone title required'; end if;
  if st not in ('not_started','in_progress','delivered','approved','cancelled') then raise exception 'Invalid milestone status'; end if;
  keep:=keep||s;
  insert into public.project_milestones(project_id,seq,title,due_date,status)
  values(pid,s,btrim(item->>'title'),nullif(item->>'due_date','')::date,st)
  on conflict(project_id,seq) do update set title=excluded.title,due_date=excluded.due_date,
   status=case when project_milestones.status in ('delivered','approved') and excluded.status not in ('delivered','approved') then project_milestones.status else excluded.status end,
   updated_at=now();
 end loop;
 if exists(select from public.project_milestones where project_id=pid and not seq=any(keep) and status in ('delivered','approved')) then
  raise exception 'Delivered milestones cannot be removed';
 end if;
 delete from public.project_milestones where project_id=pid and not seq=any(keep);
 if (select count(*) from public.project_milestones where project_id=pid and status='in_progress')>1 then
  raise exception 'Only one milestone can be in progress';
 end if;
 return query select * from public.project_milestones where project_id=pid order by seq;
end $$;
revoke all on function public.save_project_milestones(uuid,jsonb) from public,anon;
grant execute on function public.save_project_milestones(uuid,jsonb) to authenticated;

-- Deliver the running milestone.
--  * Team leads need the QA release first; admins may override (logged).
--  * Not the last milestone: project stays in progress, next milestone starts,
--    project deadline = next milestone due date, QA sheet back to the work log (brief kept).
--  * Last milestone: the project itself is marked delivered.
create function public.deliver_milestone(pid uuid, mseq integer) returns setof public.project_milestones
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; m public.project_milestones%rowtype; nxt public.project_milestones%rowtype;
 q public.project_quality%rowtype; released boolean; note text;
begin
 select * into me from public.current_profile();
 if me.id is null or not public.can_lead_project(pid) then raise exception 'Team lead or admin required'; end if;
 select * into m from public.project_milestones where project_id=pid and seq=mseq for update;
 if not found or m.status<>'in_progress' then raise exception 'Only the running milestone can be delivered'; end if;
 perform 1 from public.projects where id=pid for update;
 select * into q from public.project_quality where project_id=pid for update;
 released:=found and q.stage='released';
 if not released and not public.is_admin() then raise exception 'Complete the QA sheet and lead release before delivering this milestone'; end if;
 select * into nxt from public.project_milestones where project_id=pid and seq>mseq and status='not_started' order by seq limit 1;
 update public.project_milestones set status='delivered',delivered_at=now(),delivered_by=me.id,updated_at=now() where id=m.id;
 note:='Milestone '||m.seq||' delivered: '||m.title||case when released then '' else ' (admin, without QA release)' end;
 if nxt.id is null then
  -- Final milestone: deliver the project (qa_open accepts it: released, or admin override).
  update public.projects set status='delivered' where id=pid;
 else
  update public.project_milestones set status='in_progress',updated_at=now() where id=nxt.id;
  if nxt.due_date is not null then update public.projects set deadline=nxt.due_date where id=pid; end if;
  note:=note||'. Next: milestone '||nxt.seq||' – '||nxt.title;
  insert into public.project_quality(project_id) values(pid) on conflict do nothing;
  update public.project_quality set
   stage=case when brief is null or designer_id is null then 'brief' else 'work' end,
   checks=null, version=version+1,
   history=history||jsonb_build_object('version',version+1,'actor',me.id,'name',me.name,'at',clock_timestamp(),'action','milestone','data',jsonb_build_object('note',note))
  where project_id=pid;
  perform public.qa_notify(pid,'milestone','Milestone delivered – QA for the next milestone');
  -- Designers / members: redo the start checklist for the new milestone.
  insert into public.notifications(user_id,type,severity,title,body,entity_type,entity_id)
  select distinct x.uid,'kickoff_due','information','Start checklist for milestone '||nxt.seq,p.code||' · '||p.name,'project',p.id
  from public.projects p cross join lateral (
   select m2.user_id uid from public.project_members m2 where m2.project_id=p.id
   union select t.assignee_id from public.tasks t where t.project_id=p.id and t.assignee_id is not null and t.status not in ('completed','closed','cancelled')
  ) x join public.users u on u.id=x.uid and u.active
  where p.id=pid and x.uid is distinct from me.id;
 end if;
 return query select * from public.project_milestones where project_id=pid order by seq;
end $$;
revoke all on function public.deliver_milestone(uuid,integer) from public,anon;
grant execute on function public.deliver_milestone(uuid,integer) to authenticated;

-- ---------------------------------------------------------------- start checklist
create table public.project_kickoff(
 project_id uuid not null references public.projects(id) on delete cascade,
 user_id uuid not null references public.users(id) on delete cascade,
 brief_version integer,
 milestone_seq integer,
 answers jsonb not null,
 questions text,
 status text not null check(status in ('clear','needs_info','answered')),
 lead_reply text,
 replied_by uuid references public.users(id) on delete set null,
 replied_at timestamptz,
 submitted_at timestamptz not null default now(),
 history jsonb not null default '[]',
 primary key(project_id,user_id)
);
alter table public.project_kickoff enable row level security;
revoke all on public.project_kickoff from public,anon,authenticated;
grant select on public.project_kickoff to authenticated;
create policy kickoff_read on public.project_kickoff for select to authenticated using (
 user_id=(select id from public.current_profile()) or public.can_lead_project(project_id)
);
alter publication supabase_realtime add table public.project_kickoff;

-- answers = 7 items [{answer:'Yes'|'No', note}]. Any "No" needs a note or a question and goes to the lead.
create function public.submit_kickoff(pid uuid, answers jsonb, questions text) returns public.project_kickoff
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; p public.projects%rowtype; item jsonb; anyno boolean:=false; st text; k public.project_kickoff%rowtype;
begin
 select * into me from public.current_profile();
 if me.id is null then raise exception 'Sign in required'; end if;
 select * into p from public.projects where id=pid;
 if not found or p.status in ('delivered','closed','cancelled','completed') then raise exception 'Active project required'; end if;
 if not (p.leader_id=me.id or exists(select from public.project_members m where m.project_id=pid and m.user_id=me.id)
   or exists(select from public.tasks t where t.project_id=pid and t.assignee_id=me.id)
   or exists(select from public.project_quality q where q.project_id=pid and q.designer_id=me.id)) then
  raise exception 'Only people working on this project fill its start checklist';
 end if;
 if jsonb_typeof(answers) is distinct from 'array' or jsonb_array_length(answers)<>7 then raise exception 'Answer all seven items'; end if;
 for item in select * from jsonb_array_elements(answers) loop
  if coalesce(item->>'answer','') not in ('Yes','No') or jsonb_typeof(item->'note') is distinct from 'string' or length(item->>'note')>400 then raise exception 'Answer every item with Yes or No'; end if;
  if item->>'answer'='No' then anyno:=true; end if;
 end loop;
 if length(coalesce(questions,''))>2000 then raise exception 'Questions: 2,000 characters max'; end if;
 if anyno and btrim(coalesce(questions,''))='' and not exists(select from jsonb_array_elements(answers) e where e->>'answer'='No' and btrim(e->>'note')<>'') then
  raise exception 'Explain what is missing or unclear';
 end if;
 st:=case when anyno or btrim(coalesce(questions,''))<>'' then 'needs_info' else 'clear' end;
 insert into public.project_kickoff(project_id,user_id,brief_version,milestone_seq,answers,questions,status,submitted_at,history)
 values(pid,me.id,p.brief_version,public.current_milestone_seq(pid),answers,nullif(btrim(questions),''),st,now(),
  jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'by',me.name,'status',st,'questions',nullif(btrim(questions),''))))
 on conflict(project_id,user_id) do update set brief_version=excluded.brief_version,milestone_seq=excluded.milestone_seq,
  answers=excluded.answers,questions=excluded.questions,status=excluded.status,submitted_at=now(),
  history=project_kickoff.history||jsonb_build_object('at',clock_timestamp(),'by',me.name,'status',excluded.status,'questions',excluded.questions)
 returning * into k;
 -- Tell the team lead (and operations leads). Admins only when something is unclear.
 insert into public.notifications(user_id,type,severity,title,body,entity_type,entity_id)
 select u.id,'kickoff_'||st,case when st='clear' then 'information' else 'warning' end::public.alert_level,
  case when st='clear' then me.name||' is clear to start' else me.name||' needs information before starting' end,
  p.code||' · '||p.name,'project',p.id
 from public.users u where u.active and u.id<>me.id and (u.id=p.leader_id
  or exists(select from public.operations_leads o where o.user_id=u.id)
  or (st<>'clear' and u.role='admin'));
 return k;
end $$;
revoke all on function public.submit_kickoff(uuid,jsonb,text) from public,anon;
grant execute on function public.submit_kickoff(uuid,jsonb,text) to authenticated;

-- Lead answers the questions. The designer then confirms again (status back to clear via submit_kickoff).
create function public.answer_kickoff(pid uuid, uid uuid, reply text) returns public.project_kickoff
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; k public.project_kickoff%rowtype; p public.projects%rowtype;
begin
 select * into me from public.current_profile();
 if me.id is null or not public.can_lead_project(pid) then raise exception 'Team lead or admin required'; end if;
 if coalesce(length(btrim(reply)),0) not between 1 and 2000 then raise exception 'Write the answer'; end if;
 update public.project_kickoff set status='answered',lead_reply=btrim(reply),replied_by=me.id,replied_at=now(),
  history=history||jsonb_build_object('at',clock_timestamp(),'by',me.name,'status','answered','reply',btrim(reply))
 where project_id=pid and user_id=uid returning * into k;
 if not found then raise exception 'No start checklist from this person yet'; end if;
 select * into p from public.projects where id=pid;
 insert into public.notifications(user_id,type,severity,title,body,entity_type,entity_id)
 values(uid,'kickoff_answered','information',me.name||' answered your start checklist',p.code||' · '||p.name||' – confirm the checklist again','project',pid);
 return k;
end $$;
revoke all on function public.answer_kickoff(uuid,uuid,text) from public,anon;
grant execute on function public.answer_kickoff(uuid,uuid,text) to authenticated;

-- ---------------------------------------------------------------- QA sheet
-- Same as 20261224 except: (a) a delivered milestone starts a new work cycle,
-- (b) the pre-delivery checklist needs the responsible designer's start checklist = clear
--     for the current brief version + running milestone.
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
  if not exists(select from public.project_kickoff k where k.project_id=pid and k.user_id=q.designer_id and k.status='clear'
    and k.brief_version is not distinct from p.brief_version and k.milestone_seq is not distinct from public.current_milestone_seq(pid)) then
   raise exception 'The responsible designer must complete the start checklist (all clear) for the current brief before you sign';
  end if;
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

-- ---------------------------------------------------------------- simple QA release (one screen)
-- Danish 25 Dec: the 5-step sheet was confusing. The lead now fills ONE form:
-- responsible designer + the 6 checks (Yes / N/A with reason) + a short "what was done" note,
-- and releases in one go. Same rules as before: active assigned lead, no open revision,
-- designer's start checklist clear. Written to the history as one "release" entry.
create function public.submit_qa_release(pid uuid, expected integer, designer uuid, checks jsonb, note text)
returns public.project_quality language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me public.users%rowtype; p public.projects%rowtype; q public.project_quality%rowtype; item jsonb; i int:=0; bad text:='';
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
 if not exists(select from public.project_kickoff k where k.project_id=pid and k.user_id=designer and k.status='clear'
   and k.brief_version is not distinct from p.brief_version and k.milestone_seq is not distinct from public.current_milestone_seq(pid)) then
  raise exception '% has not confirmed the start checklist (all clear) for the current brief yet', (select name from public.users where id=designer);
 end if;
 insert into public.project_quality(project_id) values(pid) on conflict do nothing;
 select * into q from public.project_quality where project_id=pid for update;
 if q.version is distinct from expected then raise exception 'Someone else updated this QA record. Refresh and try again.'; end if;
 update public.project_quality set version=version+1, stage='released', designer_id=designer,
  brief=coalesce(brief,btrim(note)), checks=submit_qa_release.checks,
  history=history||jsonb_build_object('version',version+1,'actor',me.id,'name',me.name,'at',clock_timestamp(),'action','release',
   'data',jsonb_build_object('note',btrim(note),'checks',submit_qa_release.checks,'designerName',(select name from public.users where id=designer)))
 where project_id=pid returning * into q;
 perform public.qa_notify(pid,'release','QA release approved for delivery');
 return q;
end $$;
revoke all on function public.submit_qa_release(uuid,integer,uuid,jsonb,text) from public,anon;
grant execute on function public.submit_qa_release(uuid,integer,uuid,jsonb,text) to authenticated;

-- ---------------------------------------------------------------- team lead can complete tasks
-- Danish 25 Dec: a team lead could not complete his own tasks in his own project
-- (only an admin could approve them). The lead of the project may now complete / approve
-- every task of that project, including his own. Same as 20261222 otherwise.
create or replace function public.guard_task_review() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id;
 manager boolean;
begin
 if auth.uid() is null then return new; end if;
 if me is null then raise exception 'Active account required'; end if;
 manager:= public.is_admin() or (public.is_operations_lead() and new.project_id is not null and new.assignee_id is distinct from me) or (exists(select from projects p where p.id=new.project_id and p.leader_id=me)
 and (public.current_profile()).role='project_leader');
 if tg_op='UPDATE' and not public.is_admin() and old.project_id is distinct from new.project_id then
 raise exception 'Only admins can move tasks between projects'; end if;
 if new.project_id is null then return new; end if;
 if tg_op='UPDATE' and not manager and (new.due_at is distinct from old.due_at or new.created_by is distinct from old.created_by) then
 raise exception 'Only a reviewer can change assignment deadlines'; end if;
 if tg_op='UPDATE' and old.status='in_revision' and new.status='completed' and not manager then raise exception 'Resubmit before approval'; end if;
 if tg_op='INSERT' and not public.is_operations_lead() and not public.can_access_project(new.project_id) then raise exception 'Project access required'; end if;
 if not manager then
   if new.assignee_id is distinct from me or (tg_op='UPDATE' and old.assignee_id is distinct from me) then raise exception 'Assignment required'; end if;
   if tg_op='UPDATE' and (new.review_note is distinct from old.review_note or new.reviewed_at is distinct from old.reviewed_at or new.reviewer_id is distinct from old.reviewer_id) then raise exception 'Reviewer fields are protected'; end if;
   if tg_op='INSERT' and (new.review_note is not null or new.reviewed_at is not null or new.reviewer_id is not null) then raise exception 'Reviewer fields are protected'; end if;
   if tg_op='INSERT' or new.status is distinct from old.status then
     if new.status not in ('open','in_progress','in_review') or (tg_op='UPDATE' and old.status in ('completed','closed','cancelled','in_review')) then raise exception 'This task needs a reviewer'; end if;
   end if;
 end if;
 if tg_op='UPDATE' and new.status=old.status then return new; end if;
 if new.status='in_review' then new.submitted_at:=now(); new.reviewed_at:=null;
 elsif new.status='completed' then new.completion_percentage:=100; new.reviewed_at:=now(); new.reviewer_id:=me;
 elsif new.status='in_revision' then
   if nullif(btrim(new.review_note),'') is null then raise exception 'Describe the changes first'; end if;
   new.submission_note:=null; new.completion_percentage:=least(99,new.completion_percentage); new.reviewed_at:=now(); new.reviewer_id:=me;
 end if;
 return new;
end $$;

create or replace function public.review_task(tid uuid,expected_at timestamptz,decision text,feedback text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id; t public.tasks%rowtype;
begin
 if me is null or auth.uid() is null then raise exception 'Active sign-in required'; end if;
 if decision is null or decision not in ('submitted','approved','changes_requested') or length(feedback)>1000 then raise exception 'Invalid review'; end if;
 select * into t from public.tasks a where a.id=tid and a.project_id is not null
 and ((decision='submitted' and a.assignee_id=me) or (decision<>'submitted' and
 (public.is_admin() or (public.is_operations_lead() and a.assignee_id is distinct from me) or ((public.current_profile()).role='project_leader' and
 exists(select from public.projects p where p.id=a.project_id and p.leader_id=me))))) for update;
 if not found or t.updated_at is distinct from expected_at then raise exception 'Task changed or access denied'; end if;
 if decision='submitted' then
   if t.status<>'in_revision' then raise exception 'No changes requested'; end if;
   update public.tasks set status='in_review',submission_note=nullif(btrim(feedback),''),updated_at=clock_timestamp() where id=tid;
 else
   if t.status<>'in_review' then raise exception 'Review submission required'; end if;
   if decision='changes_requested' and nullif(btrim(feedback),'') is null then raise exception 'Describe the changes first'; end if;
   update public.tasks set status=case when decision='approved' then 'completed' else 'in_revision' end,
   review_note=case when decision='approved' then review_note else btrim(feedback) end,
   updated_at=clock_timestamp() where id=tid;
 end if;
end $$;

notify pgrst, 'reload schema';
commit;
select 'Milestones + start checklist ready' as result;
