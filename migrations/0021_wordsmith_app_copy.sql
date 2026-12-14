-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-159 Wordsmith system copy and property overrides.
--
-- Brings the system copy catalog, sparse tenant overrides and property
-- overrides into this repository's schema. sys_app_copy is system-owned and
-- read-only to administrators; app_copy stores one tenant override per copy
-- key; app_copy_locations stores property overrides beneath that tenant row.
--
-- The 19 definitions below mirror the verified system seed manifest
-- (seeds/reference-data-manifest.json, table sys_app_copy): ten Policy
-- Language text definitions, six Feature Section text definitions and three
-- Feature Section icon definitions.
--
-- app_copy is rebuilt to the approved v10 shape. The old table carried copy
-- metadata that now belongs to sys_app_copy and had no composite definition
-- scope. The rebuild preserves id, tenant, override text/icon and timestamps.
-- PRAGMA defer_foreign_keys keeps editorial_entity_links.copy_id valid while
-- the parent table is replaced inside this transaction.
--
-- Rollback: scripts/d1-rollback/0021_wordsmith_app_copy_down.sql

PRAGMA defer_foreign_keys = ON;

CREATE TABLE sys_app_copy (
  copy_key TEXT PRIMARY KEY NOT NULL,
  group_name TEXT NOT NULL DEFAULT 'General',
  portal_name TEXT NOT NULL,
  description TEXT,
  default_text TEXT NOT NULL DEFAULT '',
  value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
  default_icon_path TEXT,
  is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(copy_key,is_global,value_type),
  CHECK(
    (value_type='text' AND default_icon_path IS NULL)
    OR (value_type='icon' AND default_text='' AND default_icon_path IS NOT NULL AND length(trim(default_icon_path))>0)
  )
);

INSERT INTO sys_app_copy
  (copy_key, group_name, portal_name, description, default_text, value_type, default_icon_path, is_global, sort_order)
VALUES
  ('policy_language.refundable_language', 'Policy Language', 'Refundable Language', 'Customizable guest-facing refundable language in the policy/payment timeline.', 'Full refund', 'text', NULL, 0, 10),
  ('policy_language.refundable_language_subtitle', 'Policy Language', 'Refundable Language Subtitle', 'Customizable guest-facing refundable language subtitle in the policy/payment timeline.', 'Cancel and get your deposit back', 'text', NULL, 0, 20),
  ('policy_language.partially_refundable_language', 'Policy Language', 'Partially Refundable Language', 'Customizable guest-facing partially refundable language in the policy/payment timeline.', 'Deposit kept', 'text', NULL, 0, 30),
  ('policy_language.partially_refundable_language_subtitle', 'Policy Language', 'Partially Refundable Language Subtitle', 'Customizable guest-facing partially refundable language subtitle in the policy/payment timeline.', 'Cancellation fee applies', 'text', NULL, 0, 40),
  ('policy_language.non_refundable_language', 'Policy Language', 'Non-Refundable Language', 'Customizable guest-facing non-refundable language in the policy/payment timeline.', 'Nothing back', 'text', NULL, 0, 50),
  ('policy_language.non_refundable_language_subtitle', 'Policy Language', 'Non-Refundable Language Subtitle', 'Customizable guest-facing non-refundable language subtitle in the policy/payment timeline.', 'Stay is fully paid and locked', 'text', NULL, 0, 60),
  ('policy_language.at_time_of_booking', 'Policy Language', 'At Time of Booking', 'Customizable guest-facing at time of booking in the policy/payment timeline.', 'Due today', 'text', NULL, 0, 70),
  ('policy_language.at_time_of_booking_subtitle', 'Policy Language', 'At Time of Booking Subtitle', 'Customizable guest-facing at time of booking subtitle in the policy/payment timeline.', 'Amount charged once confirmed', 'text', NULL, 0, 80),
  ('policy_language.next_due_date', 'Policy Language', 'Next Due Date', 'Customizable guest-facing next due date in the policy/payment timeline.', 'Final payment', 'text', NULL, 0, 90),
  ('policy_language.next_due_date_subtitle', 'Policy Language', 'Next Due Date Subtitle', 'Customizable guest-facing next due date subtitle in the policy/payment timeline.', 'Remaining amount due', 'text', NULL, 0, 100),
  ('feature_section.headline_1', 'Feature Section', 'Feature Headline 1', 'Date selection feature card 1: customizable headline.', 'Disappear for a While', 'text', NULL, 0, 110),
  ('feature_section.paragraph_1', 'Feature Section', 'Feature Paragraph 1', 'Date selection feature card 1: customizable paragraph.', 'Trade pavement for mountain air and the kind of quiet that makes you forget what day it is.', 'text', NULL, 0, 120),
  ('feature_section.icon_1', 'Feature Section', 'Feature Icon 1', 'Date selection feature card 1: customizable icon.', '', 'icon', '/assets/icons/icons-simple/hammock.svg', 0, 130),
  ('feature_section.headline_2', 'Feature Section', 'Feature Headline 2', 'Date selection feature card 2: customizable headline.', 'Soak It All In', 'text', NULL, 0, 210),
  ('feature_section.paragraph_2', 'Feature Section', 'Feature Paragraph 2', 'Date selection feature card 2: customizable paragraph.', 'Sauna, outdoor hangs, long baths and plenty of ways to slow the whole operation down.', 'text', NULL, 0, 220),
  ('feature_section.icon_2', 'Feature Section', 'Feature Icon 2', 'Date selection feature card 2: customizable icon.', '', 'icon', '/assets/icons/icons-simple/estonian_sauna.svg', 0, 230),
  ('feature_section.headline_3', 'Feature Section', 'Feature Headline 3', 'Date selection feature card 3: customizable headline.', 'Better Together', 'text', NULL, 0, 310),
  ('feature_section.paragraph_3', 'Feature Section', 'Feature Paragraph 3', 'Date selection feature card 3: customizable paragraph.', 'Dinner, drinks, fireside nights and whatever happens next. Cowboy is made for gathering.', 'text', NULL, 0, 320),
  ('feature_section.icon_3', 'Feature Section', 'Feature Icon 3', 'Date selection feature card 3: customizable icon.', '', 'icon', '/assets/icons/icons-simple/campfire.svg', 0, 330);

