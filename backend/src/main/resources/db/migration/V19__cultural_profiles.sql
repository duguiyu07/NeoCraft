CREATE TABLE cultural_profiles (
    member_id BIGINT PRIMARY KEY,
    revision BIGINT NOT NULL,
    preferences JSON NOT NULL,
    updated_at BIGINT NOT NULL,
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE,
    CHECK (revision > 0)
);
