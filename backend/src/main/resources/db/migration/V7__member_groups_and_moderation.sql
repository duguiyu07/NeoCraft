CREATE TABLE member_group (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(40) NOT NULL UNIQUE,
    editor_target BOOLEAN NOT NULL DEFAULT FALSE
);

INSERT INTO member_group (id, name, editor_target)
VALUES (1, '用户', TRUE), (2, '编辑', FALSE), (3, '管理员', FALSE);

ALTER TABLE member_account
    ADD COLUMN group_id BIGINT NOT NULL DEFAULT 1,
    ADD FOREIGN KEY (group_id) REFERENCES member_group (id);

ALTER TABLE community_post ADD COLUMN hidden_at BIGINT;

CREATE TABLE post_moderation (
    seq BIGINT AUTO_INCREMENT PRIMARY KEY,
    post_id VARCHAR(96) NOT NULL,
    actor_id BIGINT NOT NULL,
    hidden BOOLEAN NOT NULL,
    changed_at BIGINT NOT NULL,
    FOREIGN KEY (post_id) REFERENCES community_post (id),
    FOREIGN KEY (actor_id) REFERENCES member_account (id)
);
