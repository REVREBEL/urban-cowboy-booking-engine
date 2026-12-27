-- d1-migration: apply-once
-- Structured event contact information, tenant-owned social channels and R2 attachment references.
CREATE TABLE ref_socials (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK(length(trim(code))>0),
  name TEXT NOT NULL CHECK(length(trim(name))>0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id,code),
  UNIQUE(tenant_id,name)
);

INSERT INTO ref_socials(tenant_id,code,name,sort_order,is_system_owned) VALUES
  ('revrebel','instagram','Instagram',10,1),
  ('revrebel','facebook','Facebook',20,1),
  ('revrebel','linkedin','LinkedIn',30,1),
  ('revrebel','youtube','YouTube',40,1),
  ('revrebel','tripadvisor','TripAdvisor',50,1),
  ('revrebel','x','X',60,1);
INSERT INTO ref_socials(tenant_id,code,name,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.sort_order,0
FROM tenants t CROSS JOIN ref_socials r
WHERE t.id<>'revrebel' AND r.tenant_id='revrebel';

-- Preserve the old formatted venue address for existing consumers and unsplit source data.
ALTER TABLE events ADD COLUMN address_line_1 TEXT;
ALTER TABLE events ADD COLUMN address_line_2 TEXT;
ALTER TABLE events ADD COLUMN city TEXT;
ALTER TABLE events ADD COLUMN state TEXT;
ALTER TABLE events ADD COLUMN postal_code TEXT;
ALTER TABLE events ADD COLUMN phone TEXT;
ALTER TABLE events ADD COLUMN website TEXT;
ALTER TABLE events ADD COLUMN social_channel_1 TEXT REFERENCES ref_socials(id);
ALTER TABLE events ADD COLUMN social_handle_1 TEXT;
ALTER TABLE events ADD COLUMN social_channel_2 TEXT REFERENCES ref_socials(id);
ALTER TABLE events ADD COLUMN social_handle_2 TEXT;
ALTER TABLE events ADD COLUMN additional_info TEXT;
ALTER TABLE events ADD COLUMN additional_url TEXT;

ALTER TABLE event_venues ADD COLUMN address_line_1 TEXT;
ALTER TABLE event_venues ADD COLUMN address_line_2 TEXT;
ALTER TABLE event_venues ADD COLUMN city TEXT;
ALTER TABLE event_venues ADD COLUMN state TEXT;
ALTER TABLE event_venues ADD COLUMN postal_code TEXT;

-- The single-column FKs enforce reference existence; the scope guards enforce
-- the same tenant without rebuilding events or its existing dependent tables.
CREATE TRIGGER trg_events_social_scope_insert
BEFORE INSERT ON events
WHEN (NEW.social_channel_1 IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ref_socials r WHERE r.id=NEW.social_channel_1 AND r.tenant_id=NEW.tenant_id
)) OR (NEW.social_channel_2 IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ref_socials r WHERE r.id=NEW.social_channel_2 AND r.tenant_id=NEW.tenant_id
))
BEGIN
  SELECT RAISE(ABORT,'event_social_scope_mismatch');
END;

CREATE TRIGGER trg_events_social_scope_update
BEFORE UPDATE OF tenant_id,social_channel_1,social_channel_2 ON events
WHEN (NEW.social_channel_1 IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ref_socials r WHERE r.id=NEW.social_channel_1 AND r.tenant_id=NEW.tenant_id
)) OR (NEW.social_channel_2 IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ref_socials r WHERE r.id=NEW.social_channel_2 AND r.tenant_id=NEW.tenant_id
))
BEGIN
  SELECT RAISE(ABORT,'event_social_scope_mismatch');
END;

CREATE TRIGGER trg_ref_socials_identity_immutable
BEFORE UPDATE OF id,tenant_id ON ref_socials
WHEN NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT,'social_reference_identity_immutable');
END;

CREATE INDEX idx_events_social_channel_1 ON events(social_channel_1) WHERE social_channel_1 IS NOT NULL;
CREATE INDEX idx_events_social_channel_2 ON events(social_channel_2) WHERE social_channel_2 IS NOT NULL;

-- Files are stored in R2. Only durable metadata and an optional stable serving URL
-- are kept in D1; never persist a temporary signed upload or download URL.
CREATE TABLE event_content_uploads (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  tenant_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name))>0),
  description TEXT,
  file_name TEXT NOT NULL CHECK(length(trim(file_name))>0),
  mime_type TEXT NOT NULL CHECK(length(trim(mime_type))>0),
  file_size INTEGER NOT NULL CHECK(typeof(file_size)='integer' AND file_size>=0),
  storage_key TEXT NOT NULL CHECK(length(trim(storage_key))>0),
  file_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(storage_key),
  FOREIGN KEY(tenant_id,event_id) REFERENCES events(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX idx_event_content_uploads_event ON event_content_uploads(tenant_id,event_id,sort_order,id);
