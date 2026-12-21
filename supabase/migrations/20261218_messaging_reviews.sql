-- Local migration. Apply once after reviewing the role matrix.
begin;
set local lock_timeout='4s';
-- A full project review has no phase. Preserve all existing phase links.
alter table public.revisions alter column phase_id drop not null;
create table public.direct_messages (
 id uuid primary key default gen_random_uuid(),
 sender_id uuid not null default (public.current_profile()).id references public.users(id),
 recipient_id uuid not null references public.users(id),
 body text not null check (length(btrim(body)) between 1 and 4000),
 created_at timestamptz not null default clock_timestamp(),
 read_at timestamptz,
 check(sender_id <> recipient_id)
);
create index direct_inbox on public.direct_messages(recipient_id,sender_id,created_at desc);
create index direct_outbox on public.direct_messages(sender_id,recipient_id,created_at desc);
alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from public, anon, authenticated;
grant select, insert(recipient_id,body) on public.direct_messages to authenticated;
create policy dm_participants on public.direct_messages for select to authenticated
 using ((select id from public.current_profile()) in (sender_id,recipient_id));
create policy dm_send on public.direct_messages for insert to authenticated
 with check (sender_id=(select id from public.current_profile()) and
 exists(select 1 from public.users u where u.id=recipient_id and u.active));

-- Only names are needed in the directory. Never put message content in push alerts.
create function public.message_inbox()
returns table(peer uuid, name text, latest text, sent_at timestamptz, unread bigint)
language sql stable security invoker set search_path=public as $$
 with me as (select id from public.current_profile()), threads as (
 select case when d.sender_id=me.id then d.recipient_id else d.sender_id end other,
 d.body,d.created_at,d.id,d.recipient_id=me.id and d.read_at is null pending
 from public.direct_messages d cross join me where me.id in (d.sender_id,d.recipient_id)
 ), recent as (
 select distinct on (other) other,body,created_at,count(*) filter(where pending) over(partition by other) total
 from threads order by other,created_at desc,id desc
 )
 select u.id,u.name::text,left(r.body,100),r.created_at,coalesce(r.total,0)
 from public.users u cross join me left join recent r on r.other=u.id
 where u.active and u.id<>me.id order by r.created_at desc nulls last,u.name;
$$;
create function public.notify_direct_message() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into notifications(user_id,type,title,body,entity_type,entity_id,severity)
 values(new.recipient_id,'direct_message','New message', (select name from users where id=new.sender_id),'message',new.sender_id,'information'::public.alert_level);
 return new;
end $$;
create trigger dm_alert after insert on public.direct_messages for each row execute function public.notify_direct_message();
create function public.read_conversation(peer uuid, through_time timestamptz) returns void
language plpgsql security definer set search_path=public as $$
declare me uuid := (public.current_profile()).id;
begin
 update direct_messages set read_at=now() where sender_id=peer and recipient_id=me and created_at<=through_time and read_at is null;
 if not exists(select from direct_messages where sender_id=peer and recipient_id=me and read_at is null) then
 update notifications set read_at=now() where user_id=me and entity_type='message' and entity_id=peer and read_at is null;
 end if;
end $$;
-- Subscribe only to RLS-protected workspace tables. Do not publish auth or account data.
do $$
declare rel text;
begin
 foreach rel in array array['direct_messages','projects','tasks','notifications','revisions','project_members','project_phases','teams','team_members'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=rel)
     and exists(select 1 from pg_class where oid=to_regclass('public.'||rel) and relrowsecurity) then
     execute format('alter publication supabase_realtime add table public.%I',rel);
   end if;
 end loop;
end $$;
revoke update on public.notifications from authenticated;
grant update(read_at) on public.notifications to authenticated;

-- Only project leads and admins decide project work. Personal tasks stay independent.
alter table public.tasks add column if not exists review_note text;
alter table public.tasks add column if not exists submission_note text check(length(submission_note)<=1000);
create function public.guard_task_review() returns trigger language plpgsql security definer set search_path=public as $$
declare me uuid := (public.current_profile()).id;
 manager boolean;
