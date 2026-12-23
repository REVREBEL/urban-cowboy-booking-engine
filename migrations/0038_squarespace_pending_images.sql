-- d1-migration: apply-once
-- COW-186 pending image bindings for async upload retry safety.
--
-- When an upload times out (budget exhausted), the provider returns a pending
-- image ID. The client retries with that ID and the same file. To prevent a
-- different file being registered against the original provider image, we bind
-- the pending image ID to the original file's SHA-256 at the point of timeout.
-- On retry, we validate the SHA-256 matches before registering.
--
-- Entries auto-expire after 24 hours via a cleanup job (or manual cleanup).

CREATE TABLE squarespace_pending_images (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  pending_image_id TEXT NOT NULL CHECK (length(trim(pending_image_id)) > 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  squarespace_product_id TEXT NOT NULL CHECK (length(trim(squarespace_product_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, pending_image_id)
);

CREATE INDEX idx_squarespace_pending_images_expires
  ON squarespace_pending_images(expires_at);

-- Register in schema catalog
INSERT INTO schema_tables(tenant_id,table_name,display_name,description)
SELECT id,'squarespace_pending_images','Squarespace Pending Images',
  'Temporary bindings of provider pending image IDs to file content hashes for safe retry.'
FROM tenants;

INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_pending_images','pending_image_id','Pending Image ID',10 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_pending_images','sha256','SHA-256',20 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_pending_images','squarespace_product_id','Squarespace Product',30 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_pending_images','created_at','Created At',40 FROM tenants;
INSERT INTO schema_fields(tenant_id,table_name,field_name,label,sort_order)
SELECT id,'squarespace_pending_images','expires_at','Expires At',50 FROM tenants;
