ALTER TABLE visitor_preference
    ADD COLUMN member_id BIGINT UNIQUE,
    ADD CONSTRAINT fk_agreement_member FOREIGN KEY (member_id) REFERENCES member_account(id);

-- Legacy browser sessions cannot reliably identify an account, even on a shared device.
DELETE t FROM guide_turn t JOIN visitor_preference v ON v.id=t.visitor WHERE v.member_id IS NULL;
ALTER TABLE guide_turn ADD INDEX turn_history (visitor, created_at, request_id);
ALTER TABLE member_profile ADD COLUMN birthday DATE;
