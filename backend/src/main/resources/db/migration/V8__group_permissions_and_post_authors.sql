ALTER TABLE member_group
    ADD revision INT NOT NULL DEFAULT 1,
    ADD can_login BOOLEAN NOT NULL DEFAULT TRUE,
    ADD can_post BOOLEAN NOT NULL DEFAULT TRUE,
    ADD can_comment BOOLEAN NOT NULL DEFAULT TRUE,
    ADD can_be_followed BOOLEAN NOT NULL DEFAULT TRUE,
    ADD can_admin BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_moderate BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_edit BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_publish BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_users BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_groups BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_stats BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_chats BOOLEAN NOT NULL DEFAULT FALSE,
    ADD can_agent BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE member_group SET can_admin = TRUE, can_moderate = TRUE WHERE id IN (2, 3);
UPDATE member_group SET can_edit = TRUE, can_publish = TRUE, can_users = TRUE,
    can_groups = TRUE, can_stats = TRUE, can_chats = TRUE, can_agent = TRUE WHERE id = 3;

CREATE TABLE moderation_target (
    manager_id BIGINT NOT NULL,
    author_group_id BIGINT NOT NULL,
    PRIMARY KEY (manager_id, author_group_id),
    FOREIGN KEY (manager_id) REFERENCES member_group(id) ON DELETE CASCADE,
    FOREIGN KEY (author_group_id) REFERENCES member_group(id) ON DELETE CASCADE
);
INSERT INTO moderation_target SELECT 2, id FROM member_group WHERE editor_target;
INSERT INTO moderation_target SELECT 3, id FROM member_group;
ALTER TABLE member_group DROP COLUMN editor_target;

ALTER TABLE member_group ADD official BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE member_session ADD admin_login BOOLEAN NOT NULL DEFAULT FALSE;