-- Legacy rows without a system definition have no authority to inherit and
-- must be reviewed rather than silently discarded. The named CHECK constraints
-- make the failure explicit in the migration error.
CREATE TEMP TABLE _cow159_guard (
  orphan INTEGER,
  icon_tenant INTEGER,
  CONSTRAINT app_copy_orphan_requires_review CHECK (orphan IS NULL),
  CONSTRAINT app_copy_icon_tenant_mismatch CHECK (icon_tenant IS NULL)
);
INSERT INTO _cow159_guard(orphan)
SELECT 0 WHERE EXISTS (
  SELECT 1 FROM app_copy a
  WHERE NOT EXISTS (
    SELECT 1 FROM sys_app_copy s
    WHERE s.copy_key = a.copy_key AND s.is_global = 0
  )
);
INSERT INTO _cow159_guard(icon_tenant)
SELECT 0 WHERE EXISTS (
  SELECT 1 FROM app_copy a JOIN icons i ON i.id = a.icon_id
  WHERE i.tenant_id <> a.tenant_id
);
DROP TABLE _cow159_guard;

CREATE TABLE new_app_copy (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  copy_key TEXT NOT NULL,
  is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
  value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
  custom_text TEXT,
  amenity_id TEXT,
  icon_id TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(tenant_id,id),
  UNIQUE(tenant_id,copy_key),
  UNIQUE(tenant_id,id,is_global,value_type),
  FOREIGN KEY(copy_key,is_global,value_type) REFERENCES sys_app_copy(copy_key,is_global,value_type),
  FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
  CHECK(value_type='text' OR custom_text IS NULL)
);

INSERT INTO new_app_copy
  (id, tenant_id, copy_key, is_global, value_type, custom_text, amenity_id, icon_id, created_at, updated_at)
SELECT a.id, a.tenant_id, a.copy_key, s.is_global, s.value_type,
       CASE WHEN s.value_type = 'text' THEN a.custom_text END,
       a.amenities_features_id,
       CASE WHEN s.value_type = 'icon' THEN a.icon_id END,
       a.created_at, a.updated_at
FROM app_copy a
JOIN sys_app_copy s ON s.copy_key = a.copy_key AND s.is_global = 0;

DROP TABLE app_copy;

ALTER TABLE new_app_copy RENAME TO app_copy;

CREATE TRIGGER app_copy_icon_link_delete AFTER DELETE ON app_copy BEGIN
  DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
END;

CREATE TRIGGER app_copy_icon_link_insert AFTER INSERT ON app_copy BEGIN
  INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
  SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_icon_link_update AFTER UPDATE ON app_copy BEGIN
  DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
  INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
  SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

-- A text definition holds text; an icon definition holds an icon. NULL keeps
-- inheritance. Tenant ownership of an icon is enforced by the composite FK.
CREATE TRIGGER app_copy_typed_value_insert
BEFORE INSERT ON app_copy
WHEN (NEW.value_type='text' AND NEW.icon_id IS NOT NULL)
  OR (NEW.value_type='icon' AND NEW.custom_text IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'app_copy_value_type_mismatch');
