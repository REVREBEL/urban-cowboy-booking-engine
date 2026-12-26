-- d1-migration: apply-once
-- d1-migration: transaction-required
ALTER TABLE locations DROP COLUMN instagram_handle;
ALTER TABLE locations ADD COLUMN linkedin_url TEXT;
