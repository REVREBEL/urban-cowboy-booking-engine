-- d1-migration: apply-once
-- COW-120: replace the temporary rates/extras compatibility views with the
-- physically consolidated tables approved in the local review database.
-- Do not delete or rewrite IDs, rate card settings, rate policies, or extra assignments.
-- Existing transactional Mews authority is unchanged.

-- Rates: SQLite automatically rewrites existing child foreign keys to "rates"
-- when offers is renamed; rate_content is merged before it is removed.
DROP VIEW rates;
ALTER TABLE offers RENAME TO rates;
ALTER TABLE rates ADD COLUMN eyebrow TEXT;
ALTER TABLE rates ADD COLUMN long_description TEXT;
UPDATE rates SET
  eyebrow = (SELECT c.eyebrow FROM rate_content c WHERE c.tenant_id = rates.tenant_id AND c.rate_id = rates.id),
  long_description = (SELECT c.long_description FROM rate_content c WHERE c.tenant_id = rates.tenant_id AND c.rate_id = rates.id)
WHERE EXISTS (SELECT 1 FROM rate_content c WHERE c.tenant_id = rates.tenant_id AND c.rate_id = rates.id);
DROP TABLE rate_content;
DROP INDEX IF EXISTS idx_policy_offers_tenant_id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_review_rates_tenant_id ON rates (tenant_id, id);

-- Extras: rebuild the physical table to match the reviewed design. The old
-- location_id is preserved in location_extras rather than on the shared item.
DROP VIEW extras;
CREATE TABLE extras (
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
INSERT INTO extras (
  id,tenant_id,name,long_description,mews_product_id,icon_media_asset_id,
  quantity_cap,sort_order,status,created_at,updated_at,
  item_name,short_description,slug,enable_quantity
)
SELECT a.id,a.tenant_id,a.name,a.description,a.mews_product_id,a.icon_media_asset_id,
       a.quantity_cap,a.sort_order,a.status,a.created_at,a.updated_at,
       c.item_name,c.short_description,c.slug,c.enable_quantity
FROM add_ons a
LEFT JOIN extra_content c ON c.tenant_id = a.tenant_id AND c.extra_id = a.id;
CREATE UNIQUE INDEX idx_review_extras_tenant_id ON extras (tenant_id,id);
CREATE INDEX idx_review_extras_status_sort ON extras (tenant_id,status,sort_order,id);

-- Stage location assignments, including old direct location IDs, before
-- dropping the old child table. This also preserves zero-assignment extras.
CREATE TABLE _migration_location_extras (
  tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,location_id,extra_id)
);
INSERT INTO _migration_location_extras SELECT tenant_id,location_id,extra_id FROM location_extras;
INSERT OR IGNORE INTO _migration_location_extras
  SELECT tenant_id,location_id,id FROM add_ons WHERE location_id IS NOT NULL;
DROP TABLE location_extras;
DROP TABLE extra_content;
DROP TABLE add_ons;
CREATE TABLE location_extras (
  tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,location_id,extra_id),
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY (tenant_id,extra_id) REFERENCES extras(tenant_id,id)
);
INSERT INTO location_extras SELECT tenant_id,location_id,extra_id FROM _migration_location_extras;
DROP TABLE _migration_location_extras;

-- Existing old-source provenance points at the same stable IDs.
UPDATE content_provenance SET target_table='extras'
WHERE target_table='add_ons'
  AND NOT EXISTS (
    SELECT 1 FROM content_provenance p
    WHERE p.tenant_id=content_provenance.tenant_id
      AND p.target_table='extras' AND p.target_id=content_provenance.target_id
  );