END;

CREATE TRIGGER app_copy_typed_value_update
BEFORE UPDATE OF value_type, custom_text, icon_id ON app_copy
WHEN (NEW.value_type='text' AND NEW.icon_id IS NOT NULL)
  OR (NEW.value_type='icon' AND NEW.custom_text IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'app_copy_value_type_mismatch');
END;

CREATE TABLE app_copy_locations (
  tenant_id TEXT NOT NULL,
  copy_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
  value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
  custom_text TEXT,
  icon_id TEXT,
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(tenant_id,copy_id,location_id),
  FOREIGN KEY(tenant_id,copy_id,global_flag,value_type) REFERENCES app_copy(tenant_id,id,is_global,value_type) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
  CHECK(
    (value_type='text' AND custom_text IS NOT NULL AND icon_id IS NULL)
    OR (value_type='icon' AND custom_text IS NULL AND icon_id IS NOT NULL)
  )
);

CREATE INDEX idx_app_copy_locations_location
  ON app_copy_locations (tenant_id, location_id);

-- A property icon override must be an active icon the property can actually
-- use: either global or explicitly assigned to that location.
CREATE TRIGGER app_copy_locations_icon_available_insert
BEFORE INSERT ON app_copy_locations
WHEN NEW.value_type='icon'
BEGIN
  SELECT RAISE(ABORT, 'icon_not_available')
  WHERE NOT EXISTS (
    SELECT 1 FROM icons i
    WHERE i.id = NEW.icon_id AND i.tenant_id = NEW.tenant_id AND i.status = 'active'
      AND (i.is_global = 1 OR EXISTS (
        SELECT 1 FROM icon_locations il
        WHERE il.tenant_id = i.tenant_id AND il.icon_id = i.id AND il.location_id = NEW.location_id
      ))
  );
END;

CREATE TRIGGER app_copy_locations_icon_available_update
BEFORE UPDATE OF icon_id, value_type, location_id ON app_copy_locations
WHEN NEW.value_type='icon'
BEGIN
  SELECT RAISE(ABORT, 'icon_not_available')
  WHERE NOT EXISTS (
    SELECT 1 FROM icons i
    WHERE i.id = NEW.icon_id AND i.tenant_id = NEW.tenant_id AND i.status = 'active'
      AND (i.is_global = 1 OR EXISTS (
        SELECT 1 FROM icon_locations il
        WHERE il.tenant_id = i.tenant_id AND il.icon_id = i.id AND il.location_id = NEW.location_id
      ))
  );
END;

-- Effective copy views centralize inheritance:
-- property override > tenant override > system definition.
CREATE VIEW effective_app_copy AS
SELECT
  t.id AS tenant_id,
  s.copy_key, s.group_name, s.portal_name, s.description,
  s.default_text, s.default_icon_path, s.value_type, s.is_global, s.sort_order,
  a.id AS copy_id,
  -- Blank text inherits: it must not mask a lower-precedence override.
  CASE WHEN trim(a.custom_text) <> '' THEN a.custom_text ELSE s.default_text END AS effective_text,
  a.icon_id,
  CASE
    WHEN trim(a.custom_text) <> '' OR a.icon_id IS NOT NULL THEN 'tenant'
    ELSE 'system'
  END AS source
FROM tenants t
CROSS JOIN sys_app_copy s
LEFT JOIN app_copy a ON a.tenant_id = t.id AND a.copy_key = s.copy_key;

CREATE VIEW effective_app_copy_locations AS
SELECT
  l.tenant_id,
  l.id AS location_id,
  e.copy_key, e.group_name, e.portal_name, e.description,
  e.default_text, e.default_icon_path, e.value_type, e.is_global, e.sort_order,
  e.copy_id,
  CASE WHEN trim(o.custom_text) <> '' THEN o.custom_text ELSE e.effective_text END AS effective_text,
  COALESCE(o.icon_id, e.icon_id) AS icon_id,
  CASE
    WHEN trim(o.custom_text) <> '' OR o.icon_id IS NOT NULL THEN 'property'
    ELSE e.source
  END AS source
FROM locations l
JOIN effective_app_copy e ON e.tenant_id = l.tenant_id
LEFT JOIN app_copy_locations o
  ON o.tenant_id = l.tenant_id AND o.location_id = l.id
 AND o.copy_id = e.copy_id AND o.global_flag = 0;

PRAGMA defer_foreign_keys = OFF;
