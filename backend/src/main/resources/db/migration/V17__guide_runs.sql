CREATE TABLE guide_run (
    id CHAR(36) PRIMARY KEY,
    member_id BIGINT NOT NULL,
    skill VARCHAR(40) NOT NULL,
    attempt CHAR(36) NOT NULL,
    status VARCHAR(24) NOT NULL,
    summary VARCHAR(256) NOT NULL,
    detail JSON,
    updated_at BIGINT NOT NULL,
    INDEX by_member (member_id, updated_at),
    INDEX by_age (updated_at),
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE
);
