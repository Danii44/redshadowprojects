-- Apply once after 20261221_task_workflow.sql. No backfill, no account changes.
begin;
set local lock_timeout='5s';
create table public.operations_leads(user_id uuid primary key references public.users(id) on delete cascade);
alter table public.operations_leads enable row level security;
revoke all on public.operations_leads from public,anon,authenticated;
create function public.is_operations_lead() returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select exists(select from public.operations_leads o join public.users u on u.id=o.user_id where u.auth_user_id=auth.uid() and u.active and u.role='project_leader')
$$;
revoke all on function public.is_operations_lead() from public,anon;
grant execute on function public.is_operations_lead() to authenticated;
-- A role change or deactivation cancels the special scope.
create function public.remove_ops_scope() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if not new.active or new.role<>'project_leader' or old.auth_user_id is distinct from new.auth_user_id then
 delete from public.operations_leads where user_id=new.id;
 end if; return new;
end $$;
create trigger remove_ops_scope after update of auth_user_id,role,active on public.users for each row execute function public.remove_ops_scope();
create policy ops_project_read on public.projects for select to authenticated using ((select public.is_operations_lead()));
create policy ops_project_create on public.projects for insert to authenticated with check ((select public.is_operations_lead()));
create policy ops_project_update on public.projects for update to authenticated using ((select public.is_operations_lead())) with check ((select public.is_operations_lead()));
create policy ops_task_read on public.tasks for select to authenticated using (project_id is not null and (select public.is_operations_lead()));
create policy ops_task_create on public.tasks for insert to authenticated with check (project_id is not null and (select public.is_operations_lead()));
create policy ops_task_update on public.tasks for update to authenticated using (project_id is not null and (select public.is_operations_lead())) with check (project_id is not null and (select public.is_operations_lead()));
create policy ops_members on public.project_members for all to authenticated using ((select public.is_operations_lead())) with check ((select public.is_operations_lead()));
create policy ops_phases on public.project_phases for all to authenticated using ((select public.is_operations_lead())) with check ((select public.is_operations_lead()));
create policy ops_revisions on public.revisions for select to authenticated using ((select public.is_operations_lead()));
create policy ops_teams on public.teams for select to authenticated using ((select public.is_operations_lead()));
create policy ops_directory on public.team_members for select to authenticated using ((select public.is_operations_lead()));
create policy ops_task_comments on public.task_comments for select to authenticated using ((select public.is_operations_lead()) and exists(select from public.tasks t where t.id=task_id and t.project_id is not null));
create policy ops_comment on public.task_comments for insert to authenticated with check ((select public.is_operations_lead()) and author_id=(select id from public.current_profile()) and exists(select from public.tasks t where t.id=task_id and t.project_id is not null));

create table public.project_quality(
 project_id uuid primary key references public.projects(id) on delete cascade,
 version integer not null default 0,
 stage text not null default 'brief' check(stage in ('brief','work','verify','release','released')),
 designer_id uuid references public.users(id) on delete set null,
 brief text, folder text, checks jsonb, history jsonb not null default '[]'
);
alter table public.project_quality enable row level security;
revoke all on public.project_quality from public,anon,authenticated;
grant select on public.project_quality to authenticated;
create policy quality_read on public.project_quality for select to authenticated using (
 (select public.is_operations_lead()) or (select public.is_admin()) or ((public.current_profile()).id=designer_id and public.can_access_project(project_id)) or exists(select from public.projects p where p.id=project_id and p.leader_id=(select id from public.current_profile()))
);
alter publication supabase_realtime add table public.project_quality;

create function public.qa_notify(pid uuid, action_name text, headline text) returns void language sql security definer set search_path=pg_catalog,public,pg_temp as $$
 insert into public.notifications(user_id,type,severity,title,body,entity_type,entity_id)
 select u.id,'qa_'||action_name,'information',headline,p.code||' · '||p.name,'project',p.id
 from public.projects p join public.users u on u.active and
 (u.role='admin' or (u.role='project_leader' and (u.id=p.leader_id or exists(select from public.operations_leads o where o.user_id=u.id))))
 where p.id=pid and (u.id is distinct from (public.current_profile()).id or (action_name in ('opened','due') and u.role='project_leader'))
$$;
revoke all on function public.qa_notify(uuid,text,text) from public,anon,authenticated;
create function public.qa_open() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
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
   then raise exception 'Complete the QA sheet and lead release before delivery'; end if;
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
create trigger qa_open after insert or update of status,leader_id,requirements,description on public.projects for each row execute function public.qa_open();

create function public.qa_remind() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if new.status not in ('closed','cancelled','completed','delivered') and
    ((new.status in ('in_review','waiting_client') and old.status is distinct from new.status)
     or (new.completion_percentage=100 and old.completion_percentage<100))
    and not exists(select from public.project_quality where project_id=new.id and stage='released')
 then perform public.qa_notify(new.id,'due','Complete pre-delivery QA');end if;
 return new;
