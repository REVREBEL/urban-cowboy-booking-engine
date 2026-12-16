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
-- A new composite index serves the filtered day-range report query. The
-- original UNIQUE(tenant_id, location_id, day, metric) is retained: ingestion
-- must keep one currency per daily metric key, and the Worker additionally
-- groups by currency so mixed money facts are never combined.

ALTER TABLE analytics_daily ADD COLUMN currency TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_analytics_daily_reporting
  ON analytics_daily(tenant_id, location_id, day, metric, currency);
