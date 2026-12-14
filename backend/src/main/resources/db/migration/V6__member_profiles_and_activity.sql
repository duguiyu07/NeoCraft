CREATE TABLE member_profile (
    member_id BIGINT PRIMARY KEY,
    nickname VARCHAR(60),
    bio VARCHAR(500),
    avatar_path VARCHAR(250),
    email VARCHAR(254),
    phone VARCHAR(40),
    gender VARCHAR(40),
    country VARCHAR(80),
    region VARCHAR(100),
    address VARCHAR(300),
    public_likes BOOLEAN NOT NULL DEFAULT TRUE,
    public_bookmarks BOOLEAN NOT NULL DEFAULT TRUE,
    INDEX (avatar_path),
    FOREIGN KEY (member_id) REFERENCES member_account (id) ON DELETE CASCADE
);

CREATE TABLE member_follow (
    follower_id BIGINT NOT NULL,
    followed_id BIGINT NOT NULL,
    PRIMARY KEY (follower_id, followed_id),
    INDEX (followed_id, follower_id),
    FOREIGN KEY (follower_id) REFERENCES member_account (id) ON DELETE CASCADE,
    FOREIGN KEY (followed_id) REFERENCES member_account (id) ON DELETE CASCADE
);

CREATE TABLE post_bookmark (
    content_type VARCHAR(10) NOT NULL,
    content_id VARCHAR(96) NOT NULL,
    member_id BIGINT NOT NULL,
    saved_at BIGINT NOT NULL,
    PRIMARY KEY (content_type, content_id, member_id),
    INDEX (member_id, saved_at, content_type, content_id),
    FOREIGN KEY (member_id) REFERENCES member_account (id) ON DELETE CASCADE
);

ALTER TABLE post_like ADD COLUMN liked_at BIGINT,
    ADD INDEX (member_id, liked_at, content_type, content_id);

ALTER TABLE community_post ADD COLUMN private_at BIGINT, ADD COLUMN deleted_at BIGINT,
    ADD INDEX (withdrawn_at, deleted_at, private_at, seq);

ALTER TABLE content_item ADD COLUMN author_id BIGINT,
    ADD INDEX (author_id, type, seq),
    ADD FOREIGN KEY (author_id) REFERENCES member_account (id) ON DELETE SET NULL;