end $$;
revoke all on function public.qa_remind() from public,anon,authenticated;
create trigger qa_remind after update of status,completion_percentage on public.projects for each row execute function public.qa_remind();
create function public.record_project_quality(pid uuid,expected integer,decision text,details jsonb)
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
 select coalesce(max((e->>'version')::int),0) into cycle from jsonb_array_elements(q.history)e where e->>'action' in ('return','reset','brief');
 if decision='brief' and q.stage='brief' then
  worker:=(details->>'designer')::uuid;
  if not exists(select from public.users u where id=worker and active and (id=me.id or id=p.leader_id or exists(select from public.project_members m where m.project_id=pid and m.user_id=u.id) or exists(select from public.tasks t where t.project_id=pid and t.assignee_id=u.id))) then raise exception 'Choose an active project designer';end if;
  q.designer_id:=worker;q.folder:=btrim(details->>'folder');q.brief:=btrim(details->>'brief');
  if coalesce(length(q.folder),0) not between 1 and 400 or coalesce(length(q.brief),0) not between 1 and 4000 then raise exception 'Folder and brief required';end if;
  q.stage:='work';title:='Project QA brief submitted';
  payload:=jsonb_build_object('designer',worker,'note',(select name from public.users where id=worker),'brief',q.brief,'folder',q.folder,'deadline',p.deadline,'title',p.name);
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
 update public.project_quality set version=q.version+1,stage=q.stage,brief=q.brief,folder=q.folder,designer_id=q.designer_id,checks=q.checks,
 history=q.history||jsonb_build_object('version',q.version+1,'actor',me.id,'name',me.name,'at',clock_timestamp(),'action',decision,'data',payload)
 where project_id=pid returning * into q;
 if title is not null then perform public.qa_notify(pid,decision,title);end if;
 return q;
end $$;
revoke all on function public.record_project_quality(uuid,integer,text,jsonb) from public,anon;
grant execute on function public.record_project_quality(uuid,integer,text,jsonb) to authenticated;
-- Changing project work after the preflight requires a fresh check.
create function public.qa_task_change() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare target uuid;
begin
 if tg_op='UPDATE' and row(new.status,new.title,new.description,new.assignee_id,new.project_id,new.completion_percentage) is not distinct from row(old.status,old.title,old.description,old.assignee_id,old.project_id,old.completion_percentage) then return new;end if;
 for target in select distinct id from unnest(array[case when tg_op<>'DELETE' then new.project_id end,case when tg_op<>'INSERT' then old.project_id end]) id where id is not null loop
 update public.project_quality set stage='work',checks=null,version=version+1,history=history||jsonb_build_object('action','return','name','Task update','version',version+1,'at',clock_timestamp(),'data',jsonb_build_object('note','Project work changed'))
 where project_id=target and stage in ('verify','release','released') and exists(select from public.projects p where p.id=target and p.status not in ('closed','completed','delivered','cancelled'));
 if found then perform public.qa_notify(target,'return','Task changed. Repeat pre-delivery QA');end if;
 end loop;return null;
end $$;
create trigger qa_task_change after insert or update or delete on public.tasks for each row execute function public.qa_task_change();
create or replace function public.guard_task_review() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id;
 manager boolean;
