-- d1-migration: apply-once
-- COW-186 Squarespace room-type product mapping.
--
-- The approved Squarespace 7.1 Commerce image destination is one hidden,
-- non-selling SERVICE product per room type (grouped by building). The room
-- type's Mews UUID is stored as the product SKU and is the stable mapping key.
--
-- The Worker never creates products and never syncs the catalog. This table
-- only records the reconciliation of the pre-built production products, and is
-- populated by the reviewed backfill script
-- (scripts/sync-squarespace-products.mjs), never from a guest-facing request.
-- All runtime mutations are owned by the authorized Worker write layer.

CREATE TABLE squarespace_room_products (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
  mews_sku TEXT NOT NULL CHECK (length(trim(mews_sku)) > 0),
  squarespace_product_id TEXT NOT NULL CHECK (length(trim(squarespace_product_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, room_type_id),
  -- The mapping key is the immutable Mews room category id; a SKU can map to at
  -- most one room type per tenant, and one product can hold images for at most
  -- one room type per tenant. Both directions are unique so a mis-keyed backfill
  -- row cannot silently steal another room's product.
  UNIQUE (tenant_id, mews_sku),
  UNIQUE (tenant_id, squarespace_product_id)
);

CREATE INDEX idx_squarespace_room_products_room_type
  ON squarespace_room_products(tenant_id, room_type_id);

-- Register the mapping table in the active tenant-scoped schema catalog.
INSERT INTO schema_tables(tenant_id,table_name,display_name,description)
SELECT id,'squarespace_room_products','Squarespace Room Products',
  'Maps each room type to its hidden Squarespace SERVICE product (image container) via the Mews SKU.'
FROM tenants;

INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_room_products','room_type_id','Room Type',10 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_room_products','mews_sku','Mews SKU',20 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_room_products','squarespace_product_id','Squarespace Product',30 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_room_products','created_at','Created At',40 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_room_products','updated_at','Updated At',50 FROM tenants;
