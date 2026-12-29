-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-120: fold amenity_editorial into the canonical amenities table and
-- enforce the reviewed type/category foreign keys. D1 must execute this entire
-- migration atomically (deferred NO ACTION constraints for existing dependents).
PRAGMA defer_foreign_keys = ON;

-- The portal previously wrote editorial overrides to a separate table. Prefer
-- that saved value only if it is newer than the structured amenities version.
UPDATE amenities SET
  short_name = CASE WHEN (SELECT e.updated_at FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) > COALESCE(updated_at,'')
    THEN (SELECT e.short_name FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) ELSE short_name END,
  short_description = CASE WHEN (SELECT e.updated_at FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) > COALESCE(updated_at,'')
    THEN (SELECT e.short_description FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) ELSE short_description END,
  long_description = CASE WHEN (SELECT e.updated_at FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) > COALESCE(updated_at,'')
    THEN (SELECT e.long_description FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) ELSE long_description END,
  active = CASE WHEN (SELECT e.updated_at FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id) > COALESCE(updated_at,'')
    THEN COALESCE((SELECT e.active FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id),active,1)
    ELSE COALESCE(active,1) END,
  updated_at = MAX(COALESCE(updated_at,''),COALESCE((SELECT e.updated_at FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id),''))
WHERE EXISTS (SELECT 1 FROM amenity_editorial e WHERE e.amenity_id=amenities.id AND e.tenant_id=amenities.tenant_id);
DROP TABLE amenity_editorial;

CREATE TABLE amenities_next (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_headline TEXT,
  benefit_body TEXT,
  slug TEXT,
  type_id TEXT,
  category_id TEXT,
  global_amenity INTEGER CHECK (global_amenity IN (0,1)),
  image_name TEXT,
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id,type_id) REFERENCES amenity_types(tenant_id,id),
  FOREIGN KEY (tenant_id,category_id) REFERENCES amenity_categories(tenant_id,id),
  UNIQUE (tenant_id,id)
);
INSERT INTO amenities_next (
  id,tenant_id,name,short_name,short_description,long_description,
  benefit_headline,benefit_body,slug,type_id,category_id,global_amenity,
  image_name,image_path,active,sort_order,created_at,updated_at
)
SELECT id,tenant_id,name,short_name,short_description,long_description,
       benefit_headline,benefit_body,slug,type_id,category_id,global_amenity,
       image_name,image_path,COALESCE(active,1),sort_order,created_at,updated_at
FROM amenities;
DROP TABLE amenities;
ALTER TABLE amenities_next RENAME TO amenities;
CREATE INDEX idx_amenities_tenant_sort ON amenities (tenant_id,sort_order,id);

-- D1 can retain a deferred DROP TABLE violation counter even after the parent
-- is recreated under its original name. Assert actual constraints are clean
-- before clearing that counter and closing the migration transaction.
CREATE TABLE _migration_fk_integrity (violations INTEGER NOT NULL CHECK (violations=0));
INSERT INTO _migration_fk_integrity SELECT COUNT(*) FROM pragma_foreign_key_check;
DROP TABLE _migration_fk_integrity;
PRAGMA defer_foreign_keys = OFF;
