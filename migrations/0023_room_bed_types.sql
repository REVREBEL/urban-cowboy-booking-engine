-- COW: normalized bed-type catalog and room-type bed assignments.
-- Additive only: preserve legacy room_types.bed_type_source_id and number_of_beds.
CREATE UNIQUE INDEX IF NOT EXISTS idx_room_types_tenant_id ON room_types (tenant_id, id);

CREATE TABLE IF NOT EXISTS bed_types (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  source_system TEXT,
  source_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  UNIQUE (tenant_id, source_system, source_id)
);

CREATE TABLE IF NOT EXISTS room_type_beds (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  bed_type_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, room_type_id, bed_type_id),
  FOREIGN KEY (tenant_id, room_type_id) REFERENCES room_types (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, bed_type_id) REFERENCES bed_types (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_room_type_beds_by_type
  ON room_type_beds (tenant_id, bed_type_id, room_type_id);
