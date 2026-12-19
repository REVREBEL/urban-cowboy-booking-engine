-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-165: composite index for funnel query on analytics_events.
--
-- The funnel query filters on tenant_id, created_at (range), optional location_id,
-- event_type IN (whitelist), and selects session_id for COUNT(DISTINCT).
-- This covering index avoids a full scan on non-trivial datasets.

CREATE INDEX IF NOT EXISTS idx_analytics_events_funnel
  ON analytics_events(tenant_id, created_at, event_type, location_id, session_id);
