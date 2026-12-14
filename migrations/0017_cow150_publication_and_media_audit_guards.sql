-- d1-migration: apply-once
-- COW-150: close publication-owner deletion, retired-media race, and placement audit gaps.

CREATE TRIGGER IF NOT EXISTS trg_cow150_published_owner_link_delete
BEFORE DELETE ON editorial_entity_links
WHEN OLD.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
     WHERE ci.id = OLD.content_item_id
       AND ci.tenant_id = OLD.tenant_id
       AND ci.status = 'published'
       AND ci.kind = OLD.kind
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_active_media_placement_insert
BEFORE INSERT ON media_placements
BEGIN
  SELECT RAISE(ABORT, 'media_asset_retired')
  WHERE NOT EXISTS (
    SELECT 1 FROM media_assets a
    LEFT JOIN media_assets_metadata md
      ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
    WHERE a.id = NEW.media_asset_id
      AND a.tenant_id = NEW.tenant_id
      AND COALESCE(md.status, 'active') = 'active'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_active_media_placement_update
BEFORE UPDATE OF media_asset_id, tenant_id ON media_placements
BEGIN
  SELECT RAISE(ABORT, 'media_asset_retired')
  WHERE NOT EXISTS (
    SELECT 1 FROM media_assets a
    LEFT JOIN media_assets_metadata md
      ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
    WHERE a.id = NEW.media_asset_id
      AND a.tenant_id = NEW.tenant_id
      AND COALESCE(md.status, 'active') = 'active'
  );
END;

-- Add an explicit audit action for removing/replacing a canonical placement.
-- Preserve every existing media revision and both query indexes.
CREATE TABLE new_media_revisions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('create_new', 'link_existing', 'replace', 'retire', 'set_placement', 'remove_placement')
  ),
  from_version_id TEXT,
  to_version_id TEXT,
  target_table TEXT,
  target_id TEXT,
  actor TEXT,
  note TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY (from_version_id) REFERENCES media_versions (id),
  FOREIGN KEY (to_version_id) REFERENCES media_versions (id)
);

INSERT INTO new_media_revisions
  (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
   target_table, target_id, actor, note, metadata_json, created_at)
SELECT id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
       target_table, target_id, actor, note, metadata_json, created_at
  FROM media_revisions;

DROP TABLE media_revisions;
ALTER TABLE new_media_revisions RENAME TO media_revisions;

CREATE INDEX idx_media_revisions_asset
  ON media_revisions (tenant_id, media_asset_id, created_at DESC);
CREATE INDEX idx_media_revisions_tenant_action
  ON media_revisions (tenant_id, action, created_at DESC);
