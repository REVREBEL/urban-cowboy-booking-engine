DROP TRIGGER IF EXISTS trg_cow150_content_item_owner_required_publish;
DROP TRIGGER IF EXISTS trg_cow150_content_item_owner_required_insert;
DROP TRIGGER IF EXISTS trg_cow150_eel_item_kind_update;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_item_kind_update
BEFORE UPDATE OF kind, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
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
