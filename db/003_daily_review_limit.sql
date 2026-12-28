ALTER TABLE members
    ADD COLUMN review_limit smallint NOT NULL DEFAULT 5
    CHECK (review_limit BETWEEN 1 AND 200);
