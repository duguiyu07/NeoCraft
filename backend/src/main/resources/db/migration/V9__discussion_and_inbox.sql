ALTER TABLE post_comment
    ADD parent_id BIGINT NULL,
    ADD root_id BIGINT NULL,
    ADD mentions JSON NULL,
    ADD INDEX (content_id,root_id,seq),
    ADD FOREIGN KEY (parent_id) REFERENCES post_comment(seq),
    ADD FOREIGN KEY (root_id) REFERENCES post_comment(seq);

CREATE TABLE comment_like (
    comment_id BIGINT NOT NULL,
    member_id BIGINT NOT NULL,
    PRIMARY KEY (comment_id,member_id),
    FOREIGN KEY (comment_id) REFERENCES post_comment(seq) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE
);

CREATE TABLE notification (
    seq BIGINT AUTO_INCREMENT PRIMARY KEY,
    recipient BIGINT NOT NULL,
    actor BIGINT NOT NULL,
    event VARCHAR(20) NOT NULL,
    section VARCHAR(16) NOT NULL,
    post_id VARCHAR(96),
    comment_id BIGINT,
    created_at BIGINT NOT NULL,
    seen BOOLEAN NOT NULL DEFAULT FALSE,
    INDEX (recipient,section,seq),
    INDEX (recipient,seen,section),
    FOREIGN KEY (recipient) REFERENCES member_account(id) ON DELETE CASCADE,
    FOREIGN KEY (actor) REFERENCES member_account(id) ON DELETE CASCADE,
    FOREIGN KEY (post_id) REFERENCES community_post(id) ON DELETE SET NULL,
    FOREIGN KEY (comment_id) REFERENCES post_comment(seq) ON DELETE SET NULL,
    CHECK (recipient <> actor)
);
