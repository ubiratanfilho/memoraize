-- A committed lease lets the manual and scheduled paths share one paid generation.
ALTER TABLE sources ADD COLUMN generation_started_at timestamptz;
