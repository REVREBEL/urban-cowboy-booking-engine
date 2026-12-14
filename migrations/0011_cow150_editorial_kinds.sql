-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-150: Extend editorial_entity_links.kind CHECK with location and building kinds.
--
-- editorial_entity_links binds a content_items draft to the concrete entity it
-- edits. COW-150 adds location_profile (location profile editor) and
-- building_content (building editor) as new kinds, bound via location_id and
-- building_id owners respectively. The owner columns already exist (0009);
-- this migration only widens the kind CHECK.
--
-- SQLite cannot ALTER a CHECK constraint, so this rebuilds the table in the
-- standard safe sequence: create replacement with the extended CHECK and
-- identical columns/FKs/exact-one-owner CHECKs, copy all rows (additive -
-- existing rows satisfy the wider CHECK), drop old table, rename, recreate
-- indexes. No column changes.
--
-- The property-scope guards idx_buildings_tenant_location_id and
-- idx_room_types_tenant_location_id already exist from 0007 and are not
-- duplicated here.
--
-- The location/building owner FKs are composite (tenant_id, owner id) so the
-- database itself rejects a link pairing one tenant's editorial row with
-- another tenant's location/building (single-column FKs could not). The
-- locations parent key idx_locations_tenant_id already exists (0001);
-- buildings gets the matching unique parent key below.
--
-- Rollback: scripts/d1-rollback/0011_cow150_editorial_kinds_down.sql

CREATE UNIQUE INDEX IF NOT EXISTS idx_buildings_tenant_id
  ON buildings (tenant_id, id);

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
  -- group_location_id alone is not a valid owner: it pairs with room_type_group_id.
  FOREIGN KEY (tenant_id, group_location_id)
    REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id)
    REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, building_id)
    REFERENCES buildings (tenant_id, id),
  FOREIGN KEY (room_type_id) REFERENCES room_types (id),
  -- Composite room-type-group owner: room_type_groups is keyed by
  -- (tenant_id, location_id, id).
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
  -- group_location_id and room_type_group_id are an all-or-nothing composite owner.
  CHECK ((group_location_id IS NULL) = (room_type_group_id IS NULL)),
  -- Exactly one concrete owner unit per link; kind must name the owner type.
  -- room_type_group_id is not counted separately: it belongs to the composite
  -- unit with group_location_id.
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
      'amenity_content', 'room_amenities', 'room_gallery',
      'location_profile', 'building_content'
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

-- Reverse ownership uniqueness: one editor item per concrete COW-150 owner.
-- Partial indexes keep every pre-existing kind (which may have many drafts
-- per slug/location) untouched. These stop two different slugs from creating
-- separate location_profile/building_content items for the same entity —
-- publishing either would otherwise overwrite the other's canonical profile.
CREATE UNIQUE INDEX IF NOT EXISTS idx_eel_location_profile_owner
  ON editorial_entity_links (tenant_id, location_id)
  WHERE kind = 'location_profile' AND location_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_eel_building_content_owner
  ON editorial_entity_links (tenant_id, building_id)
  WHERE kind = 'building_content' AND building_id IS NOT NULL;

-- Property-scope consistency. Composite FKs prove tenant ownership, but a
-- same-tenant item scoped to property A can still be linked to a building at
-- property B by direct SQL. These guards keep content_items.location_id equal
-- to the linked location (location_profile) and to the linked building's
-- location (building_content) on both insert and update of either side.
CREATE TRIGGER IF NOT EXISTS trg_eel_profile_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id <> NEW.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_eel_profile_scope_update
BEFORE UPDATE OF kind, location_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id <> NEW.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_eel_building_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    JOIN buildings b ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_eel_building_scope_update
BEFORE UPDATE OF kind, building_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    JOIN buildings b ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_content_item_location_scope_update
BEFORE UPDATE OF location_id ON content_items
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    WHERE eel.content_item_id = NEW.id AND eel.tenant_id = NEW.tenant_id
      AND eel.kind = 'location_profile' AND eel.location_id IS NOT NULL
      AND NEW.location_id IS NOT NULL AND NEW.location_id <> eel.location_id
  );
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    JOIN buildings b ON b.id = eel.building_id AND b.tenant_id = NEW.tenant_id
    WHERE eel.content_item_id = NEW.id AND eel.tenant_id = NEW.tenant_id
      AND eel.kind = 'building_content' AND eel.building_id IS NOT NULL
      AND NEW.location_id IS NOT NULL AND NEW.location_id IS NOT b.location_id
  );
END;


-- A building's location can also change after an item links to it; the
-- building_content scope must follow or the update must be rejected.
CREATE TRIGGER IF NOT EXISTS trg_building_location_scope_update
BEFORE UPDATE OF location_id, tenant_id ON buildings
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    JOIN content_items ci
      ON ci.id = eel.content_item_id AND ci.tenant_id = eel.tenant_id
    WHERE eel.building_id = NEW.id AND eel.tenant_id = OLD.tenant_id
      AND eel.kind = 'building_content'
      AND ci.location_id IS NOT NULL
      AND (ci.location_id IS NOT NEW.location_id OR NEW.tenant_id IS NOT OLD.tenant_id)
  );
END;
