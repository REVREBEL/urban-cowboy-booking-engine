-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-218 follow-up: restore the explicitly approved 75-character Policy Language
-- limit. Migration 0041 is already applied to production and must not be edited.
UPDATE sys_app_copy
SET max_characters = 75
WHERE group_id = 'policy-language' AND value_type = 'text';
