CREATE TABLE cine_publications (
    id CHAR(36) PRIMARY KEY,
    project_id CHAR(36) NOT NULL UNIQUE,
    edition BIGINT NOT NULL,
    card JSON NOT NULL,
    first_signed BIGINT NULL,
    second_signed BIGINT NULL,
    published_at BIGINT NULL,
    withdrawn_at BIGINT NULL,
    FOREIGN KEY (project_id) REFERENCES cine_projects(id) ON DELETE CASCADE,
    CHECK (published_at IS NULL OR (first_signed IS NOT NULL AND second_signed IS NOT NULL)),
    INDEX listed (withdrawn_at,published_at)
);
