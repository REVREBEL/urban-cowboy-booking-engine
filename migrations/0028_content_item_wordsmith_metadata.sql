-- d1-migration: apply-once
-- Grouping and editable portal-facing title for Wordsmith content records.
-- Neither field changes the stable slug, item ID, revision or published copy.
ALTER TABLE content_items ADD COLUMN group_name TEXT;
ALTER TABLE content_items ADD COLUMN portal_name TEXT;
CREATE INDEX IF NOT EXISTS idx_content_items_wordsmith_group
  ON content_items (tenant_id, group_name, portal_name, id);
