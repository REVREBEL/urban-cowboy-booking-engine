-- COW-160 rollback: drop the property-scoped Instagram Feed table and its indexes.
-- Run only after fencing writes, and verify with PRAGMA foreign_key_check and integrity_check.

BEGIN;

DROP INDEX IF EXISTS ix_instagram_posts_image;
DROP INDEX IF EXISTS ix_instagram_posts_feed;
DROP TABLE IF EXISTS instagram_posts;

COMMIT;
