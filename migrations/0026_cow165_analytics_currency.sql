-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-165: add the reporting currency dimension to analytics_daily.
--
-- The baseline aggregate key is (tenant_id, location_id, day, metric). Without
-- a currency column the Worker cannot honour a currency filter and could sum
-- money facts from different currencies into one chart point.
--
-- Pre-existing rows are copied with currency = '' because locations/tenants do
-- not store a canonical historical currency; guessing an ISO code would corrupt
-- historical reporting. Currency-free count metrics legitimately use '', while
-- any historical monetary rows with '' are explicitly surfaced by the Worker as
-- unattributed legacy currency rather than mixed into or hidden as zero in a
-- selected ISO 4217 currency.
--
-- Recreates analytics_daily so the composite UNIQUE key includes currency per
-- the approved v12 schema, allowing multiple currencies for the same
-- (tenant_id, location_id, day, metric).

CREATE TABLE analytics_daily_new (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT ''
    CHECK (currency = '' OR (length(currency) = 3 AND currency GLOB '[A-Z][A-Z][A-Z]')),
  value REAL NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, location_id, day, metric, currency),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

INSERT INTO analytics_daily_new (id, tenant_id, location_id, day, metric, currency, value)
SELECT id, tenant_id, location_id, day, metric, '', value
FROM analytics_daily;

DROP TABLE analytics_daily;
ALTER TABLE analytics_daily_new RENAME TO analytics_daily;

CREATE INDEX IF NOT EXISTS idx_analytics_daily_reporting
  ON analytics_daily(tenant_id, location_id, day, metric, currency);
