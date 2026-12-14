CREATE TABLE game_player (
    member_id BIGINT PRIMARY KEY,
    revision BIGINT NOT NULL DEFAULT 0,
    xp INT NOT NULL DEFAULT 0,
    scene VARCHAR(24) NOT NULL DEFAULT 'town',
    x INT NOT NULL DEFAULT 800,
    y INT NOT NULL DEFAULT 680,
    location_version BIGINT NOT NULL DEFAULT 0,
    FOREIGN KEY (member_id) REFERENCES member_account(id) ON DELETE CASCADE
);

CREATE TABLE game_quest_progress (
    member_id BIGINT NOT NULL,
    quest VARCHAR(40) NOT NULL,
    stage VARCHAR(24) NOT NULL,
    PRIMARY KEY (member_id, quest),
    FOREIGN KEY (member_id) REFERENCES game_player(member_id) ON DELETE CASCADE
);

CREATE TABLE game_inventory (
    member_id BIGINT NOT NULL,
    item VARCHAR(40) NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    PRIMARY KEY (member_id, item),
    FOREIGN KEY (member_id) REFERENCES game_player(member_id) ON DELETE CASCADE
);

CREATE TABLE game_creation (
    member_id BIGINT NOT NULL,
    revision BIGINT NOT NULL,
    pattern VARCHAR(24) NOT NULL,
    knots VARCHAR(100) NOT NULL,
    dips INT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (member_id, revision),
    FOREIGN KEY (member_id) REFERENCES game_player(member_id) ON DELETE CASCADE
);

CREATE TABLE game_collection (
    member_id BIGINT NOT NULL,
    craft VARCHAR(40) NOT NULL,
    collected_at BIGINT NOT NULL,
    PRIMARY KEY (member_id, craft),
    FOREIGN KEY (member_id) REFERENCES game_player(member_id) ON DELETE CASCADE
);

CREATE TABLE game_reward_log (
    member_id BIGINT NOT NULL,
    quest VARCHAR(40) NOT NULL,
    xp INT NOT NULL,
    awarded_at BIGINT NOT NULL,
    PRIMARY KEY (member_id, quest),
    FOREIGN KEY (member_id) REFERENCES game_player(member_id) ON DELETE CASCADE
);
