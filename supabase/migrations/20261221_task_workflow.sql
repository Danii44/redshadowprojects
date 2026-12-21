-- Follow-up for legacy workspaces where assignees can read but cannot lock task rows.
-- No table grants, policy changes, or updates to existing rows.
begin;
set local lock_timeout='4s';
create or replace function public.log_task_progress(tid uuid, pct integer, hours numeric, details text, obstacle text, submit_review boolean, expected_at timestamptz)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare t tasks%rowtype; me uuid:=(public.current_profile()).id; target text;
begin
 if me is null or auth.uid() is null or pct is null or hours is null or submit_review is null then raise exception 'Signed-in assignee and progress required'; end if;
 select * into t from public.tasks where id=tid and assignee_id=me for update;
 if not found or me is null or t.assignee_id is distinct from me or t.updated_at is distinct from expected_at then raise exception 'Task changed. Refresh before logging progress.'; end if;
 if t.status in ('completed','closed','cancelled','in_review') or pct not between 0 and 100 or hours not between 0 and 24 then raise exception 'Check task status, hours and percentage'; end if;
 target:=case when t.project_id is null and pct=100 then 'completed'
 when t.project_id is not null and (submit_review or pct=100) then 'in_review'
 when t.status='in_revision' then 'in_revision' else 'in_progress' end;
 update public.tasks set status=target,submission_note=case when target='in_review' then left(details,1000) else submission_note end,completion_percentage=pct,blocked_reason=nullif(obstacle,''),blocked_at=case when obstacle<>'' then coalesce(blocked_at,now()) end,updated_at=now() where id=tid;
 if not found then raise exception 'Task update denied'; end if;
 insert into public.daily_updates(user_id,project_id,summary,blockers,next_steps,update_date) values(me,t.project_id,details,nullif(obstacle,''),'Completion: '||pct||'%, Hours: '||hours||'h',current_date);
 insert into public.task_comments(task_id,author_id,body) values(tid,me,json_build_object('type','daily_progress','notes',details,'completionPct',pct,'hoursSpent',hours,'blocker',nullif(obstacle,''))::text);
end $$;
revoke execute on function public.log_task_progress(uuid,integer,numeric,text,text,boolean,timestamptz) from public,anon;
grant execute on function public.log_task_progress(uuid,integer,numeric,text,text,boolean,timestamptz) to authenticated;
create or replace function public.review_task(tid uuid,expected_at timestamptz,decision text,feedback text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me uuid := (public.current_profile()).id; t public.tasks%rowtype;
begin
 if me is null or auth.uid() is null then raise exception 'Active sign-in required'; end if;
 if decision is null or decision not in ('submitted','approved','changes_requested') or length(feedback)>1000 then raise exception 'Invalid review'; end if;
 select * into t from public.tasks a where a.id=tid and a.project_id is not null
 and ((decision='submitted' and a.assignee_id=me) or (decision<>'submitted' and
 (public.is_admin() or ((public.current_profile()).role='project_leader' and a.assignee_id is distinct from me and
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
revoke all on function public.review_task(uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.review_task(uuid,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
select 'Task workflow ready' as result;
