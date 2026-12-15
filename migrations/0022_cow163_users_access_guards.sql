-- d1-migration: apply-once
-- COW-163: harden the users & access directory.
--
-- The baseline already owns users, user_locations and audit_logs. This
-- migration only adds the invariants the administration surface relies on:
--
--  1. `users.created_by` records which directory row invited a user
--     (NULL for self-registration and pre-COW-163 rows). Provenance only;
--     authorization never reads it for a grant.
--  2. A portfolio (global) row must carry the admin role. editor/viewer are
--     location-scoped by definition, so a global non-admin would be an
--     unrepresented privilege tier. Enforced at insert and on the columns
--     that can change it.
--  3. Access-management audit entries must carry an actor: an audit event
--     without an actor is not evidence. Scoped to the COW-163 action
--     taxonomy so existing audit writers are untouched.
--  4. A partial index backs the last-portfolio-admin guard query.
--  5. The last-portfolio-admin guard itself is a trigger, so concurrent
--     demotions cannot both pass the API-count check (TOCTOU).

ALTER TABLE users ADD COLUMN created_by TEXT;

CREATE TRIGGER IF NOT EXISTS trg_cow163_global_requires_admin_insert
BEFORE INSERT ON users
WHEN NEW.is_global = 1 AND NEW.role <> 'admin'
BEGIN
  SELECT RAISE(ABORT, 'global_requires_admin');
END;

CREATE TRIGGER IF NOT EXISTS trg_cow163_global_requires_admin_update
BEFORE UPDATE OF is_global, role ON users
WHEN NEW.is_global = 1 AND NEW.role <> 'admin'
BEGIN
  SELECT RAISE(ABORT, 'global_requires_admin');
END;

CREATE TRIGGER IF NOT EXISTS trg_cow163_access_audit_actor_required
BEFORE INSERT ON audit_logs
WHEN NEW.action IN (
  'user_invited', 'user_role_changed', 'user_status_changed',
  'user_global_changed', 'user_locations_changed',
  'user_self_registered', 'user_directory_activated'
) AND (NEW.actor IS NULL OR NEW.actor = '')
BEGIN
  SELECT RAISE(ABORT, 'access_audit_actor_required');
END;

-- Atomic last-admin guard: concurrent PATCHes cannot both pass the API-count
-- check and leave the tenant without an active global admin. The UPDATE that
-- would strand the tenant aborts with the same machine code as the API guard.
CREATE TRIGGER IF NOT EXISTS trg_cow163_keep_last_global_admin
BEFORE UPDATE OF role, status, is_global ON users
WHEN OLD.is_global = 1 AND OLD.role = 'admin' AND OLD.status = 'active'
 AND (NEW.role <> 'admin' OR NEW.status <> 'active' OR NEW.is_global <> 1)
BEGIN
  SELECT RAISE(ABORT, 'last_portfolio_admin')
  WHERE NOT EXISTS (
    SELECT 1 FROM users u
     WHERE u.tenant_id = OLD.tenant_id
       AND u.id <> OLD.id
       AND u.is_global = 1 AND u.role = 'admin' AND u.status = 'active'
  );
END;

CREATE INDEX IF NOT EXISTS idx_cow163_active_global_admins
ON users (tenant_id)
WHERE is_global = 1 AND role = 'admin' AND status = 'active';
