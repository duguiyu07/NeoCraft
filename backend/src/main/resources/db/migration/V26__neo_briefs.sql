-- guide_run.skill identifies the content type. Saved briefs outlive their chat.
ALTER TABLE guide_run ADD COLUMN saved BOOLEAN NOT NULL DEFAULT FALSE,
    ADD INDEX by_saved (member_id, saved, updated_at);
UPDATE guide_run SET saved=TRUE
WHERE skill='trip' AND JSON_LENGTH(detail,'$.items')>0;
