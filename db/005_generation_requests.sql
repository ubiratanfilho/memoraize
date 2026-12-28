-- A confirmation applies only to the generation version seen by the learner.
ALTER TABLE sources
    ADD COLUMN generation_id uuid,
    ADD COLUMN generation_error text;
