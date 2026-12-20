ALTER TABLE agent_permissions
    ADD COLUMN matching_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD INDEX ix_matching (matching_enabled, max_level);
