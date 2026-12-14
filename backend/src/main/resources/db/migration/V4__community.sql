CREATE TABLE member_account (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(30) NOT NULL,
    username_key VARCHAR(90) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL UNIQUE,
    password_hash VARCHAR(180) CHARACTER SET ascii NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE member_session (
    token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    member_id BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    INDEX (expires_at),
    FOREIGN KEY (member_id) REFERENCES member_account (id) ON DELETE CASCADE
);

CREATE TABLE community_post (
    seq BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    id VARCHAR(96) NOT NULL UNIQUE,
    author_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    summary TEXT NOT NULL,
    markdown MEDIUMTEXT NOT NULL,
    tags_json JSON NOT NULL,
    location_json JSON,
    published_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    withdrawn_at BIGINT,
    revision INT NOT NULL DEFAULT 1,
    INDEX (withdrawn_at, seq),
    INDEX (author_id, seq),
    FOREIGN KEY (author_id) REFERENCES member_account (id)
);
