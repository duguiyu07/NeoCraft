CREATE TABLE guide_index_job (
    post_id VARCHAR(96) PRIMARY KEY,
    revision INT NOT NULL,
    model VARCHAR(64) NOT NULL,
    due_at BIGINT,
    attempts INT NOT NULL DEFAULT 0,
    INDEX (due_at)
);
CREATE TABLE guide_post_chunk (
    post_id VARCHAR(96) NOT NULL,
    revision INT NOT NULL,
    model VARCHAR(64) NOT NULL,
    position_no INT NOT NULL,
    digest BINARY(32) NOT NULL,
    dimensions INT NOT NULL,
    embedding BLOB NOT NULL,
    PRIMARY KEY (post_id, revision, model, position_no),
    FOREIGN KEY (post_id) REFERENCES guide_index_job(post_id) ON DELETE CASCADE
);
