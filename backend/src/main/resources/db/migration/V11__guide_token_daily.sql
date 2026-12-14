CREATE TABLE guide_token_daily (
    usage_day DATE NOT NULL,
    account_key CHAR(64) CHARACTER SET ascii NOT NULL,
    provider VARCHAR(80) NOT NULL,
    purpose VARCHAR(16) NOT NULL,
    requests BIGINT UNSIGNED NOT NULL,
    input_tokens BIGINT UNSIGNED NOT NULL,
    output_tokens BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (usage_day, account_key, provider, purpose)
);
