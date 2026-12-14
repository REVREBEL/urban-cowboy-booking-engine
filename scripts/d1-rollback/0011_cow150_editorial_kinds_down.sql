-- COW-150 rollback: restore the original 12-kind CHECK on editorial_entity_links.
--
-- Rebuilds the table with the 0009 kind CHECK (without 'location_profile' and
-- 'building_content'), preserving all columns, FKs, the exact-one-owner CHECK,
-- and indexes. Fails safe: aborts (RAISE ABORT via guard trigger) if any row
-- uses the new kinds, so rollback cannot silently orphan location/building
-- drafts. Delete or migrate those rows before running this rollback.
--
-- Wrapped in a transaction so a failure mid-rebuild cannot leave the table
-- dropped with an orphan replacement (mirrors the forward migration's
-- transaction-required header).

BEGIN;

-- Guard: abort if any rows use the COW-150 kinds. A TEMP trigger on a guard
-- table raises ABORT on the conditional insert below; if no new-kind rows
-- exist the insert is a no-op and the rollback proceeds.
CREATE TEMP TABLE _cow150_rollback_guard (marker TEXT NOT NULL);
CREATE TEMP TRIGGER _cow150_rollback_guard_abort
BEFORE INSERT ON _cow150_rollback_guard
BEGIN SELECT RAISE(ABORT, 'cow150_new_kinds_present'); END;

INSERT INTO _cow150_rollback_guard
SELECT 'present' FROM editorial_entity_links
WHERE kind IN ('location_profile', 'building_content')
LIMIT 1;

DROP TRIGGER _cow150_rollback_guard_abort;
DROP TABLE _cow150_rollback_guard;

-- Drop COW-150 scope guards before the rebuild. The ones attached to
-- editorial_entity_links disappear with the table; the content_items one
-- lives on a different table and must be removed explicitly.
DROP TRIGGER IF EXISTS trg_eel_profile_scope_insert;
DROP TRIGGER IF EXISTS trg_eel_profile_scope_update;
DROP TRIGGER IF EXISTS trg_eel_building_scope_insert;
DROP TRIGGER IF EXISTS trg_eel_building_scope_update;
DROP TRIGGER IF EXISTS trg_content_item_location_scope_update;
DROP TRIGGER IF EXISTS trg_building_location_scope_update;

-- Rebuild with the original 12-kind CHECK (identical to 0009).
CREATE TABLE new_editorial_entity_links (
  tenant_id TEXT NOT NULL,
  content_item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  group_location_id TEXT,
  location_id TEXT,
  building_id TEXT,
  room_type_id TEXT,
  room_type_group_id TEXT,
  amenity_id TEXT,
  policy_definition_id TEXT,
  rate_id TEXT,
  extra_id TEXT,
  outlet_id TEXT,
  event_id TEXT,
  upgrade_id TEXT,
  icon_id TEXT,
  rate_theme_id TEXT,
  setting_id TEXT,
  copy_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, content_item_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (content_item_id) REFERENCES content_items (id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, group_location_id)
    REFERENCES locations (tenant_id, id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (building_id) REFERENCES buildings (id),
  FOREIGN KEY (room_type_id) REFERENCES room_types (id),
  FOREIGN KEY (tenant_id, group_location_id, room_type_group_id)
    REFERENCES room_type_groups (tenant_id, location_id, id),
  FOREIGN KEY (amenity_id) REFERENCES amenities_features (id),
  FOREIGN KEY (policy_definition_id) REFERENCES policies (id),
  FOREIGN KEY (rate_id) REFERENCES rates (id),
  FOREIGN KEY (extra_id) REFERENCES extras (id),
  FOREIGN KEY (outlet_id) REFERENCES outlets (id),
  FOREIGN KEY (event_id) REFERENCES events (id),
  FOREIGN KEY (upgrade_id) REFERENCES upgrades (id),
  FOREIGN KEY (icon_id) REFERENCES icons (id),
  FOREIGN KEY (rate_theme_id) REFERENCES rate_card_themes (id),
  FOREIGN KEY (setting_id) REFERENCES app_settings (id),
  FOREIGN KEY (copy_id) REFERENCES app_copy (id),
  CHECK ((group_location_id IS NULL) = (room_type_group_id IS NULL)),
  CHECK (
    (CASE WHEN group_location_id IS NOT NULL AND room_type_group_id IS NOT NULL
          THEN 1 ELSE 0 END) +
    (location_id IS NOT NULL) +
    (building_id IS NOT NULL) +
    (room_type_id IS NOT NULL) +
    (amenity_id IS NOT NULL) +
    (policy_definition_id IS NOT NULL) +
    (rate_id IS NOT NULL) +
    (extra_id IS NOT NULL) +
    (outlet_id IS NOT NULL) +
    (event_id IS NOT NULL) +
    (upgrade_id IS NOT NULL) +
    (icon_id IS NOT NULL) +
    (rate_theme_id IS NOT NULL) +
    (setting_id IS NOT NULL) +
    (copy_id IS NOT NULL) = 1
  ),
  CHECK (
    kind IN (
      'rate_card', 'add_on', 'event', 'offer', 'upgrade', 'policy',
      'instagram', 'outlet', 'site_settings',
      'amenity_content', 'room_amenities', 'room_gallery'
    )
  )
);

INSERT INTO new_editorial_entity_links
SELECT * FROM editorial_entity_links;

DROP TABLE editorial_entity_links;

ALTER TABLE new_editorial_entity_links RENAME TO editorial_entity_links;

CREATE INDEX IF NOT EXISTS idx_editorial_entity_links_item
  ON editorial_entity_links (tenant_id, content_item_id);
CREATE INDEX IF NOT EXISTS idx_editorial_entity_links_owner
  ON editorial_entity_links (tenant_id, kind, content_item_id);

COMMIT;
