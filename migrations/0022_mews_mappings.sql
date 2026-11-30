-- COW-124: location-scoped Mews -> Urban Cowboy CMS mappings.
-- Schema only: no backfill, provider sync, or runtime behavior changes.
-- An absent row represents an unmapped CMS entity; a stale row needs revalidation.
CREATE TABLE IF NOT EXISTS mews_mappings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('room_type', 'extra', 'rate')),
  mews_id TEXT NOT NULL CHECK (length(trim(mews_id)) > 0),
  mews_name TEXT NOT NULL CHECK (length(trim(mews_name)) > 0),
  internal_id TEXT NOT NULL CHECK (length(trim(internal_id)) > 0),
  internal_name TEXT NOT NULL CHECK (length(trim(internal_name)) > 0),
  mapping_status TEXT NOT NULL DEFAULT 'mapped' CHECK (mapping_status IN ('mapped', 'stale')),
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, location_id, type, mews_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_mews_mappings_internal
  ON mews_mappings (tenant_id, location_id, type, internal_id);
CREATE INDEX IF NOT EXISTS idx_mews_mappings_lookup
  ON mews_mappings (tenant_id, location_id, type, mapping_status);
