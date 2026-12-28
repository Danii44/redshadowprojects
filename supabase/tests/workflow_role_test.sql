-- FULL WORKFLOW TEST AS REAL ROLES – saves NOTHING.
-- Run in Supabase → SQL Editor (paste ALL of it, click Run).
-- It acts as Ahmad Shujaat (team lead) and Nouman (team member) like they would in the portal.
-- At the end it shows "ERROR: TEST RESULTS ..." ON PURPOSE: the error undoes every change.
-- Copy that whole message back to Claude.

do $$
declare
  lead public.users%rowtype; mem public.users%rowtype;
  pid uuid; t_mem uuid; t_lead uuid; t_fix uuid; upd timestamptz; st text;
  q public.project_quality%rowtype;
  res text := '';
  lead_claims text; mem_claims text;
begin
  select * into lead from public.users where name = 'Ahmad Shujaat' and active limit 1;
  select * into mem  from public.users where name = 'Nouman' and active limit 1;
  if lead.id is null or mem.id is null then raise exception 'Test users not found'; end if;
  lead_claims := json_build_object('sub', lead.auth_user_id::text, 'role', 'authenticated')::text;
  mem_claims  := json_build_object('sub', mem.auth_user_id::text,  'role', 'authenticated')::text;

  -- 0. Admin creates the project (like the order setup)
  insert into public.projects(code, name, status, leader_id, deadline, type, priority)
  values ('ZZ-TEST-WF', 'ZZ SQL TEST – rolled back', 'in_progress', lead.id, current_date + 10, 'DFM', 'normal')
  returning id into pid;
  insert into public.project_members(project_id, user_id) values (pid, mem.id);
  res := res || E'\nOK      0 Admin creates project + adds member';

  -- ===== act as LEAD =====
  perform set_config('request.jwt.claims', lead_claims, true);
  perform set_config('request.jwt.claim.sub', lead.auth_user_id::text, true);
  set local role authenticated;

  -- 1. Lead creates tasks
  begin
    insert into public.tasks(project_id, title, assignee_id, status, due_at, priority, created_by)
    values (pid, 'TEST member task', mem.id, 'open', now() + interval '3 days', 'normal', lead.id) returning id into t_mem;
    insert into public.tasks(project_id, title, assignee_id, status, due_at, priority, created_by)
    values (pid, 'TEST lead own task', lead.id, 'open', now() + interval '3 days', 'normal', lead.id) returning id into t_lead;
    insert into public.tasks(project_id, title, assignee_id, status, due_at, priority, created_by)
    values (pid, 'TEST member task 2 (changes)', mem.id, 'open', now() + interval '3 days', 'normal', lead.id) returning id into t_fix;
    res := res || E'\nOK      1 Lead creates 3 tasks';
  exception when others then res := res || E'\nFAILED  1 Lead creates 3 tasks – ' || sqlerrm; end;

  -- ===== act as MEMBER =====
  reset role;
  perform set_config('request.jwt.claims', mem_claims, true);
  perform set_config('request.jwt.claim.sub', mem.auth_user_id::text, true);
  set local role authenticated;

  -- 2. Member: start checklist + attendance check-in
  begin
    perform public.submit_kickoff(pid, (select jsonb_agg(jsonb_build_object('answer','Yes','note','')) from generate_series(1,7)), '');
    res := res || E'\nOK      2 Member fills start checklist';
  exception when others then res := res || E'\nFAILED  2 Member fills start checklist – ' || sqlerrm; end;
  begin
    perform public.attendance_check_in(current_date, 'home', '', 'Asia/Karachi', 'SQL test');
    res := res || E'\nOK      2b Member checks in (home)';
  exception when others then res := res || E'\nFAILED  2b Member checks in (home) – ' || sqlerrm; end;

  -- 3. Member works + sends tasks for review
  -- (same RPC the portal's "Log progress / Send for review" button uses)
  begin
    select updated_at into upd from public.tasks where id = t_mem;
    perform public.log_task_progress(t_mem, 100, 2, 'SQL test: done', '', true, upd);
    select updated_at into upd from public.tasks where id = t_fix;
    perform public.log_task_progress(t_fix, 100, 1, 'SQL test: done 2', '', true, upd);
    select string_agg(status, ',' order by title) into st from public.tasks where id in (t_mem, t_fix);
    res := res || E'\n' || case when st = 'in_review,in_review' then 'OK    ' else 'FAILED' end
               || '  3 Member sends 2 tasks for review (status: ' || coalesce(st,'?') || ')';
  exception when others then res := res || E'\nFAILED  3 Member sends 2 tasks for review – ' || sqlerrm; end;
  begin
    update public.tasks set status = 'completed' where id = t_mem;
    select status into st from public.tasks where id = t_mem;
    res := res || E'\n' || case when st = 'in_review' then 'OK    ' else 'FAILED' end
               || '  3b Member cannot complete own task without review (status stays: ' || coalesce(st,'?') || ')';
  exception when others then res := res || E'\nOK      3b Member blocked from self-complete (' || sqlerrm || ')'; end;

  -- ===== act as LEAD =====
  reset role;
  perform set_config('request.jwt.claims', lead_claims, true);
  perform set_config('request.jwt.claim.sub', lead.auth_user_id::text, true);
  set local role authenticated;

  -- 4. Lead reviews
  begin
    select updated_at into upd from public.tasks where id = t_mem;
    perform public.review_task(t_mem, upd, 'approved', '');
    res := res || E'\nOK      4 Lead approves member task';
  exception when others then res := res || E'\nFAILED  4 Lead approves member task – ' || sqlerrm; end;
  begin
    select updated_at into upd from public.tasks where id = t_fix;
    perform public.review_task(t_fix, upd, 'changes_requested', 'test: please fix');
    res := res || E'\nOK      4b Lead requests changes';
  exception when others then res := res || E'\nFAILED  4b Lead requests changes – ' || sqlerrm; end;
  begin
    update public.tasks set status = 'completed', completion_percentage = 100 where id = t_fix;
    res := res || E'\nOK      4c Lead "Mark completed" on Changes requested';
  exception when others then res := res || E'\nFAILED  4c Lead "Mark completed" on Changes requested – ' || sqlerrm; end;
  begin
    update public.tasks set status = 'completed', completion_percentage = 100 where id = t_lead;
    res := res || E'\nOK      4d Lead completes OWN task directly';
  exception when others then res := res || E'\nFAILED  4d Lead completes OWN task directly – ' || sqlerrm; end;
  begin
    update public.tasks set status = 'in_progress' where id = t_lead;
    update public.tasks set status = 'in_review' where id = t_lead;
    select updated_at into upd from public.tasks where id = t_lead;
    perform public.review_task(t_lead, upd, 'approved', '');
    res := res || E'\nOK      4e Lead approves OWN task from In Review';
  exception when others then res := res || E'\nFAILED  4e Lead approves OWN task from In Review – ' || sqlerrm; end;

  -- 5. Milestones (lead plans 2)
  begin
    perform public.save_project_milestones(pid, jsonb_build_array(
      jsonb_build_object('seq',1,'title','Concept','due_date',(current_date+5)::text,'status','in_progress'),
      jsonb_build_object('seq',2,'title','Final','due_date',(current_date+10)::text,'status','not_started')));
    res := res || E'\nOK      5 Lead saves 2 milestones';
  exception when others then res := res || E'\nFAILED  5 Lead saves 2 milestones – ' || sqlerrm; end;

  -- 6–8. QA release + milestone delivery
  begin
    select * into q from public.project_quality where project_id = pid;
    perform public.submit_qa_release(pid, coalesce(q.version, 0), mem.id,
      (select jsonb_agg(jsonb_build_object('answer','Yes','note','')) from generate_series(1,6)), 'SQL test release');
    res := res || E'\nOK      6 Lead releases QA (delivery checklist)';
  exception when others then res := res || E'\nFAILED  6 Lead releases QA – ' || sqlerrm; end;
  begin
    perform public.deliver_milestone(pid, 1);
    select status into st from public.projects where id = pid;
    res := res || E'\n' || case when st = 'in_progress' then 'OK    ' else 'FAILED' end
               || '  7 Lead delivers milestone 1 → project stays in progress (status: ' || coalesce(st,'?') || ')';
  exception when others then res := res || E'\nFAILED  7 Lead delivers milestone 1 – ' || sqlerrm; end;
  begin
    select * into q from public.project_quality where project_id = pid;
    perform public.submit_qa_release(pid, q.version, mem.id,
      (select jsonb_agg(jsonb_build_object('answer','Yes','note','')) from generate_series(1,6)), 'SQL test release 2');
    perform public.deliver_milestone(pid, 2);
    select status into st from public.projects where id = pid;
    res := res || E'\n' || case when st = 'delivered' then 'OK    ' else 'FAILED' end
               || '  8 Lead releases + delivers final milestone → Delivered (status: ' || coalesce(st,'?') || ')';
  exception when others then res := res || E'\nFAILED  8 Lead final milestone delivery – ' || sqlerrm; end;

  -- ===== act as MEMBER =====
  reset role;
  perform set_config('request.jwt.claims', mem_claims, true);
  perform set_config('request.jwt.claim.sub', mem.auth_user_id::text, true);
  set local role authenticated;

  -- 9. Member checks out with daily report + login log
  begin
    perform public.attendance_check_out(current_date, 'SQL test: worked on test task', '', 'more tests');
    res := res || E'\nOK      9 Member checks out + daily report';
  exception when others then res := res || E'\nFAILED  9 Member checks out + daily report – ' || sqlerrm; end;
  begin
    perform public.log_portal_login('Asia/Karachi', 'SQL test');
    res := res || E'\nOK      9b Login log';
  exception when others then res := res || E'\nFAILED  9b Login log – ' || sqlerrm; end;

  reset role;
  -- Undo everything and show the results
  raise exception E'TEST RESULTS (this error is on purpose – nothing was saved):%', res;
end $$;
