-- d1-migration: apply-once
-- Operational event status is independent of editorial publication status.
ALTER TABLE events ADD COLUMN event_status TEXT NOT NULL DEFAULT 'scheduled'
  CHECK(event_status IN ('scheduled', 'postponed', 'sold_out', 'canceled'));
