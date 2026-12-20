CREATE TABLE guide_conversation (
    id CHAR(36) PRIMARY KEY,
    member_id BIGINT NOT NULL,
    title VARCHAR(120) NOT NULL,
    skill VARCHAR(24) NOT NULL,
    parent_id CHAR(36),
    updated_at BIGINT NOT NULL,
    INDEX by_member (member_id, updated_at, id),
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE,
    FOREIGN KEY (parent_id) REFERENCES guide_conversation(id) ON DELETE SET NULL
);

-- One row per request keeps the question and its single accepted reply atomic.
CREATE TABLE guide_exchange (
    seq BIGINT AUTO_INCREMENT PRIMARY KEY,
    conversation_id CHAR(36) NOT NULL,
    request_id CHAR(36) NOT NULL UNIQUE,
    question VARCHAR(1100) NOT NULL,
    refs JSON NOT NULL,
    answer JSON,
    started_at BIGINT NOT NULL,
    INDEX by_conversation (conversation_id, seq),
    FOREIGN KEY (conversation_id) REFERENCES guide_conversation(id) ON DELETE CASCADE
);

CREATE TABLE guide_post_visit (
    member_id BIGINT NOT NULL,
    post_id VARCHAR(96) NOT NULL,
    viewed_at BIGINT NOT NULL,
    PRIMARY KEY (member_id, post_id),
    INDEX by_member (member_id, viewed_at, post_id),
    INDEX by_age (viewed_at),
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE
);

ALTER TABLE guide_run ADD COLUMN pending_detail JSON;
