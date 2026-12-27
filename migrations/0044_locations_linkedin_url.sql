-- d1-migration: apply-once
-- d1-migration: transaction-required
-- Instagram handles are intentionally discarded; LinkedIn is a distinct channel.
-- The existing instagram profile URL remains unchanged.
ALTER TABLE locations DROP COLUMN instagram_handle;
ALTER TABLE locations ADD COLUMN linkedin_url TEXT;
