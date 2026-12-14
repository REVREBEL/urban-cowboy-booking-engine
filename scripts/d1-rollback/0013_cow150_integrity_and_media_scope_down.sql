-- Recreate the four legacy trigger names explicitly dropped by 0013. These
-- retain the pre-0013 permissive NULL-scope semantics for rollback parity.
CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_kind_owner_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND (NEW.location_id IS NULL OR NEW.building_id IS NOT NULL))
     OR (NEW.kind = 'building_content' AND (NEW.building_id IS NULL OR NEW.location_id IS NOT NULL));
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_kind_owner_update
BEFORE UPDATE OF kind, location_id, building_id ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND (NEW.location_id IS NULL OR NEW.building_id IS NOT NULL))
     OR (NEW.kind = 'building_content' AND (NEW.building_id IS NULL OR NEW.location_id IS NOT NULL));
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
     WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
       AND ci.location_id IS NOT NULL
       AND ((NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL AND ci.location_id <> NEW.location_id)
         OR (NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM buildings b WHERE b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
             AND b.location_id IS ci.location_id
         )))
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_scope_update
BEFORE UPDATE OF kind, location_id, building_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
     WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
       AND ci.location_id IS NOT NULL
       AND ((NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL AND ci.location_id <> NEW.location_id)
         OR (NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM buildings b WHERE b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
             AND b.location_id IS ci.location_id
         )))
  );
END;

DROP TRIGGER IF EXISTS trg_cow150_media_asset_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_media_placement_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_media_placement_scope_insert;
DROP TRIGGER IF EXISTS trg_cow150_building_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_content_item_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_eel_validate_update;
DROP TRIGGER IF EXISTS trg_cow150_eel_validate_insert;

-- Restore the pre-0013 scope guards from migration 0011. The down migration
-- must leave the database with its original protection after dropping the
-- stricter COW-150 triggers.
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
