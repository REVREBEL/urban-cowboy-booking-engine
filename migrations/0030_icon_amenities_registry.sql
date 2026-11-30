-- d1-migration: apply-once
-- d1-migration: transaction-required
-- Canonical feature/icon registry; preserve pre-existing room/hotspot foreign keys.
PRAGMA defer_foreign_keys=ON;
ALTER TABLE amenities RENAME TO amenities_features;
ALTER TABLE amenities_features ADD COLUMN is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1));
ALTER TABLE amenities_features ADD COLUMN icon_id TEXT REFERENCES icons(id);
-- When existing records had location rows, the selected locations remain explicit.
UPDATE amenities_features SET is_global=CASE
  WHEN global_amenity=1 THEN 1
  WHEN global_amenity=0 THEN 0
  WHEN EXISTS(SELECT 1 FROM location_amenities l WHERE l.tenant_id=amenities_features.tenant_id AND l.amenity_id=amenities_features.id) THEN 0
  ELSE 1 END;
ALTER TABLE amenities_features DROP COLUMN global_amenity;
CREATE TABLE amenity_feature_locations (
  tenant_id TEXT NOT NULL,
  amenities_features_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json)),
  PRIMARY KEY(tenant_id,amenities_features_id,location_id),
  FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES amenities_features(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
INSERT INTO amenity_feature_locations(tenant_id,amenities_features_id,location_id,enabled,overrides_json)
SELECT tenant_id,amenity_id,location_id,enabled,json_object(
  'short_name',short_name_override,'short_description',short_description_override,
  'long_description',long_description_override,'benefit_headline',benefit_headline_override,
  'benefit_body',benefit_body_override,'image_name',image_name_override,'image_path',image_path_override)
FROM location_amenities;
DROP TABLE location_amenities;
CREATE INDEX idx_amenity_features_by_scope ON amenities_features(tenant_id,is_global,active,type_id,category_id);
CREATE INDEX idx_amenity_feature_locations_location ON amenity_feature_locations(tenant_id,location_id,amenities_features_id);
CREATE TRIGGER amenity_feature_locations_guard_insert BEFORE INSERT ON amenity_feature_locations
WHEN (SELECT is_global FROM amenities_features WHERE tenant_id=NEW.tenant_id AND id=NEW.amenities_features_id)=1
BEGIN SELECT RAISE(ABORT,'global_feature_cannot_have_locations'); END;
CREATE TRIGGER amenity_feature_locations_guard_update BEFORE UPDATE ON amenity_feature_locations
WHEN (SELECT is_global FROM amenities_features WHERE tenant_id=NEW.tenant_id AND id=NEW.amenities_features_id)=1
BEGIN SELECT RAISE(ABORT,'global_feature_cannot_have_locations'); END;
CREATE TRIGGER amenity_feature_global_clears_locations AFTER UPDATE OF is_global ON amenities_features
WHEN NEW.is_global=1
BEGIN DELETE FROM amenity_feature_locations WHERE tenant_id=NEW.tenant_id AND amenities_features_id=NEW.id; END;

CREATE TABLE icons (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 name TEXT NOT NULL,
 slug TEXT NOT NULL,
 category TEXT NOT NULL DEFAULT 'general',
 svg_content TEXT NOT NULL,
 svg_hash TEXT NOT NULL,
 normalized_svg_hash TEXT NOT NULL,
 view_box TEXT,
 linked_ids TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(linked_ids) AND json_type(linked_ids)='object'),
 is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','archived')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,slug),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);
CREATE INDEX idx_icons_by_hash ON icons(tenant_id,svg_hash,normalized_svg_hash);
CREATE INDEX idx_icons_by_category ON icons(tenant_id,category,is_global,status,name);
CREATE TABLE icon_locations (
 tenant_id TEXT NOT NULL,
 icon_id TEXT NOT NULL,
 location_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,icon_id,location_id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE INDEX idx_icon_locations_location ON icon_locations(tenant_id,location_id,icon_id);
CREATE TRIGGER icon_locations_guard_insert BEFORE INSERT ON icon_locations
WHEN (SELECT is_global FROM icons WHERE tenant_id=NEW.tenant_id AND id=NEW.icon_id)=1
BEGIN SELECT RAISE(ABORT,'global_icon_cannot_have_locations'); END;
CREATE TRIGGER icon_locations_guard_update BEFORE UPDATE ON icon_locations
WHEN (SELECT is_global FROM icons WHERE tenant_id=NEW.tenant_id AND id=NEW.icon_id)=1
BEGIN SELECT RAISE(ABORT,'global_icon_cannot_have_locations'); END;
CREATE TRIGGER icon_global_clears_locations AFTER UPDATE OF is_global ON icons
WHEN NEW.is_global=1 BEGIN DELETE FROM icon_locations WHERE tenant_id=NEW.tenant_id AND icon_id=NEW.id; END;
-- Connection table is the authority; linked_ids on icons is a denormalized lookup.
CREATE TABLE icon_links (
 tenant_id TEXT NOT NULL,
 icon_id TEXT NOT NULL,
 target_table TEXT NOT NULL CHECK(target_table IN ('amenities_features','policies','app_copy','app_settings')),
 target_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,icon_id,target_table,target_id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX idx_icon_links_target ON icon_links(tenant_id,target_table,target_id);
CREATE TRIGGER icon_links_cache_insert AFTER INSERT ON icon_links BEGIN
 UPDATE icons SET linked_ids=COALESCE((SELECT json_group_object(target_table,json(ids)) FROM (
    SELECT target_table,json_group_array(target_id) AS ids FROM icon_links
    WHERE tenant_id=NEW.tenant_id AND icon_id=NEW.icon_id GROUP BY target_table)), '{}')
 WHERE tenant_id=NEW.tenant_id AND id=NEW.icon_id;
END;
CREATE TRIGGER icon_links_cache_delete AFTER DELETE ON icon_links BEGIN
 UPDATE icons SET linked_ids=COALESCE((SELECT json_group_object(target_table,json(ids)) FROM (
    SELECT target_table,json_group_array(target_id) AS ids FROM icon_links
    WHERE tenant_id=OLD.tenant_id AND icon_id=OLD.icon_id GROUP BY target_table)), '{}')
 WHERE tenant_id=OLD.tenant_id AND id=OLD.icon_id;
END;

CREATE TABLE app_copy (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 copy_key TEXT NOT NULL,
 group_name TEXT NOT NULL DEFAULT 'General',
 portal_name TEXT NOT NULL,
 description TEXT,
 default_text TEXT NOT NULL DEFAULT '',
 custom_text TEXT,
 amenities_features_id TEXT,
 amenities_features_name TEXT,
 icon_id TEXT REFERENCES icons(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,copy_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES amenities_features(tenant_id,id)
);
ALTER TABLE policies ADD COLUMN amenities_features_id TEXT REFERENCES amenities_features(id);
ALTER TABLE policies ADD COLUMN amenities_features_name TEXT;
ALTER TABLE policies ADD COLUMN icon_id TEXT REFERENCES icons(id);
ALTER TABLE app_settings ADD COLUMN amenities_features_id TEXT REFERENCES amenities_features(id);
ALTER TABLE app_settings ADD COLUMN amenities_features_name TEXT;
ALTER TABLE app_settings ADD COLUMN icon_id TEXT REFERENCES icons(id);

-- All assignments are maintained from the referencing table, not from UI-provided JSON.
CREATE TRIGGER amenities_features_icon_link_insert AFTER INSERT ON amenities_features BEGIN
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'amenities_features',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER amenities_features_icon_link_update AFTER UPDATE ON amenities_features BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='amenities_features' AND target_id=OLD.id;
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'amenities_features',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER amenities_features_icon_link_delete AFTER DELETE ON amenities_features BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='amenities_features' AND target_id=OLD.id;
END;
CREATE TRIGGER policies_icon_link_insert AFTER INSERT ON policies BEGIN
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER policies_icon_link_update AFTER UPDATE ON policies BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER policies_icon_link_delete AFTER DELETE ON policies BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
END;
CREATE TRIGGER app_copy_icon_link_insert AFTER INSERT ON app_copy BEGIN
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER app_copy_icon_link_update AFTER UPDATE ON app_copy BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER app_copy_icon_link_delete AFTER DELETE ON app_copy BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
END;
CREATE TRIGGER app_settings_icon_link_insert AFTER INSERT ON app_settings BEGIN
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_settings',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER app_settings_icon_link_update AFTER UPDATE ON app_settings BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_settings' AND target_id=OLD.id;
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_settings',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER app_settings_icon_link_delete AFTER DELETE ON app_settings BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_settings' AND target_id=OLD.id;
END;
CREATE TRIGGER amenities_features_icon_validate_insert BEFORE INSERT ON amenities_features
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
 CREATE TRIGGER amenities_features_icon_validate_update BEFORE UPDATE OF icon_id ON amenities_features
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
CREATE TRIGGER policies_icon_validate_insert BEFORE INSERT ON policies
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
 CREATE TRIGGER policies_icon_validate_update BEFORE UPDATE OF icon_id ON policies
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
CREATE TRIGGER app_copy_icon_validate_insert BEFORE INSERT ON app_copy
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
 CREATE TRIGGER app_copy_icon_validate_update BEFORE UPDATE OF icon_id ON app_copy
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
CREATE TRIGGER app_settings_icon_validate_insert BEFORE INSERT ON app_settings
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
 CREATE TRIGGER app_settings_icon_validate_update BEFORE UPDATE OF icon_id ON app_settings
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
CREATE TRIGGER policies_feature_validate_insert BEFORE INSERT ON policies
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM amenities_features WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;
 CREATE TRIGGER policies_feature_validate_update BEFORE UPDATE OF amenities_features_id ON policies
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM amenities_features WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;
CREATE TRIGGER app_copy_feature_validate_insert BEFORE INSERT ON app_copy
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM amenities_features WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;
 CREATE TRIGGER app_copy_feature_validate_update BEFORE UPDATE OF amenities_features_id ON app_copy
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM amenities_features WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;
CREATE TRIGGER app_settings_feature_validate_insert BEFORE INSERT ON app_settings
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM amenities_features WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;
 CREATE TRIGGER app_settings_feature_validate_update BEFORE UPDATE OF amenities_features_id ON app_settings
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM amenities_features WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;
INSERT OR IGNORE INTO app_settings
 (id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global,target_table,target_id)
SELECT 'default-icon-scope-' || id,id,'amenities_features.new_icon_global_default',
 'Icons','New uploads are global', 'Default scope for newly uploaded SVG icons in Amenities & Features.',
 'boolean','true','true',1,1,'amenities_features','new_icon_global_default' FROM tenants;
CREATE TABLE _icon_migration_integrity (violations INTEGER NOT NULL CHECK(violations=0));
INSERT INTO _icon_migration_integrity SELECT COUNT(*) FROM pragma_foreign_key_check;
DROP TABLE _icon_migration_integrity;
PRAGMA defer_foreign_keys=OFF;
