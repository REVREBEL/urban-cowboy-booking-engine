-- COW-120: complete the reviewed schema's index names and lookup paths.
-- Replace only equivalent indexes; preserve all unrelated production indexes.
DROP INDEX IF EXISTS idx_content_items_scope_kind_link;
CREATE UNIQUE INDEX IF NOT EXISTS idx_review_content_items_scope_kind
  ON content_items (tenant_id,location_id,id,kind);
DROP INDEX IF EXISTS idx_policy_room_types_tenant_id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_review_room_types_tenant_id
  ON room_types (tenant_id,id);
CREATE INDEX IF NOT EXISTS idx_room_type_reviews_room
  ON room_type_reviews (tenant_id,room_type_id);