begin
 if auth.uid() is null then return new; end if;
 if me is null then raise exception 'Active account required'; end if;
 manager:= public.is_admin() or (exists(select from projects p where p.id=new.project_id and p.leader_id=me)
 and (public.current_profile()).role='project_leader' and new.assignee_id is distinct from me);
 if tg_op='UPDATE' and not public.is_admin() and old.project_id is distinct from new.project_id then
 raise exception 'Only admins can move tasks between projects'; end if;
 if new.project_id is null then return new; end if;
 if tg_op='UPDATE' and not manager and (new.due_at is distinct from old.due_at or new.created_by is distinct from old.created_by) then
 raise exception 'Only a reviewer can change assignment deadlines'; end if;
 if tg_op='UPDATE' and old.status='in_revision' and new.status='completed' then raise exception 'Resubmit before approval'; end if;
 if tg_op='INSERT' and not public.can_access_project(new.project_id) then raise exception 'Project access required'; end if;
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
create trigger task_review_guard before insert or update on public.tasks for each row execute function public.guard_task_review();
create function public.notify_task_review() returns trigger language plpgsql security definer set search_path=public as $$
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
 where active and id is distinct from me and (role='admin' or (id=lead_id and role='project_leader'));
 elsif new.status in ('completed','in_revision') and new.assignee_id is not null and new.assignee_id is distinct from me then
 insert into notifications(user_id,type,title,body,entity_type,entity_id,severity)
 values(new.assignee_id,'task_'||new.status,case when new.status='completed' then 'Task approved' else 'Changes requested' end,
 new.title||case when new.status='in_revision' then ' — '||new.review_note else '' end,'task',new.id,'information'::public.alert_level);
 end if;
 return new;
end $$;
create trigger task_review_alert after insert or update of status on public.tasks for each row execute function public.notify_task_review();

-- Lock the parent, check the version shown to the reviewer and write history together.
create function public.review_project(pid uuid, expected_at timestamptz, decision text, feedback text)
returns void language plpgsql security definer set search_path=public as $$
declare me uuid := (public.current_profile()).id; p projects%rowtype; rev revisions%rowtype; next_state text; next_number int;
begin
 select * into p from projects where id=pid for update;
 if not found or me is null or not (public.is_admin() or (p.leader_id is not distinct from me and (public.current_profile()).role='project_leader')) then raise exception 'Project leader or admin required'; end if;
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
 from users u where u.active and u.id<>me and (u.role='admin' or u.id=p.leader_id or exists(select from project_members m where m.project_id=pid and m.user_id=u.id) or exists(select from tasks t where t.project_id=pid and t.assignee_id=u.id));
end $$;
revoke execute on function public.message_inbox(),public.read_conversation(uuid,timestamptz),public.review_project(uuid,timestamptz,text,text) from public,anon;
grant execute on function public.message_inbox(),public.read_conversation(uuid,timestamptz),public.review_project(uuid,timestamptz,text,text) to authenticated;
create function public.log_task_progress(tid uuid, pct integer, hours numeric, details text, obstacle text, submit_review boolean, expected_at timestamptz)
returns void language plpgsql security invoker set search_path=public as $$
declare t tasks%rowtype; me uuid:=(public.current_profile()).id; target text;
begin
 select * into t from tasks where id=tid for update;
 if not found or me is null or t.assignee_id is distinct from me or t.updated_at is distinct from expected_at then raise exception 'Task changed. Refresh before logging progress.'; end if;
 if t.status in ('completed','closed','cancelled','in_review') or pct not between 0 and 100 or hours not between 0 and 24 then raise exception 'Check task status, hours and percentage'; end if;
 target:=case when t.project_id is null and pct=100 then 'completed'
 when t.project_id is not null and (submit_review or pct=100) then 'in_review'
 when t.status='in_revision' then 'in_revision' else 'in_progress' end;
 update tasks set status=target,submission_note=case when target='in_review' then left(details,1000) else submission_note end,completion_percentage=pct,blocked_reason=nullif(obstacle,''),blocked_at=case when obstacle<>'' then coalesce(blocked_at,now()) end,updated_at=now() where id=tid;
 if not found then raise exception 'Task update denied'; end if;
 insert into daily_updates(user_id,project_id,summary,blockers,next_steps,update_date) values(me,t.project_id,details,nullif(obstacle,''),'Completion: '||pct||'%, Hours: '||hours||'h',current_date);
 insert into task_comments(task_id,author_id,body) values(tid,me,json_build_object('type','daily_progress','notes',details,'completionPct',pct,'hoursSpent',hours,'blocker',nullif(obstacle,''))::text);
end $$;
revoke execute on function public.log_task_progress(uuid,integer,numeric,text,text,boolean,timestamptz) from public,anon;
grant execute on function public.log_task_progress(uuid,integer,numeric,text,text,boolean,timestamptz) to authenticated;
commit;
