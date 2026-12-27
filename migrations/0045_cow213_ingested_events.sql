-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-213: Automated external & Instagram events ingestion staging table for Urban Cowboy Catskills.
-- Kept separate from the COW-161 editorial `events` table so daily automated syncs never collide
-- with curated multi-tenant editorial records.

CREATE TABLE IF NOT EXISTS ingested_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  source_priority INTEGER NOT NULL CHECK(source_priority > 0),
  title TEXT NOT NULL,
  start_datetime TEXT NOT NULL,
  end_datetime TEXT,
  venue_name TEXT,
  address TEXT,
  latitude REAL,
  longitude REAL,
  distance_miles REAL,
  proximity_tier TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'postponed', 'sold_out', 'canceled')),
  url TEXT,
  image_url TEXT,
  description TEXT,
  is_locked INTEGER NOT NULL DEFAULT 0 CHECK(is_locked IN (0, 1)),   -- Set to 1 to prevent daily sync from overwriting manual edits
  is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0, 1)),   -- Set to 1 to hide from the guest calendar
  ingested_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ingested_events_start
  ON ingested_events (start_datetime);

CREATE INDEX IF NOT EXISTS idx_ingested_events_visible
  ON ingested_events (is_hidden, status, start_datetime);

CREATE INDEX IF NOT EXISTS idx_ingested_events_source_priority
  ON ingested_events (source, source_priority);
