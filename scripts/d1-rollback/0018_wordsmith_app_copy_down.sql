-- Rollback for migrations/0018_wordsmith_app_copy.sql.
-- Restores the pre-COW-159 app_copy shape and removes the system copy catalog.
-- Tenant/property override values for text and icon are carried back into the
-- single legacy app_copy row; property overrides have no legacy home and are
-- intentionally not merged into tenant values.

PRAGMA defer_foreign_keys = ON;

DROP VIEW IF EXISTS effective_app_copy_locations;
DROP VIEW IF EXISTS effective_app_copy;

DROP TRIGGER IF EXISTS app_copy_typed_value_insert;
DROP TRIGGER IF EXISTS app_copy_typed_value_update;
DROP TRIGGER IF EXISTS app_copy_icon_link_delete;
DROP TRIGGER IF EXISTS app_copy_icon_link_insert;
DROP TRIGGER IF EXISTS app_copy_icon_link_update;

DROP TABLE IF EXISTS app_copy_locations;

CREATE TABLE old_app_copy (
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
 FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES "amenities_features"(tenant_id,id)
);

INSERT INTO old_app_copy
  (id, tenant_id, copy_key, group_name, portal_name, description, default_text,
   custom_text, amenities_features_id, amenities_features_name, icon_id, created_at, updated_at)
SELECT a.id, a.tenant_id, a.copy_key,
       COALESCE(s.group_name, 'General'), COALESCE(s.portal_name, a.copy_key), s.description,
       COALESCE(s.default_text, ''), a.custom_text, a.amenity_id,
       (SELECT f.name FROM amenities_features f
         WHERE f.tenant_id = a.tenant_id AND f.id = a.amenity_id),
       a.icon_id, a.created_at, a.updated_at
FROM app_copy a
LEFT JOIN sys_app_copy s ON s.copy_key = a.copy_key AND s.is_global = a.is_global
                         AND s.value_type = a.value_type;

DROP TABLE app_copy;

ALTER TABLE old_app_copy RENAME TO app_copy;

CREATE TRIGGER app_copy_feature_validate_insert BEFORE INSERT ON app_copy
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER app_copy_feature_validate_update BEFORE UPDATE OF amenities_features_id ON app_copy
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER app_copy_icon_link_delete AFTER DELETE ON app_copy BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
END;

CREATE TRIGGER app_copy_icon_link_insert AFTER INSERT ON app_copy BEGIN
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_icon_link_update AFTER UPDATE ON app_copy BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_icon_validate_insert BEFORE INSERT ON app_copy
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER app_copy_icon_validate_update BEFORE UPDATE OF icon_id ON app_copy
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

DROP TABLE IF EXISTS sys_app_copy;

PRAGMA defer_foreign_keys = OFF;
