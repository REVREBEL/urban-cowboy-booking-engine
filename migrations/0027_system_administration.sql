-- d1-migration: apply-once
-- Platform-level REVREBEL administration, separate from tenant user roles.
CREATE TABLE system_roles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
INSERT INTO system_roles(id,code,name,description) VALUES
 ('system_admin','system_admin','System Administrator','Unrestricted REVREBEL platform administration.'),
 ('system_support','system_support','REVREBEL Support','Tenant-scoped internal support with delegated permissions.');

CREATE TABLE system_permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
INSERT INTO system_permissions(id,code,name,description) VALUES
 ('tenant.read','tenant.read','Read tenant','View tenant configuration and records.'),
 ('tenant.write','tenant.write','Edit tenant','Modify tenant configuration and records.'),
 ('users.manage','users.manage','Manage users','Manage tenant user access.'),
 ('content.publish','content.publish','Publish content','Publish tenant content.'),
 ('audit.read','audit.read','Read audit logs','View tenant audit history.');

CREATE TABLE system_users (
  id TEXT PRIMARY KEY,
  auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access' CHECK(auth_provider='cloudflare_access'),
  external_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT,
  role_id TEXT NOT NULL REFERENCES system_roles(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE system_user_tenant_access (
  id TEXT PRIMARY KEY,
  system_user_id TEXT NOT NULL REFERENCES system_users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  access_mode TEXT NOT NULL DEFAULT 'read' CHECK(access_mode IN ('read','delegated')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(system_user_id,tenant_id)
);

CREATE TABLE system_user_tenant_permissions (
  access_id TEXT NOT NULL REFERENCES system_user_tenant_access(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES system_permissions(id),
  PRIMARY KEY(access_id,permission_id)
);
CREATE INDEX idx_system_user_tenant_access_tenant ON system_user_tenant_access(tenant_id,system_user_id);
CREATE INDEX idx_system_users_role_status ON system_users(role_id,status);
