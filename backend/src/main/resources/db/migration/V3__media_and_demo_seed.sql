CREATE TABLE content_media (
    path VARCHAR(250) PRIMARY KEY,
    sha256 CHAR(64) NOT NULL
);

ALTER TABLE operation_maintenance ADD COLUMN demo_seeded BOOLEAN NOT NULL DEFAULT FALSE;

