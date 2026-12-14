ALTER TABLE member_group
    ADD COLUMN daily_tokens INT NOT NULL DEFAULT 20000,
    ADD CONSTRAINT chk_member_group_tokens CHECK (daily_tokens BETWEEN 0 AND 100000000);
