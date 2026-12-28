-- Apply now (Danish, 28 Dec 2026). Safe to run again.
-- Team leads were still "denied" when approving their own task or completing a task
-- that has "changes requested": the live database still had the old review_task /
-- guard_task_review. This file contains ONLY those two functions (same as in
-- 20261225_milestones_kickoff.sql). No data is changed.
begin;
set local lock_timeout='5s';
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
select 'Team leads can complete tasks' as result;
