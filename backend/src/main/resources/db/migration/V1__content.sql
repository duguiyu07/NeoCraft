CREATE TABLE province (
    code VARCHAR(6) PRIMARY KEY,
    name VARCHAR(30) NOT NULL,
    full_name VARCHAR(80) NOT NULL,
    longitude DOUBLE NOT NULL,
    latitude DOUBLE NOT NULL,
    intro VARCHAR(300) NOT NULL
);

CREATE TABLE content_item (
    type VARCHAR(10) NOT NULL,
    slug VARCHAR(96) NOT NULL,
    seq BIGINT NOT NULL AUTO_INCREMENT,
    draft_revision VARCHAR(48),
    published_revision VARCHAR(48),
    draft_title VARCHAR(200),
    draft_province VARCHAR(6),
    draft_tags JSON,
    PRIMARY KEY (type, slug),
    UNIQUE (seq),
    INDEX (type, draft_province)
);

CREATE TABLE content_revision (
    type VARCHAR(10) NOT NULL,
    slug VARCHAR(96) NOT NULL,
    revision VARCHAR(48) NOT NULL,
    filename VARCHAR(190) NOT NULL,
    sha256 CHAR(64) NOT NULL,
    actor VARCHAR(90) NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (type, slug, revision),
    UNIQUE (filename),
    FOREIGN KEY (type, slug) REFERENCES content_item (type, slug)
);

CREATE TABLE content_index (
    type VARCHAR(10) NOT NULL,
    slug VARCHAR(96) NOT NULL,
    revision VARCHAR(48) NOT NULL,
    title VARCHAR(200) NOT NULL,
    province_code VARCHAR(6),
    longitude DOUBLE,
    latitude DOUBLE,
    tags JSON NOT NULL,
    keywords TEXT NOT NULL,
    projection JSON NOT NULL,
    PRIMARY KEY (type, slug),
    INDEX (type, province_code),
    FOREIGN KEY (type, slug, revision) REFERENCES content_revision (type, slug, revision)
);

CREATE TABLE published_media (
    type VARCHAR(10) NOT NULL,
    slug VARCHAR(96) NOT NULL,
    path VARCHAR(250) NOT NULL,
    PRIMARY KEY (type, slug, path),
    INDEX (path),
    FOREIGN KEY (type, slug) REFERENCES content_index (type, slug) ON DELETE CASCADE
);

CREATE TABLE content_audit (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    type VARCHAR(10) NOT NULL,
    slug VARCHAR(96) NOT NULL,
    revision VARCHAR(48),
    operation VARCHAR(20) NOT NULL,
    actor VARCHAR(90) NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX (type, slug, id),
    FOREIGN KEY (type, slug) REFERENCES content_item (type, slug)
);

CREATE TABLE import_dataset (
    version VARCHAR(64) PRIMARY KEY,
    manifest_sha256 CHAR(64) NOT NULL,
    imported_at BIGINT NOT NULL
);