begin
 if auth.uid() is null then return new; end if;
 if me is null then raise exception 'Active account required'; end if;
 manager:= public.is_admin() or (public.is_operations_lead() and new.project_id is not null and new.assignee_id is distinct from me) or (exists(select from projects p where p.id=new.project_id and p.leader_id=me)
 and (public.current_profile()).role='project_leader' and new.assignee_id is distinct from me);
 if tg_op='UPDATE' and not public.is_admin() and old.project_id is distinct from new.project_id then
 raise exception 'Only admins can move tasks between projects'; end if;
 if new.project_id is null then return new; end if;
 if tg_op='UPDATE' and not manager and (new.due_at is distinct from old.due_at or new.created_by is distinct from old.created_by) then
 raise exception 'Only a reviewer can change assignment deadlines'; end if;
 if tg_op='UPDATE' and old.status='in_revision' and new.status='completed' then raise exception 'Resubmit before approval'; end if;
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
create or replace function public.review_project(pid uuid, expected_at timestamptz, decision text, feedback text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id; p projects%rowtype; rev revisions%rowtype; next_state text; next_number int;
begin
 select * into p from projects where id=pid for update;
 if not found or me is null or not (public.is_admin() or public.is_operations_lead() or (p.leader_id is not distinct from me and (public.current_profile()).role='project_leader')) then raise exception 'Project leader or admin required'; end if;
 if p.updated_at is distinct from expected_at then raise exception 'Project changed. Refresh and retry.'; end if;
 select * into rev from revisions where project_id=pid and state not in ('approved','closed','completed','cancelled') order by number desc limit 1 for update;
 if rev.id is null and p.status not in ('in_review','revisions','waiting_client') then raise exception 'No pending project review'; end if;
 if decision is null or decision not in ('approved','changes_requested','submitted') then raise exception 'Invalid decision'; end if;
 if decision='changes_requested' and nullif(btrim(feedback),'') is null then raise exception 'Describe the requested work'; end if;
 if rev.state='submitted' and rev.submitted_by=me and not public.is_admin() then raise exception 'An admin must review your submission'; end if;
 if decision='submitted' and not (coalesce(rev.state='changes_requested',false) or p.status='revisions') then raise exception 'This revision is already submitted'; end if;
 if decision='approved' and (rev.state='changes_requested' or (rev.id is null and p.status='revisions')) then raise exception 'Resubmit the revised work first'; end if;
 next_state:=case decision when 'approved' then 'in_progress' when 'submitted' then 'in_review' else 'revisions' end;
 if rev.id is null then
 select coalesce(max(number),0)+1 into next_number from revisions where project_id=pid;
 insert into revisions(project_id,number) values(pid,next_number) returning * into rev;
 end if;
 update revisions set state=decision, notes=case when nullif(btrim(feedback),'') is null then notes else concat_ws(E'\n',notes,case when decision='submitted' then 'Update: ' else 'Feedback: ' end||btrim(feedback)) end,
 submitted_by=case when decision='submitted' then me else submitted_by end,
 submitted_at=case when decision='submitted' then now() else submitted_at end,
 reviewed_by=case when decision<>'submitted' then me end, reviewed_at=case when decision<>'submitted' then now() end,
 review_outcome=case when decision<>'submitted' then decision end, updated_at=now() where id=rev.id;
 if decision='approved' and exists(select from revisions where project_id=pid and state not in ('approved','closed','completed','cancelled')) then next_state:='revisions'; end if;
 update projects set status=next_state,updated_at=now() where id=pid;
 insert into notifications(user_id,type,title,body,entity_type,entity_id,severity)
 select u.id,'project_'||decision,'Project revision '||replace(decision,'_',' '),p.name||coalesce(' — '||nullif(btrim(feedback),''),''),'project',pid,'information'::public.alert_level
 from users u where u.active and u.id<>me and (u.role='admin' or exists(select from public.operations_leads o where o.user_id=u.id) or u.id=p.leader_id or exists(select from project_members m where m.project_id=pid and m.user_id=u.id) or exists(select from tasks t where t.project_id=pid and t.assignee_id=u.id));
end $$;
create or replace function public.review_task(tid uuid,expected_at timestamptz,decision text,feedback text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id; t public.tasks%rowtype;
begin
 if me is null or auth.uid() is null then raise exception 'Active sign-in required'; end if;
 if decision is null or decision not in ('submitted','approved','changes_requested') or length(feedback)>1000 then raise exception 'Invalid review'; end if;
 select * into t from public.tasks a where a.id=tid and a.project_id is not null
 and ((decision='submitted' and a.assignee_id=me) or (decision<>'submitted' and
 (public.is_admin() or (public.is_operations_lead() and a.assignee_id is distinct from me) or ((public.current_profile()).role='project_leader' and a.assignee_id is distinct from me and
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
create or replace function public.notify_task_review() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id; lead_id uuid;
begin
 if new.project_id is null or (tg_op='UPDATE' and new.status=old.status) then return new; end if;
 select leader_id into lead_id from projects where id=new.project_id;
 if new.status in ('in_review','in_revision','completed') and me is not null then
 insert into task_comments(task_id,author_id,body) values(new.id,me,json_build_object('type','review_decision','notes',
 case new.status when 'in_review' then concat_ws(' — ','Submitted for review',nullif(new.submission_note,'')) when 'completed' then 'Task approved' else 'Changes requested: '||new.review_note end,
 'completionPct',new.completion_percentage,'hoursSpent',0)::text);
 end if;
 if new.status='in_review' then
 insert into notifications(user_id,type,title,body,entity_type,entity_id,severity)
 select id,'task_review','Task ready for review',new.title,'task',new.id,'information'::public.alert_level from users
 where active and id is distinct from me and (role='admin' or exists(select from public.operations_leads o where o.user_id=users.id) or (id=lead_id and role='project_leader'));
 elsif new.status in ('completed','in_revision') and new.assignee_id is not null and new.assignee_id is distinct from me then
 insert into notifications(user_id,type,title,body,entity_type,entity_id,severity)
 values(new.assignee_id,'task_'||new.status,case when new.status='completed' then 'Task approved' else 'Changes requested' end,
 new.title||case when new.status='in_revision' then ' — '||new.review_note else '' end,'task',new.id,'information'::public.alert_level);
 end if;
 return new;
end $$;
notify pgrst, 'reload schema';
commit;
select 'Quality workflow ready' as result;
