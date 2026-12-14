-- d1-migration: apply-once
-- COW-150: prevent owner-kind drift and ownerless published property editors.
--
-- A COW-150 content item is created as draft before its editorial owner link
-- is inserted in the same D1 batch. Therefore owner existence is enforced at
-- publication, while kind parity is enforced on every owner-link mutation.

DROP TRIGGER IF EXISTS trg_cow150_eel_item_kind_update;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_item_kind_update
BEFORE UPDATE OF kind, content_item_id, tenant_id ON editorial_entity_links
WHEN OLD.kind IN ('location_profile', 'building_content')
  OR NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE NOT EXISTS (
    SELECT 1
      FROM content_items ci
     WHERE ci.id = NEW.content_item_id
       AND ci.tenant_id = NEW.tenant_id
       AND ci.kind IS NEW.kind
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_owner_required_insert
BEFORE INSERT ON content_items
WHEN NEW.status = 'published'
  AND NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE NOT EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = NEW.id
       AND eel.tenant_id = NEW.tenant_id
       AND eel.kind = NEW.kind
       AND (
         (NEW.kind = 'location_profile' AND eel.location_id IS NOT NULL AND eel.building_id IS NULL)
         OR
         (NEW.kind = 'building_content' AND eel.building_id IS NOT NULL AND eel.location_id IS NULL)
       )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_owner_required_publish
BEFORE UPDATE OF status, kind ON content_items
WHEN NEW.status = 'published'
  AND NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE NOT EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = NEW.id
       AND eel.tenant_id = NEW.tenant_id
       AND eel.kind = NEW.kind
       AND (
         (NEW.kind = 'location_profile' AND eel.location_id IS NOT NULL AND eel.building_id IS NULL)
         OR
         (NEW.kind = 'building_content' AND eel.building_id IS NOT NULL AND eel.location_id IS NULL)
       )
  );
END;
