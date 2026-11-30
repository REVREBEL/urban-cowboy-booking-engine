-- Shared, tenant-scoped Admin Portal help text; not physical SQLite column comments.
-- Additive metadata only: no application tables or records are modified.
CREATE TABLE IF NOT EXISTS schema_tables (
  tenant_id TEXT NOT NULL,
  table_name TEXT NOT NULL CHECK (length(trim(table_name)) > 0),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  description TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, table_name),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE IF NOT EXISTS schema_fields (
  tenant_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  field_name TEXT NOT NULL CHECK (length(trim(field_name)) > 0),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  description TEXT,
  tooltip TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, table_name, field_name),
  FOREIGN KEY (tenant_id, table_name)
    REFERENCES schema_tables (tenant_id, table_name) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_schema_fields_display_order
  ON schema_fields (tenant_id, table_name, sort_order, field_name);

-- Seed immediately useful descriptions without inventing provider identities.
INSERT OR IGNORE INTO schema_tables (tenant_id, table_name, display_name, description)
  SELECT id, 'room_types', 'Room Types',
    'Booking Engine accommodation categories and their guest-facing merchandising details.'
  FROM tenants;
INSERT OR IGNORE INTO schema_tables (tenant_id, table_name, display_name, description)
  SELECT id, 'bed_types', 'Bed Types',
    'Reusable bed classifications that can be assigned to room types.'
  FROM tenants;
INSERT OR IGNORE INTO schema_tables (tenant_id, table_name, display_name, description)
  SELECT id, 'room_type_beds', 'Room Type Beds',
    'Bed-type assignments and quantities for each accommodation category.'
  FROM tenants;
INSERT OR IGNORE INTO schema_tables (tenant_id, table_name, display_name, description)
  SELECT id, 'mews_mappings', 'Mews Mappings',
    'Property-scoped links between Mews records and internal Booking Engine records.'
  FROM tenants;

INSERT OR IGNORE INTO schema_fields (tenant_id, table_name, field_name, label, description, tooltip, sort_order)
  SELECT id, 'room_types', 'name', 'Room Name',
    'Name stored on the internal accommodation category.',
    'The Booking Engine can present a name that differs from the name in Mews.', 10
  FROM tenants;
INSERT OR IGNORE INTO schema_fields (tenant_id, table_name, field_name, label, description, tooltip, sort_order)
  SELECT id, 'room_types', 'mews_room_category_id', 'Legacy Mews Room Category ID',
    'Existing direct Mews identifier retained during mapping migration.',
    'Use the Mews mapping registry when it becomes authoritative; do not change the internal room type ID.', 20
  FROM tenants;
INSERT OR IGNORE INTO schema_fields (tenant_id, table_name, field_name, label, description, tooltip, sort_order)
  SELECT id, 'bed_types', 'name', 'Bed Type',
    'Reusable label identifying a bed classification.',
    'Select an existing bed type, or create a reusable type before assigning beds to rooms.', 10
  FROM tenants;
INSERT OR IGNORE INTO schema_fields (tenant_id, table_name, field_name, label, description, tooltip, sort_order)
  SELECT id, 'room_type_beds', 'quantity', 'Number of Beds',
    'Quantity of the selected bed type assigned to the room type.',
    'For a room containing one king bed and one queen bed, create two bed-type assignments with quantity 1 each.', 10
  FROM tenants;
INSERT OR IGNORE INTO schema_fields (tenant_id, table_name, field_name, label, description, tooltip, sort_order)
  SELECT id, 'mews_mappings', 'mews_id', 'Mews ID',
    'Identifier provided by Mews for the selected property and record type.',
    'Choose a Mews record from the matching property; this ID does not replace the Booking Engine record ID.', 10
  FROM tenants;
INSERT OR IGNORE INTO schema_fields (tenant_id, table_name, field_name, label, description, tooltip, sort_order)
  SELECT id, 'mews_mappings', 'internal_id', 'Booking Engine ID',
    'Stable identifier of the mapped internal record.',
    'Preserve this ID when changing the linked Mews record.', 20
  FROM tenants;
