-- d1-migration: apply-once
-- COW-150: keep content_items.kind and editorial_entity_links.kind identical.
--
-- Migration 0014 enforces the kind's owner column and exact property scope.
-- This additional guard prevents direct SQL from pairing a correctly shaped
-- owner link with a content item of a different editorial kind, or changing
-- the content item's kind after its owner link has been created.

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_item_kind_insert
BEFORE INSERT ON editorial_entity_links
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

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_kind_update
BEFORE UPDATE OF kind ON content_items
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND NEW.kind IS NOT eel.kind
  );
END;
