CREATE TABLE game_paper (
    member_id BIGINT NOT NULL,
    level_id INT NOT NULL,
    best INT NOT NULL,
    palette VARCHAR(20) NOT NULL,
    revision BIGINT NOT NULL,
    PRIMARY KEY (member_id, level_id),
    FOREIGN KEY (member_id) REFERENCES game_player(member_id) ON DELETE CASCADE
);
