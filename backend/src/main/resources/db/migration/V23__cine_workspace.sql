ALTER TABLE cine_projects
    ADD COLUMN edition BIGINT NOT NULL DEFAULT 1,
    ADD COLUMN first_approved BIGINT NULL,
    ADD COLUMN second_approved BIGINT NULL;

CREATE TABLE cine_contributions (
    project_id CHAR(36) NOT NULL,
    owner_id BIGINT NOT NULL,
    submitted BOOLEAN NOT NULL DEFAULT FALSE,
    caption VARCHAR(1200) NOT NULL DEFAULT '',
    feedback VARCHAR(300) NOT NULL DEFAULT '',
    picture MEDIUMBLOB NULL,
    PRIMARY KEY(project_id,owner_id),
    FOREIGN KEY (project_id) REFERENCES cine_projects(id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id) REFERENCES member_account(id) ON DELETE CASCADE
);
