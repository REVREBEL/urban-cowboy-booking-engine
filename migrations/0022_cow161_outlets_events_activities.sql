-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-161: Outlets, Events and Local Insights (Activities & Activity Locations).
-- Adds activities, activity_locations, typed event recurrence, and outlet uniqueness/lookups.

-- 1. Activities & Activity Locations (Experiences / Local Insights)
CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  full_name TEXT,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_headline TEXT,
  benefit_body TEXT,
  marketing_headline TEXT,
  marketing_subheadline TEXT,
  image_name TEXT,
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, slug),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS activity_locations (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json) AND json_type(overrides_json)='object'),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, activity_id, location_id),
  FOREIGN KEY(tenant_id, activity_id) REFERENCES activities(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_activity_locations_location
  ON activity_locations(tenant_id, location_id);

-- 2. Outlets: unique constraints, status check, coordinates, and vocabulary view
CREATE TABLE IF NOT EXISTS new_outlets (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  outlet_name TEXT,
  short_name TEXT,
  slug TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  outlet_type_id TEXT,
  short_description TEXT,
  long_description TEXT,
  hours_of_operation TEXT,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  latitude REAL,
  longitude REAL,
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
  UNIQUE(tenant_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, outlet_type_id) REFERENCES outlet_types(tenant_id, id),
  FOREIGN KEY(tenant_id, image_media_asset_id) REFERENCES media_assets(tenant_id, id)
);

INSERT INTO new_outlets (
  id, tenant_id, location_id, name, outlet_name, short_name, slug,
  status, outlet_type_id, short_description, long_description,
  hours_of_operation, address_line_1, address_line_2, city, state,
  postal_code, latitude, longitude, phone, email, website, instagram, facebook, yelp,
  reservations_url, google_maps_url, image_media_asset_id, created_at, updated_at
)
SELECT
  id, tenant_id, location_id, name, outlet_name, short_name, slug,
  CASE WHEN status IN ('draft', 'published', 'archived') THEN status ELSE 'draft' END,
  outlet_type_id, short_description, long_description,
  hours_of_operation, address_line_1, address_line_2, city, state,
  postal_code, NULL, NULL, phone, email, website, instagram, facebook, yelp,
  reservations_url, google_maps_url, image_media_asset_id, created_at, updated_at
FROM outlets;

-- Park editorial_entity_links rows pointing to outlets to preserve foreign key integrity
CREATE TABLE IF NOT EXISTS cow161_outlet_links_parked AS
SELECT * FROM editorial_entity_links WHERE outlet_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE outlet_id IS NOT NULL;

DROP TABLE outlets;

ALTER TABLE new_outlets RENAME TO outlets;

INSERT INTO editorial_entity_links SELECT * FROM cow161_outlet_links_parked;
DROP TABLE cow161_outlet_links_parked;

CREATE UNIQUE INDEX IF NOT EXISTS idx_outlets_tenant_id
  ON outlets (tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_outlets_tenant_location_id
  ON outlets (tenant_id, location_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_outlets_tenant_slug
  ON outlets (tenant_id, slug);

-- 3. Events: typed venues, onsite scope validation, weekday recurrence
CREATE TABLE IF NOT EXISTS new_events (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  title TEXT NOT NULL,
  slug TEXT,
  short_description TEXT,
  long_description TEXT,
  description TEXT,
  read_more_url TEXT,
  adults_only_21 INTEGER CHECK(adults_only_21 IN (0,1)),
  venue_type TEXT NOT NULL DEFAULT 'unknown' CHECK(venue_type IN ('onsite','offsite','custom','unknown')),
  venue_outlet_id TEXT,
  venue_building_id TEXT,
  venue_name TEXT,
  venue TEXT,
  venue_address TEXT,
  onsite_location_id TEXT GENERATED ALWAYS AS (CASE WHEN venue_type='onsite' THEN location_id END) VIRTUAL,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  starts_at TEXT NOT NULL CHECK(julianday(starts_at) IS NOT NULL),
  ends_at TEXT CHECK(ends_at IS NULL OR (julianday(ends_at) IS NOT NULL AND julianday(ends_at)>=julianday(starts_at))),
  recurrence_type TEXT NOT NULL DEFAULT 'one_time' CHECK(recurrence_type IN ('one_time','daily','weekly','monthly')),
  repeat_every INTEGER NOT NULL DEFAULT 1 CHECK(repeat_every>0),
  recurrence_end_at TEXT CHECK(recurrence_end_at IS NULL OR (julianday(recurrence_end_at) IS NOT NULL AND julianday(recurrence_end_at)>=julianday(starts_at))),
  recurrence_rule TEXT,
  capacity INTEGER CHECK(capacity IS NULL OR capacity>=0),
  display_flag INTEGER NOT NULL DEFAULT 1 CHECK(display_flag IN (0,1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  media_asset_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  mutation_version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  UNIQUE(tenant_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, venue_outlet_id) REFERENCES outlets(tenant_id, id),
  FOREIGN KEY(tenant_id, venue_building_id) REFERENCES buildings(tenant_id, id),
  FOREIGN KEY(tenant_id, onsite_location_id, venue_outlet_id) REFERENCES outlets(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id, onsite_location_id, venue_building_id) REFERENCES buildings(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id, media_asset_id) REFERENCES media_assets(tenant_id, id),
  CHECK((venue_type='onsite' AND location_id IS NOT NULL AND (venue_outlet_id IS NOT NULL)+(venue_building_id IS NOT NULL)=1 AND venue_name IS NULL)
     OR (venue_type='offsite' AND venue_building_id IS NULL AND (venue_outlet_id IS NOT NULL)+(venue_name IS NOT NULL)=1)
     OR (venue_type='custom' AND venue_name IS NOT NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)
     OR (venue_type='unknown' AND venue_name IS NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)),
  CHECK(recurrence_type<>'one_time' OR (repeat_every=1 AND recurrence_end_at IS NULL))
);

INSERT INTO new_events (
  id, tenant_id, location_id, title, slug,
  short_description, long_description, description,
  venue, venue_name, venue_type, venue_address,
  time_zone, starts_at, ends_at,
  recurrence_rule, recurrence_type, repeat_every, recurrence_end_at,
  adults_only_21,
  capacity, display_flag, status, media_asset_id,
  created_at, updated_at
)
SELECT
  id,
  tenant_id,
  location_id,
  title,
  lower(replace(replace(title, ' ', '-'), '''', '')),
  description,
  description,
  description,
  venue,
  venue,
  CASE WHEN venue IS NOT NULL THEN 'custom' ELSE 'unknown' END,
  NULL,
  time_zone,
  starts_at,
  ends_at,
  recurrence_rule,
  CASE
    WHEN json_valid(recurrence_rule) = 1 AND json_extract(recurrence_rule, '$.recurrenceRule.type') IN ('one_time','daily','weekly','monthly')
      THEN json_extract(recurrence_rule, '$.recurrenceRule.type')
    WHEN recurrence_rule LIKE '%daily%' THEN 'daily'
    WHEN recurrence_rule LIKE '%weekly%' THEN 'weekly'
    WHEN recurrence_rule LIKE '%monthly%' THEN 'monthly'
    ELSE 'one_time'
  END,
  CASE
    WHEN json_valid(recurrence_rule) = 1 AND json_extract(recurrence_rule, '$.recurrenceRule.every') IS NOT NULL
      THEN max(1, cast(json_extract(recurrence_rule, '$.recurrenceRule.every') AS INTEGER))
    ELSE 1
  END,
  CASE
    WHEN json_valid(recurrence_rule) = 1
      AND json_extract(recurrence_rule, '$.recurrenceRule.type') IN ('daily','weekly','monthly')
      AND json_extract(recurrence_rule, '$.recurrenceRule.untilLocalDate') IS NOT NULL
      AND julianday(json_extract(recurrence_rule, '$.recurrenceRule.untilLocalDate')) >= julianday(starts_at)
      THEN json_extract(recurrence_rule, '$.recurrenceRule.untilLocalDate')
    ELSE NULL
  END,
  CASE
    WHEN json_valid(recurrence_rule) = 1 AND (json_extract(recurrence_rule, '$.adultsOnly') = 1 OR json_extract(recurrence_rule, '$.adultsOnly') = true)
      THEN 1
    ELSE 0
  END,
  capacity,
  display_flag,
  CASE WHEN display_flag = 1 THEN 'published' ELSE 'draft' END,
  media_asset_id,
  created_at,
  updated_at
FROM events;

-- Park editorial_entity_links rows pointing to events to preserve foreign key integrity
DROP VIEW IF EXISTS event_recurrence_violations;
CREATE TABLE IF NOT EXISTS cow161_event_links_parked AS
SELECT * FROM editorial_entity_links WHERE event_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE event_id IS NOT NULL;

DROP TABLE events;

ALTER TABLE new_events RENAME TO events;

-- Rotate the concurrency token for every other event writer, without changing audit timestamps.
CREATE TRIGGER events_rotate_mutation_version
AFTER UPDATE ON events
WHEN NEW.mutation_version = OLD.mutation_version
BEGIN
  UPDATE events SET mutation_version = lower(hex(randomblob(16)))
  WHERE id = NEW.id AND tenant_id = NEW.tenant_id;
END;

INSERT INTO editorial_entity_links SELECT * FROM cow161_event_links_parked;
DROP TABLE cow161_event_links_parked;

CREATE UNIQUE INDEX IF NOT EXISTS idx_events_tenant_id
  ON events (tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_events_tenant_slug
  ON events (tenant_id, slug);

CREATE INDEX IF NOT EXISTS idx_events_tenant_location_schedule
  ON events (tenant_id, location_id, display_flag, starts_at);

-- 4. Event recurrence weekdays
CREATE TABLE IF NOT EXISTS event_recurrence_weekdays (
  tenant_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, event_id, weekday),
  FOREIGN KEY(tenant_id, event_id) REFERENCES events(tenant_id, id) ON DELETE CASCADE
);

CREATE VIEW IF NOT EXISTS event_recurrence_violations AS
  SELECT w.tenant_id, w.event_id, w.weekday
  FROM event_recurrence_weekdays w
  JOIN events e ON e.tenant_id = w.tenant_id AND e.id = w.event_id
  WHERE e.recurrence_type = 'one_time';

INSERT OR IGNORE INTO event_recurrence_weekdays (tenant_id, event_id, weekday)
SELECT
  e.tenant_id,
  e.id,
  CAST(j.value AS INTEGER)
FROM (
  SELECT tenant_id, id, recurrence_rule
  FROM events
  WHERE recurrence_rule IS NOT NULL
    AND json_valid(recurrence_rule) = 1
    AND json_extract(recurrence_rule, '$.recurrenceRule.weekdays') IS NOT NULL
) e,
json_each(e.recurrence_rule, '$.recurrenceRule.weekdays') j
WHERE CAST(j.value AS INTEGER) BETWEEN 0 AND 6;
