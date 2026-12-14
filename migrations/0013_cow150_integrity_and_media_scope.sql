-- d1-migration: apply-once
-- COW-150: enforce typed editorial ownership, null-safe property scope, and
-- canonical location/building media placement scope at the database boundary.
--
-- Migration 0011 introduced the owner columns and first-generation scope
-- guards. Those guards allowed a new kind to use the wrong owner column and
-- treated NULL item scope as "not mismatched". These forward-only triggers
-- make the owner and property relationship exact for both INSERT and UPDATE.
--
-- Media placement records are the canonical relationship between a location
-- or building and a stable media_assets identity. The source URL and aliases
-- remain on the media registry/version rows; this migration does not rewrite
-- or rehost source files.

DROP TRIGGER IF EXISTS trg_cow150_eel_kind_owner_insert;
DROP TRIGGER IF EXISTS trg_cow150_eel_kind_owner_update;
DROP TRIGGER IF EXISTS trg_cow150_eel_scope_insert;
DROP TRIGGER IF EXISTS trg_cow150_eel_scope_update;

-- Keep owner-kind and scope validation in one trigger so the discriminator
-- error is deterministic and cannot be masked by a later scope predicate.
CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_validate_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND NEW.location_id IS NULL)
     OR (NEW.kind = 'building_content' AND NEW.building_id IS NULL);

  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE NEW.kind = 'location_profile'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN locations l
          ON l.id = NEW.location_id AND l.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND ci.location_id IS l.id
    );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE NEW.kind = 'building_content'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN buildings b
          ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND ci.location_id IS b.location_id
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_validate_update
BEFORE UPDATE ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND NEW.location_id IS NULL)
     OR (NEW.kind = 'building_content' AND NEW.building_id IS NULL);

  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE NEW.kind = 'location_profile'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN locations l
          ON l.id = NEW.location_id AND l.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND ci.location_id IS l.id
    );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE NEW.kind = 'building_content'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN buildings b
          ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND ci.location_id IS b.location_id
    );
END;

-- Revalidate scope if the content item's property changes, including a
-- transition to NULL. IS is deliberately used for NULL-safe equality.
CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_scope_update
BEFORE UPDATE OF location_id, tenant_id ON content_items
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'location_profile'
       AND (
         NEW.tenant_id IS NOT eel.tenant_id
         OR NEW.location_id IS NOT eel.location_id
       )
  );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
      JOIN buildings b
        ON b.id = eel.building_id AND b.tenant_id = eel.tenant_id
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'building_content'
       AND (
         NEW.tenant_id IS NOT eel.tenant_id
         OR b.location_id IS NULL
         OR NEW.location_id IS NOT b.location_id
       )
  );
END;

-- A building cannot be moved to another property or tenant while a
-- building_content item or property-scoped media placement still points to it.
CREATE TRIGGER IF NOT EXISTS trg_cow150_building_scope_update
BEFORE UPDATE OF location_id, tenant_id ON buildings
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
      JOIN content_items ci
        ON ci.id = eel.content_item_id AND ci.tenant_id = eel.tenant_id
     WHERE eel.building_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'building_content'
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.location_id IS NULL
         OR ci.location_id IS NOT NEW.location_id
       )
  );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN media_assets a
        ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id
     WHERE p.tenant_id = OLD.tenant_id
       AND p.target_table = 'buildings'
       AND p.target_id = OLD.id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.location_id IS NULL
         OR a.kind <> 'image'
         OR (a.location_id IS NOT NULL AND a.location_id IS NOT NEW.location_id)
       )
  );
END;

-- Location/building media placements must reference an existing target in the
-- same tenant, an image asset, and either a tenant-wide asset or an asset
-- scoped to the exact target property.
CREATE TRIGGER IF NOT EXISTS trg_cow150_media_placement_scope_insert
BEFORE INSERT ON media_placements
WHEN NEW.target_table IN ('locations', 'buildings')
BEGIN
  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'locations'
    AND NOT EXISTS (
      SELECT 1
        FROM locations l
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE l.id = NEW.target_id
         AND l.tenant_id = NEW.tenant_id
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS l.id)
    );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'buildings'
    AND NOT EXISTS (
      SELECT 1
        FROM buildings b
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE b.id = NEW.target_id
         AND b.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS b.location_id)
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_media_placement_scope_update
BEFORE UPDATE OF tenant_id, media_asset_id, target_table, target_id, placement_type ON media_placements
WHEN NEW.target_table IN ('locations', 'buildings')
BEGIN
  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'locations'
    AND NOT EXISTS (
      SELECT 1
        FROM locations l
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE l.id = NEW.target_id
         AND l.tenant_id = NEW.tenant_id
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS l.id)
    );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'buildings'
    AND NOT EXISTS (
      SELECT 1
        FROM buildings b
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE b.id = NEW.target_id
         AND b.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS b.location_id)
    );
END;

-- Moving an asset to another property must not invalidate existing location or
-- building placements. Tenant-wide assets remain valid for either target.
CREATE TRIGGER IF NOT EXISTS trg_cow150_media_asset_scope_update
BEFORE UPDATE OF tenant_id, location_id, kind ON media_assets
BEGIN
  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN locations l
        ON p.target_table = 'locations'
       AND l.id = p.target_id AND l.tenant_id = p.tenant_id
     WHERE p.media_asset_id = OLD.id
       AND p.tenant_id = OLD.tenant_id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.kind <> 'image'
         OR (NEW.location_id IS NOT NULL AND NEW.location_id IS NOT l.id)
       )
  );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN buildings b
        ON p.target_table = 'buildings'
       AND b.id = p.target_id AND b.tenant_id = p.tenant_id
     WHERE p.media_asset_id = OLD.id
       AND p.tenant_id = OLD.tenant_id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.kind <> 'image'
         OR b.location_id IS NULL
         OR (NEW.location_id IS NOT NULL AND NEW.location_id IS NOT b.location_id)
       )
  );
END;
