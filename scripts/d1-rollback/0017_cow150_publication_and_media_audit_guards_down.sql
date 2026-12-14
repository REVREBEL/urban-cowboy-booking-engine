DROP TRIGGER IF EXISTS trg_cow150_published_owner_link_delete;
DROP TRIGGER IF EXISTS trg_cow150_active_media_placement_insert;
DROP TRIGGER IF EXISTS trg_cow150_active_media_placement_update;

CREATE TABLE old_media_revisions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('create_new', 'link_existing', 'replace', 'retire', 'set_placement')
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

INSERT INTO old_media_revisions
  (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
   target_table, target_id, actor, note, metadata_json, created_at)
SELECT id, tenant_id, media_asset_id,
       CASE WHEN action = 'remove_placement' THEN 'set_placement' ELSE action END,
       from_version_id, to_version_id, target_table, target_id, actor, note,
       metadata_json, created_at
  FROM media_revisions;

DROP TABLE media_revisions;
ALTER TABLE old_media_revisions RENAME TO media_revisions;
CREATE INDEX idx_media_revisions_asset
  ON media_revisions (tenant_id, media_asset_id, created_at DESC);
CREATE INDEX idx_media_revisions_tenant_action
  ON media_revisions (tenant_id, action, created_at DESC);
