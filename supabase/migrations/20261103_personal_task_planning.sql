ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS reminder_at timestamptz,
    ADD COLUMN IF NOT EXISTS my_tasks_bucket text,
    ADD COLUMN IF NOT EXISTS my_tasks_position integer NOT NULL DEFAULT 0;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'tasks_my_tasks_bucket_check'
          AND conrelid = 'public.tasks'::regclass
    ) THEN
        ALTER TABLE public.tasks
            ADD CONSTRAINT tasks_my_tasks_bucket_check
            CHECK (my_tasks_bucket IN ('today', 'upcoming', 'later'));
    END IF;
END $$;
