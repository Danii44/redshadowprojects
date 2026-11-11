-- Migration: Automatically transition tasks and parent projects from 'open' to 'in_progress' upon task assignment
-- Date: 2026-11-10

CREATE OR REPLACE FUNCTION public.auto_advance_status_on_task_assign()
RETURNS trigger AS $$
BEGIN
    -- If a task has an assignee and is currently 'open' (case-insensitive), advance it to 'in_progress'
    IF NEW.assignee_id IS NOT NULL AND lower(COALESCE(NEW.status, 'open')) = 'open' THEN
        NEW.status := 'in_progress';
    END IF;

    -- If the task belongs to a project, advance the parent project from 'open' to 'in_progress'
    IF NEW.assignee_id IS NOT NULL AND NEW.project_id IS NOT NULL THEN
        UPDATE public.projects
        SET status = 'in_progress',
            updated_at = now()
        WHERE id = NEW.project_id
          AND lower(COALESCE(status, 'open')) = 'open';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_task_assignment_status ON public.tasks;
CREATE TRIGGER trg_task_assignment_status
BEFORE INSERT OR UPDATE OF assignee_id, status ON public.tasks
FOR EACH ROW
EXECUTE FUNCTION public.auto_advance_status_on_task_assign();

