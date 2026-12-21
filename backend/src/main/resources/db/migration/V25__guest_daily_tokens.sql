ALTER TABLE guide_settings
    ADD COLUMN guest_daily_tokens INT NOT NULL DEFAULT 20000,
    ADD CONSTRAINT chk_guest_tokens CHECK (guest_daily_tokens BETWEEN 0 AND 100000000);
