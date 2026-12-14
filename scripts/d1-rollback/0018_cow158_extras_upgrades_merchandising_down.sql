-- COW-158 rollback: restore the pre-0018 extras, location_extras and upgrades
-- shapes.
--
-- This is a compensating rebuild, not an edit of the applied migration. It
-- removes the COW-158 CHECK/composite-FK constraints and location_extras
-- updated_at while preserving every row. The same child-parking swap as the
-- forward migration keeps foreign keys enabled for the whole transaction.
--
-- Run only after fencing writes, and verify with PRAGMA foreign_key_check and
-- integrity_check before reopening. Constraints cannot be "dropped" in place
-- in SQLite, so this file must run as one transaction.

BEGIN;

-- ---------------------------------------------------------------------------
-- extras (pre-0018 shape)
-- ---------------------------------------------------------------------------
CREATE TABLE cow158_extras_down (
  id TEXT PRIMARY KEY,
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
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

INSERT INTO cow158_extras_down (
  id, tenant_id, name, long_description, mews_product_id, icon_media_asset_id,
  quantity_cap, sort_order, status, created_at, updated_at, item_name,
  short_description, slug, enable_quantity
)
SELECT
  id, tenant_id, name, long_description, mews_product_id, icon_media_asset_id,
  quantity_cap, sort_order, status, created_at, updated_at, item_name,
  short_description, slug, enable_quantity
FROM extras;

CREATE TABLE cow158_extra_links_down AS
SELECT * FROM editorial_entity_links WHERE extra_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE extra_id IS NOT NULL;

CREATE TABLE cow158_location_extras_down AS
SELECT tenant_id, location_id, extra_id FROM location_extras;
DROP TABLE location_extras;

DROP TABLE extras;
ALTER TABLE cow158_extras_down RENAME TO extras;

CREATE INDEX idx_extras_status_sort ON extras (tenant_id,status,sort_order,id);
CREATE UNIQUE INDEX idx_extras_tenant_id ON extras (tenant_id,id);

CREATE TABLE location_extras (
  tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,location_id,extra_id),
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY (tenant_id,extra_id) REFERENCES extras(tenant_id,id)
);
INSERT INTO location_extras (tenant_id, location_id, extra_id)
SELECT tenant_id, location_id, extra_id FROM cow158_location_extras_down;
DROP TABLE cow158_location_extras_down;

INSERT INTO editorial_entity_links SELECT * FROM cow158_extra_links_down;
DROP TABLE cow158_extra_links_down;

-- ---------------------------------------------------------------------------
-- upgrades (pre-0018 shape)
-- ---------------------------------------------------------------------------
CREATE TABLE cow158_upgrades_down (
  id TEXT PRIMARY KEY,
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
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id)
);

INSERT INTO cow158_upgrades_down (
  id, tenant_id, location_id, name, description, priority, audience_rule,
  room_rule, media_asset_id, status, created_at, updated_at
)
SELECT
  id, tenant_id, location_id, name, description, priority, audience_rule,
  room_rule, media_asset_id, status, created_at, updated_at
FROM upgrades;

CREATE TABLE cow158_upgrade_links_down AS
SELECT * FROM editorial_entity_links WHERE upgrade_id IS NOT NULL;
DELETE FROM editorial_entity_links WHERE upgrade_id IS NOT NULL;

DROP TABLE upgrades;
ALTER TABLE cow158_upgrades_down RENAME TO upgrades;

INSERT INTO editorial_entity_links SELECT * FROM cow158_upgrade_links_down;
DROP TABLE cow158_upgrade_links_down;

CREATE INDEX idx_upgrades_tenant_status_created ON upgrades (tenant_id, status, created_at);

COMMIT;
