CREATE TABLE guide_memory_consent (
    member_id BIGINT PRIMARY KEY,
    enabled BOOLEAN NOT NULL,
    epoch BIGINT NOT NULL,
    changed_at BIGINT NOT NULL,
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE
);
CREATE TABLE guide_interest (
    member_id BIGINT NOT NULL,
    topic VARCHAR(48) NOT NULL,
    strength INT NOT NULL,
    evidence VARCHAR(16) NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (member_id, topic),
    FOREIGN KEY (member_id) REFERENCES guide_memory_consent(member_id) ON DELETE CASCADE
);
