CREATE TABLE agent_permissions (
    member_id BIGINT PRIMARY KEY,
    revision BIGINT NOT NULL,
    passport_revision BIGINT NOT NULL,
    max_level TINYINT NOT NULL,
    allowed_fields JSON NOT NULL,
    shared_with BIGINT NULL,
    updated_at BIGINT NOT NULL,
    FOREIGN KEY (member_id) REFERENCES cultural_profiles(member_id) ON DELETE CASCADE,
    FOREIGN KEY (shared_with) REFERENCES member_account(id) ON DELETE SET NULL,
    CHECK (max_level BETWEEN 0 AND 4),
    CHECK (revision > 0)
);
