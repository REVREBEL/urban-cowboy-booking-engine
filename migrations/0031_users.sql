-- Tenant-scoped admin portal user directory. External identity remains authoritative
-- for authentication; this schema stores authorization/profile and location grants.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access'
    CHECK (auth_provider IN ('cloudflare_access','supabase','other')),
  external_subject TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor','admin')),
  status TEXT NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited','active','suspended','archived')),
  is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1)),
  last_sign_in_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,auth_provider,external_subject),
  UNIQUE (tenant_id,email),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE TABLE IF NOT EXISTS user_locations (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,user_id,location_id),
  FOREIGN KEY (tenant_id,user_id) REFERENCES users(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS idx_users_tenant_status_role ON users(tenant_id,status,role,email);
CREATE INDEX IF NOT EXISTS idx_user_locations_location ON user_locations(tenant_id,location_id,user_id);
CREATE TRIGGER IF NOT EXISTS user_locations_reject_global_insert BEFORE INSERT ON user_locations
WHEN (SELECT is_global FROM users WHERE id=NEW.user_id AND tenant_id=NEW.tenant_id)=1
BEGIN SELECT RAISE(ABORT,'global_user_cannot_have_locations'); END;
CREATE TRIGGER IF NOT EXISTS user_locations_reject_global_update BEFORE UPDATE ON user_locations
WHEN (SELECT is_global FROM users WHERE id=NEW.user_id AND tenant_id=NEW.tenant_id)=1
BEGIN SELECT RAISE(ABORT,'global_user_cannot_have_locations'); END;
CREATE TRIGGER IF NOT EXISTS users_global_clears_locations AFTER UPDATE OF is_global ON users
WHEN NEW.is_global=1 BEGIN
  DELETE FROM user_locations WHERE tenant_id=NEW.tenant_id AND user_id=NEW.id;
END;
