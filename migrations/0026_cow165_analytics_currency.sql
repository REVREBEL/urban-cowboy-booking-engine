-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-165: add the reporting currency dimension to analytics_daily.
--
-- The baseline aggregate key is (tenant_id, location_id, day, metric). Without
-- a currency column the Worker cannot honour a currency filter and could sum
-- money facts from different currencies into one chart point. Existing rows
-- are currency-free counts or a single legacy money currency and are backfilled
-- with the empty code, which the Worker treats as "currency-free".
--
-- The approved v12 schema includes currency in the composite unique key.
-- This migration adds the column, updates the unique constraint, and creates
-- a composite index for the filtered day-range report query.

-- 1. Add the column with a safe default
ALTER TABLE analytics_daily ADD COLUMN currency TEXT NOT NULL DEFAULT '';

-- 2. Drop the old unique key (doesn't include currency)
-- SQLite doesn't support DROP INDEX IF EXISTS for UNIQUE constraints directly,
-- so we recreate the table with the new schema.

-- Create new table with correct schema
CREATE TABLE analytics_daily_new (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT '',
  value REAL NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, location_id, day, metric, currency),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

-- Copy data preserving existing rows
INSERT INTO analytics_daily_new (id, tenant_id, location_id, day, metric, currency, value)
SELECT id, tenant_id, location_id, day, metric, currency, value
FROM analytics_daily;

-- Drop old table and rename
DROP TABLE analytics_daily;
ALTER TABLE analytics_daily_new RENAME TO analytics_daily;

-- 3. Create composite index for filtered day-range report query
CREATE INDEX IF NOT EXISTS idx_analytics_daily_reporting
  ON analytics_daily(tenant_id, location_id, day, metric, currency);
