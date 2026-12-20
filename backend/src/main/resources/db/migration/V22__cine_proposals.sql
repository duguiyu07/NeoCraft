CREATE TABLE cine_proposals (
    id CHAR(36) PRIMARY KEY,
    first_member BIGINT NOT NULL,
    second_member BIGINT NOT NULL,
    first_grant BIGINT NOT NULL,
    second_grant BIGINT NOT NULL,
    plan JSON NOT NULL,
    created_at BIGINT NOT NULL,
    first_accepted BIGINT NULL,
    second_accepted BIGINT NULL,
    declined_at BIGINT NULL,
    UNIQUE KEY one_plan_per_grant (first_member,second_member,first_grant,second_grant),
    FOREIGN KEY (first_member) REFERENCES agent_permissions(member_id) ON DELETE CASCADE,
    FOREIGN KEY (second_member) REFERENCES agent_permissions(member_id) ON DELETE CASCADE,
    CHECK (first_member < second_member),
    CHECK (declined_at IS NULL OR first_accepted IS NULL OR second_accepted IS NULL)
);

CREATE TABLE cine_projects (
    id CHAR(36) PRIMARY KEY,
    proposal_id CHAR(36) NOT NULL UNIQUE,
    created_at BIGINT NOT NULL,
    FOREIGN KEY (proposal_id) REFERENCES cine_proposals(id) ON DELETE CASCADE
);
