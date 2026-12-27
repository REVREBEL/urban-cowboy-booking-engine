-- d1-migration: apply-once
-- d1-migration: transaction-required
-- Distances are measured from the selected hotel property, not the tenant.
CREATE TABLE event_venues (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  venue_name TEXT NOT NULL CHECK(length(trim(venue_name)) > 0),
  venue_address TEXT CHECK(venue_address IS NULL OR length(trim(venue_address)) > 0),
  latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
  distance_miles REAL CHECK(distance_miles IS NULL OR distance_miles >= 0),
  proximity_tier TEXT CHECK(proximity_tier IS NULL OR proximity_tier IN ('On-Property', 'Short Drive', 'Regional Day Trip')),
  google_place_id TEXT CHECK(google_place_id IS NULL OR length(trim(google_place_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  CHECK((latitude IS NULL) = (longitude IS NULL))
);

CREATE UNIQUE INDEX idx_event_venues_google_place
  ON event_venues(tenant_id, location_id, google_place_id)
  WHERE google_place_id IS NOT NULL;
CREATE INDEX idx_event_venues_property_name
  ON event_venues(tenant_id, location_id, venue_name COLLATE NOCASE);

-- Preserve previous event-level venue, map and building/outlet fields for existing clients.
ALTER TABLE events ADD COLUMN venue_id TEXT REFERENCES event_venues(id) ON DELETE RESTRICT;
CREATE INDEX idx_events_venue_id ON events(venue_id) WHERE venue_id IS NOT NULL;

-- SQLite cannot add a composite foreign key using ADD COLUMN. Enforce the
-- tenant and property components on both event writes and directory edits.
CREATE TRIGGER trg_events_venue_scope_insert
BEFORE INSERT ON events
WHEN NEW.venue_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM event_venues v WHERE v.id = NEW.venue_id
    AND v.tenant_id = NEW.tenant_id AND v.location_id = NEW.location_id
)
BEGIN
  SELECT RAISE(ABORT, 'event_venue_scope_mismatch');
END;

CREATE TRIGGER trg_events_venue_scope_update
BEFORE UPDATE OF venue_id, tenant_id, location_id ON events
WHEN NEW.venue_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM event_venues v WHERE v.id = NEW.venue_id
    AND v.tenant_id = NEW.tenant_id AND v.location_id = NEW.location_id
)
BEGIN
  SELECT RAISE(ABORT, 'event_venue_scope_mismatch');
END;

CREATE TRIGGER trg_event_venues_scope_immutable
BEFORE UPDATE OF id, tenant_id, location_id ON event_venues
WHEN NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id OR NEW.location_id IS NOT OLD.location_id
BEGIN
  SELECT RAISE(ABORT, 'event_venue_identity_immutable');
END;
