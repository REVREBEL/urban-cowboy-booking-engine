-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-158 Extras and Upgrades merchandising contract.
--
-- Aligns the canonical `extras`, `location_extras` and `upgrades` tables with
-- the owner-approved M4 v12 target (D01/D10, docs/admin-blueprint/v2.9):
--
--   * extras.status is constrained to draft/published/archived;
--   * extras.quantity_cap can never be negative;
--   * extras.icon_media_asset_id is a tenant-scoped media reference;
--   * location_extras carries updated_at and lookup indexes for scoped reads;
--   * upgrades.status is constrained and its location/media references are
--     tenant-scoped composite keys.
--
-- Mews remains the only live availability/price authority. These tables carry
-- editorial merchandising and stable Mews product references only; no column
-- here can supply a price or availability. `mews_product_id` is deliberately
-- NOT unique: several merchandising cards may alias one Mews product (for
-- example Celebration Cake and S'mores Kit share a product today), and the
-- guest flow books each Mews product at most once.
--
-- SQLite cannot add CHECK or composite FK constraints in place, so `extras`
-- and `upgrades` are rebuilt. Both are referenced by editorial_entity_links and
-- (for extras) location_extras. Rather than disabling foreign keys, this
-- migration parks the referencing child rows in transaction-local tables,
-- swaps the parent, and restores the rows before COMMIT. The whole file is one
-- transaction, so a failure restores every table and row.
--
-- Preflight (run read-only before the remote apply): every extras.status is
-- already draft/published/archived, every quantity_cap >= 0, and every
-- non-null icon_media_asset_id / upgrades.media_asset_id / upgrades.location_id
-- resolves to a same-tenant parent row. Historical media imports may leave
-- orphaned asset ids: quarantine them to NULL with a recorded audit, never
-- invent a parent.
--
-- Rollback: scripts/d1-rollback/0019_cow158_extras_upgrades_merchandising_down.sql

-- ---------------------------------------------------------------------------
-- extras
-- ---------------------------------------------------------------------------
CREATE TABLE cow158_extras_new (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  long_description TEXT,
  mews_product_id TEXT,
  icon_media_asset_id TEXT,
  quantity_cap INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  item_name TEXT,
  short_description TEXT,
  slug TEXT,
  enable_quantity INTEGER CHECK (enable_quantity IN (0,1)),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, icon_media_asset_id) REFERENCES media_assets (tenant_id, id),
  CHECK (status IN ('draft','published','archived')),
  CHECK (quantity_cap IS NULL OR quantity_cap >= 0),
  CHECK (quantity_cap IS NULL OR quantity_cap = CAST(quantity_cap AS INTEGER))
);

INSERT INTO cow158_extras_new (
  id, tenant_id, name, long_description, mews_product_id, icon_media_asset_id,
  quantity_cap, sort_order, status, created_at, updated_at, item_name,
  short_description, slug, enable_quantity
)
SELECT
  id, tenant_id, name, long_description, mews_product_id, icon_media_asset_id,
  quantity_cap, sort_order, status, created_at, updated_at, item_name,
  short_description, slug, enable_quantity
FROM extras;

-- Park every child row that references an extra, so extras can be swapped.
-- The whole file runs in one transaction: if any later statement fails, the
-- drop/rename/restore sequence rolls back and the original rows return.
CREATE TABLE cow158_extra_links_parked AS
SELECT * FROM editorial_entity_links WHERE extra_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE extra_id IS NOT NULL;

CREATE TABLE cow158_location_extras_parked AS
SELECT tenant_id, location_id, extra_id FROM location_extras;
DROP TABLE location_extras;

DROP TABLE extras;
ALTER TABLE cow158_extras_new RENAME TO extras;

CREATE INDEX idx_extras_status_sort ON extras (tenant_id, status, sort_order, id);
-- Required parent key for location_extras(tenant_id, extra_id) -> extras.
-- The PRIMARY KEY is id only, so this unique index is not redundant.
CREATE UNIQUE INDEX idx_extras_tenant_id ON extras (tenant_id, id);
CREATE INDEX idx_extras_tenant_mews_product ON extras (tenant_id, mews_product_id)
  WHERE mews_product_id IS NOT NULL;

-- Rebuild the property assignments against the new extras table.
CREATE TABLE location_extras (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, location_id, extra_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, extra_id) REFERENCES extras (tenant_id, id)
);
INSERT INTO location_extras (updated_at, tenant_id, location_id, extra_id)
SELECT datetime('now'), tenant_id, location_id, extra_id FROM cow158_location_extras_parked;
DROP TABLE cow158_location_extras_parked;

INSERT INTO editorial_entity_links SELECT * FROM cow158_extra_links_parked;
DROP TABLE cow158_extra_links_parked;

-- Child-side lookup: "which properties is this extra assigned to?" and the
-- tenant-wide published read both start from extra_id.
CREATE INDEX idx_location_extras_tenant_extra ON location_extras (tenant_id, extra_id);
CREATE INDEX idx_location_extras_tenant_location ON location_extras (tenant_id, location_id);

-- ---------------------------------------------------------------------------
-- upgrades
-- ---------------------------------------------------------------------------
CREATE TABLE cow158_upgrades_new (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  description TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  audience_rule TEXT,
  room_rule TEXT,
  media_asset_id TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  CHECK (status IN ('draft','published','archived'))
);

INSERT INTO cow158_upgrades_new (
  id, tenant_id, location_id, name, description, priority, audience_rule,
  room_rule, media_asset_id, status, created_at, updated_at
)
SELECT
  id, tenant_id, location_id, name, description, priority, audience_rule,
  room_rule, media_asset_id, status, created_at, updated_at
FROM upgrades;

CREATE TABLE cow158_upgrade_links_parked AS
SELECT * FROM editorial_entity_links WHERE upgrade_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE upgrade_id IS NOT NULL;

DROP TABLE upgrades;
ALTER TABLE cow158_upgrades_new RENAME TO upgrades;

INSERT INTO editorial_entity_links SELECT * FROM cow158_upgrade_links_parked;
DROP TABLE cow158_upgrade_links_parked;

CREATE INDEX idx_upgrades_tenant_status_created ON upgrades (tenant_id, status, created_at);
CREATE INDEX idx_upgrades_tenant_status_priority ON upgrades (tenant_id, status, priority DESC, id);
CREATE INDEX idx_upgrades_tenant_location ON upgrades (tenant_id, location_id);
