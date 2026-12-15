-- COW-161 rollback: restore pre-0021 outlets, events, and drop activities / recurrence tables.
-- Run only after fencing writes, and verify with PRAGMA foreign_key_check and integrity_check.

BEGIN;

-- 1. Drop recurrence view and table
DROP VIEW IF EXISTS event_recurrence_violations;
DROP TABLE IF EXISTS event_recurrence_weekdays;

-- 2. Restore pre-0021 events table
CREATE TABLE cow161_events_down (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  venue TEXT,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  recurrence_rule TEXT,
  capacity INTEGER,
  display_flag INTEGER NOT NULL DEFAULT 1,
  media_asset_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id)
);

INSERT INTO cow161_events_down (
  id, tenant_id, location_id, title, description, venue, time_zone,
  starts_at, ends_at, recurrence_rule, capacity, display_flag, media_asset_id,
  created_at, updated_at
)
SELECT
  id, tenant_id, location_id, title,
  COALESCE(description, short_description),
  COALESCE(venue, venue_name),
  time_zone, starts_at, ends_at, recurrence_rule, capacity, display_flag, media_asset_id,
  created_at, updated_at
FROM events;

CREATE TABLE cow161_event_links_down AS
SELECT * FROM editorial_entity_links WHERE event_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE event_id IS NOT NULL;

DROP TABLE events;
ALTER TABLE cow161_events_down RENAME TO events;

INSERT INTO editorial_entity_links SELECT * FROM cow161_event_links_down;
DROP TABLE cow161_event_links_down;

-- 3. Drop ref_outlet_types view and restore pre-0021 outlets table
DROP VIEW IF EXISTS ref_outlet_types;

CREATE TABLE cow161_outlets_down (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  outlet_name TEXT,
  short_name TEXT,
  slug TEXT,
  status TEXT DEFAULT 'draft',
  outlet_type_id TEXT,
  short_description TEXT,
  long_description TEXT,
  hours_of_operation TEXT,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  instagram TEXT,
  facebook TEXT,
  yelp TEXT,
  reservations_url TEXT,
  google_maps_url TEXT,
  image_media_asset_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_type_id) REFERENCES outlet_types (tenant_id, id),
  FOREIGN KEY (tenant_id, image_media_asset_id) REFERENCES media_assets (tenant_id, id)
);

INSERT INTO cow161_outlets_down (
  id, tenant_id, location_id, name, outlet_name, short_name, slug,
  status, outlet_type_id, short_description, long_description,
  hours_of_operation, address_line_1, address_line_2, city, state,
  postal_code, phone, email, website, instagram, facebook, yelp,
  reservations_url, google_maps_url, image_media_asset_id, created_at, updated_at
)
SELECT
  id, tenant_id, location_id, name, outlet_name, short_name, slug,
  status, outlet_type_id, short_description, long_description,
  hours_of_operation, address_line_1, address_line_2, city, state,
  postal_code, phone, email, website, instagram, facebook, yelp,
  reservations_url, google_maps_url, image_media_asset_id, created_at, updated_at
FROM outlets;

CREATE TABLE cow161_outlet_links_down AS
SELECT * FROM editorial_entity_links WHERE outlet_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE outlet_id IS NOT NULL;

DROP TABLE outlets;
ALTER TABLE cow161_outlets_down RENAME TO outlets;

INSERT INTO editorial_entity_links SELECT * FROM cow161_outlet_links_down;
DROP TABLE cow161_outlet_links_down;

-- 4. Drop activity locations and activities
DROP TABLE IF EXISTS activity_locations;
DROP TABLE IF EXISTS activities;

COMMIT;
