CREATE TABLE visitor_preference (
    id CHAR(64) PRIMARY KEY,
    ai BOOLEAN NOT NULL,
    analytics BOOLEAN NOT NULL,
    ai_policy VARCHAR(200) NOT NULL,
    stats_policy VARCHAR(80) NOT NULL,
    ai_rev BIGINT NOT NULL,
    analytics_rev BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE guide_settings (
    id INT PRIMARY KEY,
    access_mode VARCHAR(12)
);
INSERT INTO guide_settings(id, access_mode) VALUES (1, NULL);

CREATE TABLE operation_event (
    visitor CHAR(64) NOT NULL,
    event_id VARCHAR(55) NOT NULL,
    created_at BIGINT NOT NULL,
    day DATE NOT NULL,
    kind VARCHAR(24) NOT NULL,
    label VARCHAR(200) NOT NULL,
    region VARCHAR(40) NOT NULL,
    browser VARCHAR(20) NOT NULL,
    os VARCHAR(20) NOT NULL,
    device VARCHAR(12) NOT NULL,
    PRIMARY KEY (visitor, event_id),
    INDEX (created_at),
    INDEX (day, kind),
    FOREIGN KEY (visitor) REFERENCES visitor_preference(id)
);

CREATE TABLE operation_daily (
    day DATE NOT NULL,
    kind VARCHAR(24) NOT NULL,
    total BIGINT NOT NULL,
    PRIMARY KEY (day, kind)
);

CREATE TABLE guide_turn (
    visitor CHAR(64) NOT NULL,
    session_id CHAR(36) NOT NULL,
    request_id CHAR(36) NOT NULL,
    created_at BIGINT NOT NULL,
    user_text VARCHAR(1100) NOT NULL,
    assistant VARCHAR(3500) NOT NULL,
    action_label VARCHAR(200),
    PRIMARY KEY (visitor, request_id),
    INDEX (visitor, session_id, created_at),
    INDEX (created_at),
    FOREIGN KEY (visitor) REFERENCES visitor_preference(id)
);

CREATE TABLE operation_maintenance (id INT PRIMARY KEY);
INSERT INTO operation_maintenance(id) VALUES (1);

