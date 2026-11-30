-- App settings registry: typed values, explicit enablement, global vs property scope.
-- Existing published site_settings JSON is left unchanged during the cutover.
CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  setting_key TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT 'General',
  portal_name TEXT NOT NULL,
  description TEXT,
  value_type TEXT NOT NULL DEFAULT 'boolean'
    CHECK (value_type IN ('boolean','string','number','json')),
  default_value TEXT NOT NULL DEFAULT 'false' CHECK (json_valid(default_value)),
  value TEXT CHECK (value IS NULL OR json_valid(value)),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1)),
  target_table TEXT,
  target_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id,setting_key),
  UNIQUE (tenant_id,id),
  CHECK ((target_table IS NULL) = (target_id IS NULL)),
  CHECK (target_table IS NULL OR (length(trim(target_table)) > 0 AND length(trim(target_id)) > 0)),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE TABLE IF NOT EXISTS app_setting_locations (
  tenant_id TEXT NOT NULL,
  setting_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,setting_id,location_id),
  FOREIGN KEY (tenant_id,setting_id) REFERENCES app_settings(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS idx_app_settings_group ON app_settings(tenant_id,group_name,portal_name,setting_key);
CREATE INDEX IF NOT EXISTS idx_app_settings_target ON app_settings(tenant_id,target_table,target_id);
CREATE INDEX IF NOT EXISTS idx_app_setting_locations_location ON app_setting_locations(tenant_id,location_id,setting_id);
CREATE TRIGGER IF NOT EXISTS app_setting_location_reject_global_insert
BEFORE INSERT ON app_setting_locations
WHEN (SELECT is_global FROM app_settings WHERE tenant_id=NEW.tenant_id AND id=NEW.setting_id)=1
BEGIN SELECT RAISE(ABORT,'global_setting_cannot_have_locations'); END;
CREATE TRIGGER IF NOT EXISTS app_setting_location_reject_global_update
BEFORE UPDATE ON app_setting_locations
WHEN (SELECT is_global FROM app_settings WHERE tenant_id=NEW.tenant_id AND id=NEW.setting_id)=1
BEGIN SELECT RAISE(ABORT,'global_setting_cannot_have_locations'); END;
CREATE TRIGGER IF NOT EXISTS app_setting_global_clears_locations
AFTER UPDATE OF is_global ON app_settings
WHEN NEW.is_global=1
BEGIN DELETE FROM app_setting_locations WHERE tenant_id=NEW.tenant_id AND setting_id=NEW.id; END;
