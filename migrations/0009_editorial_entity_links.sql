-- COW-149: shared editorial drafts - one concrete owner per editor item.
--
-- editorial_entity_links binds a content_items draft to the concrete entity it
-- edits (room type, amenity, location, building, event, rate, ...). Exactly one
-- owner column may be populated per row, so an editor item always has a single
-- structured owner and there is no independent second published master.
--
-- All DDL is IF NOT EXISTS and the migration is idempotent: the migration runner
-- replays non-apply-once migrations, so this must be safe to apply twice.
--
-- Same-tenant ownership: the foreign keys below reference owner tables by their
-- global id (the composite (tenant_id, id) indexes on those tables are created
-- later in the migration chain, so composite FKs cannot be declared here).
-- Same-tenant ownership is therefore enforced transactionally by the server in
-- createEditorDraft (assertOwnerInTenant), which rejects any owner row that does
-- not belong to the item's tenant_id. group_location_id and activity_id have no
-- tenant-scoped owner table in the active schema and are rejected outright.
-- Rollback: scripts/d1-rollback/0009_editorial_entity_links_down.sql

CREATE TABLE IF NOT EXISTS editorial_entity_links (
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
  activity_id TEXT,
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
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (building_id) REFERENCES buildings (id),
  FOREIGN KEY (room_type_id) REFERENCES room_types (id),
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
  -- Exactly one concrete owner column per link; kind must name the owner type.
  CHECK (
    (group_location_id IS NOT NULL) + (location_id IS NOT NULL) +
    (building_id IS NOT NULL) + (room_type_id IS NOT NULL) +
    (room_type_group_id IS NOT NULL) + (amenity_id IS NOT NULL) +
    (policy_definition_id IS NOT NULL) + (activity_id IS NOT NULL) +
    (rate_id IS NOT NULL) + (extra_id IS NOT NULL) +
    (outlet_id IS NOT NULL) + (event_id IS NOT NULL) +
    (upgrade_id IS NOT NULL) + (icon_id IS NOT NULL) +
    (rate_theme_id IS NOT NULL) + (setting_id IS NOT NULL) +
    (copy_id IS NOT NULL) = 1
  ),
  CHECK (
    kind IN (
      'rate_card', 'add_on', 'event', 'offer', 'upgrade', 'policy',
      'instagram', 'outlet', 'site_settings',
      'amenity_content', 'room_amenities', 'room_gallery'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_editorial_entity_links_item
  ON editorial_entity_links (tenant_id, content_item_id);
CREATE INDEX IF NOT EXISTS idx_editorial_entity_links_owner
  ON editorial_entity_links (tenant_id, kind, content_item_id);
