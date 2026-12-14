ALTER TABLE community_post
    ADD COLUMN images_json JSON,
    ADD COLUMN ip_region VARCHAR(60);

CREATE TABLE community_media_owner (
    member_id BIGINT NOT NULL,
    path VARCHAR(250) NOT NULL,
    PRIMARY KEY (member_id, path),
    FOREIGN KEY (member_id) REFERENCES member_account (id) ON DELETE CASCADE
);

CREATE TABLE community_post_media (
    post_id VARCHAR(96) NOT NULL,
    path VARCHAR(250) NOT NULL,
    PRIMARY KEY (post_id, path),
    INDEX (path),
    FOREIGN KEY (post_id) REFERENCES community_post (id) ON DELETE CASCADE
);

CREATE TABLE post_like (
    content_type VARCHAR(10) NOT NULL,
    content_id VARCHAR(96) NOT NULL,
    member_id BIGINT NOT NULL,
    PRIMARY KEY (content_type, content_id, member_id),
    FOREIGN KEY (member_id) REFERENCES member_account (id) ON DELETE CASCADE
);

CREATE TABLE post_comment (
    seq BIGINT AUTO_INCREMENT PRIMARY KEY,
    content_type VARCHAR(10) NOT NULL,
    content_id VARCHAR(96) NOT NULL,
    member_id BIGINT NOT NULL,
    request_id CHAR(36) CHARACTER SET ascii NOT NULL,
    body VARCHAR(1500) NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE (content_type, content_id, member_id, request_id),
    INDEX (content_type, content_id, seq),
    FOREIGN KEY (member_id) REFERENCES member_account (id) ON DELETE CASCADE
);

CREATE TABLE post_text_card (
    content_type VARCHAR(10) NOT NULL,
    content_id VARCHAR(96) NOT NULL,
    revision VARCHAR(48) NOT NULL,
    title VARCHAR(200) NOT NULL,
    body TEXT NOT NULL,
    due_at BIGINT,
    attempts INT NOT NULL DEFAULT 0,
    result_json JSON,
    PRIMARY KEY (content_type, content_id),
    INDEX (due_at)
);
