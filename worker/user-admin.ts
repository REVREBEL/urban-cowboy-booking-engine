// COW-163 — Users & Access administration.
//
// The D1 `users` / `user_locations` tables are the managed directory of
// record. Identity always originates from the verified Cloudflare Access JWT
// (worker/auth.ts); this surface only authorizes, records and audits changes.
//
// Non-negotiable server rules (the full matrix lives in
// docs/application/users-access-administration.md):
//   • every handler passes through authorizeScopedRequest(admin) — viewers and
//     unverified callers never reach directory data;
//   • all queries are tenant-scoped from principal.tenantId; a path id or a
//     `?tenant=` value can never widen that scope;
//   • no caller may modify their own directory row (self-escalation guard);
//   • only portfolio callers may grant `admin` role or global scope, or to
//     touch another portfolio (global) row;
//   • property-scoped callers may only grant locations inside their own scope
//     and only manage users who share a location with them;
//   • the last active global admin cannot be demoted or de-activated;
//   • every successful permission change writes one audit_logs entry with
//     before/after evidence in the same D1 batch as the change itself.
import {
  inviteUserSchema,
  replaceUserLocationsSchema,
  updateUserSchema,
  ACCESS_AUDIT_ACTIONS,
  type AdminUserDto,
} from "../src/types/user-admin-contracts.ts";
import { authorizeScopedRequest, type AuthEnv, type Principal } from "./auth.ts";

type EnvWithDb = AuthEnv & { DB?: D1Database };

type Stmt = {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<unknown>;
};
type Db = {
  prepare(query: string): Stmt;
  batch(statements: Stmt[]): Promise<unknown>;
};

interface UserRow {
  id: string;
  tenant_id: string;
  external_subject: string;
  email: string;
  display_name: string | null;
  role: "viewer" | "editor" | "admin";
  status: "invited" | "active" | "suspended" | "archived";
  is_global: number;
  last_sign_in_at: string | null;
  created_at: string;
  updated_at: string;
  created_by?: string | null;
}

const STATUS_ORDER = "CASE status WHEN 'active' THEN 0 WHEN 'invited' THEN 1 WHEN 'suspended' THEN 2 ELSE 3 END";

/** Transitions the directory may take. `archived → active` is portfolio-only. */
const STATUS_EDGES: Record<UserRow["status"], UserRow["status"][]> = {
  invited: ["active", "suspended", "archived"],
  active: ["suspended", "archived"],
  suspended: ["active", "archived"],
  archived: ["active"],
};

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function fail(status: number, error: string, extra: Record<string, unknown> = {}): Response {
  return json({ error, ...extra }, status);
}

async function parseBody(request: Request): Promise<Record<string, unknown> | Response> {
  const raw = await request.text().catch(() => "");
  if (raw.length > 32_768) return fail(413, "body_too_large");
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(400, "invalid_body");
    return parsed as Record<string, unknown>;
  } catch {
    return fail(400, "invalid_body");
  }
}

function isPortfolio(principal: Principal): boolean {
  return principal.authorizedProperties === "all";
}

function scopeArray(principal: Principal): string[] {
  return Array.isArray(principal.authorizedProperties) ? principal.authorizedProperties : [];
}

async function adminGate(
  request: Request,
  env: EnvWithDb,
): Promise<{ principal: Principal; db: Db } | Response> {
  const principal = await authorizeScopedRequest(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB as Db | undefined;
  if (!db) return fail(503, "D1 not configured");
  return { principal, db };
}

/** The directory row this verified principal maps to (sub first, then email). */
async function callerRow(db: Db, tenantId: string, principal: Principal): Promise<UserRow | null> {
  if (principal.sub) {
    const bySub = await db
      .prepare("SELECT * FROM users WHERE tenant_id = ?1 AND external_subject = ?2")
      .bind(tenantId, principal.sub)
      .first<UserRow>();
    if (bySub) return bySub;
  }
  if (principal.email) {
    return db
      .prepare("SELECT * FROM users WHERE tenant_id = ?1 AND lower(email) = lower(?2)")
      .bind(tenantId, principal.email)
      .first<UserRow>();
  }
  return null;
}

async function locationsByUser(db: Db, tenantId: string, userIds: string[]): Promise<Map<string, { id: string; name: string | null }[]>> {
  const map = new Map<string, { id: string; name: string | null }[]>();
  if (!userIds.length) return map;
  const placeholders = userIds.map((_, i) => `?${i + 2}`).join(", ");
  const result = await db
    .prepare(
      "SELECT ul.user_id AS user_id, l.id AS id, l.name AS name FROM user_locations ul " +
        "JOIN locations l ON l.tenant_id = ul.tenant_id AND l.id = ul.location_id " +
        `WHERE ul.tenant_id = ?1 AND ul.user_id IN (${placeholders}) ORDER BY l.name, l.id`,
    )
    .bind(tenantId, ...userIds)
    .all<{ user_id: string; id: string; name: string | null }>();
  for (const row of result.results ?? []) {
    const list = map.get(row.user_id) ?? [];
    list.push({ id: row.id, name: row.name ?? null });
    map.set(row.user_id, list);
  }
  return map;
}

/**
 * Server-side manageability. UI never decides this alone; every write repeats
 * the check against current rows. `blockedReason` explains a false.
 */
function manageability(
  caller: Principal,
  selfRowId: string | null,
  target: UserRow,
  sharesLocation: boolean,
): { manageable: boolean; blockedReason: AdminUserDto["blockedReason"] } {
  if (selfRowId && target.id === selfRowId) return { manageable: false, blockedReason: "self" };
  if (isPortfolio(caller)) return { manageable: true, blockedReason: null };
  // Property-scoped caller from here on.
  if (!sharesLocation) return { manageable: false, blockedReason: "outside_scope" };
  if (target.is_global === 1) return { manageable: false, blockedReason: "target_portfolio" };
  if (target.role === "admin") return { manageable: false, blockedReason: "target_admin" };
  if (target.status === "archived") return { manageable: false, blockedReason: "target_immutable" };
  return { manageable: true, blockedReason: null };
}

/** True when the target's grants intersect the caller's authorized scope. */
function sharesWithCaller(caller: Principal, targetLocations: string[]): boolean {
  if (isPortfolio(caller)) return true;
  const scope = new Set(scopeArray(caller));
  return targetLocations.some((id) => scope.has(id));
}

async function toDto(
  db: Db,
  caller: Principal,
  selfRowId: string | null,
  row: UserRow,
): Promise<AdminUserDto> {
  const locationsMap = await locationsByUser(db, row.tenant_id, [row.id]);
  const locations = locationsMap.get(row.id) ?? [];
  const isSelf = Boolean(selfRowId && row.id === selfRowId);
  const { manageable, blockedReason } = manageability(
    caller,
    selfRowId,
    row,
    sharesWithCaller(caller, locations.map((l) => l.id)),
  );
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name ?? null,
    role: row.role,
    status: row.status,
    isGlobal: row.is_global === 1,
    locations,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSignInAt: row.last_sign_in_at ?? null,
    isSelf,
    // Self may still edit displayName; the PATCH handler allows that subset.
    manageable,
    blockedReason,
  };
}

function auditStatement(
  db: Db,
  caller: Principal,
  targetUserId: string,
  action: string,
  metadata: Record<string, unknown>,
): Stmt {
  return db
    .prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) " +
        "VALUES (?1, ?2, ?3, ?4, 'user', ?5, ?6)",
    )
    .bind(
      crypto.randomUUID(),
      caller.tenantId,
      caller.email || caller.sub || "unknown",
      action,
      targetUserId,
      JSON.stringify({
        ...metadata,
        actor_email: caller.email || null,
        actor_sub: caller.sub || null,
      }),
    );
}

/** Validate location ids against tenant; returns unknown ids (in request order). */
async function unknownLocations(db: Db, tenantId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const placeholders = ids.map((_, i) => `?${i + 2}`).join(", ");
  const found = await db
    .prepare(`SELECT id FROM locations WHERE tenant_id = ?1 AND id IN (${placeholders})`)
    .bind(tenantId, ...ids)
    .all<{ id: string }>();
  const known = new Set((found.results ?? []).map((r) => r.id));
  return ids.filter((id) => !known.has(id));
}

// ---------------------------------------------------------------------------
// GET /api/admin/users — scoped directory
// ---------------------------------------------------------------------------
async function listUsersImpl(request: Request, env: EnvWithDb): Promise<Response> {
  const gate = await adminGate(request, env);
  if (gate instanceof Response) return gate;
  const { principal, db } = gate;
  const tenantId = principal.tenantId;
  const self = await callerRow(db, tenantId, principal);
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim().toLowerCase();
  const statusFilter = params.get("status");

  const where = ["u.tenant_id = ?1"];
  const binds: unknown[] = [tenantId];
  if (!isPortfolio(principal)) {
    const scope = scopeArray(principal);
    const start = binds.length + 1;
    binds.push(...scope);
    const placeholders = scope.map((_, i) => `?${start + i}`).join(", ");
    const parts = [
      `(u.is_global = 0 AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.tenant_id = u.tenant_id AND ul.user_id = u.id AND ul.location_id IN (${placeholders})))`,
    ];
    if (self) {
      binds.push(self.id);
      parts.push(`u.id = ?${binds.length}`);
    }
    where.push(`(${parts.join(" OR ")})`);
  }
  if (q) {
    where.push(`(lower(u.email) LIKE ?${binds.length + 1} OR lower(COALESCE(u.display_name,'')) LIKE ?${binds.length + 2})`);
    binds.push(`%${q}%`, `%${q}%`);
  }
  if (statusFilter) {
    binds.push(statusFilter);
    where.push(`u.status = ?${binds.length}`);
  }

  const result = await db
    .prepare(
      `SELECT u.* FROM users u WHERE ${where.join(" AND ")} ORDER BY ${STATUS_ORDER.replace(/status/g, "u.status")}, lower(u.email), u.id`,
    )
    .bind(...binds)
    .all<UserRow>();
  const rows = result.results ?? [];
  const locationsMap = await locationsByUser(db, tenantId, rows.map((r) => r.id));

  const items: AdminUserDto[] = rows.map((row) => {
    const locations = locationsMap.get(row.id) ?? [];
    const isSelf = Boolean(self && row.id === self.id);
    const { manageable, blockedReason } = manageability(principal, self?.id ?? null, row, sharesWithCaller(principal, locations.map((l) => l.id)));
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name ?? null,
      role: row.role,
      status: row.status,
      isGlobal: row.is_global === 1,
      locations,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastSignInAt: row.last_sign_in_at ?? null,
      isSelf,
      manageable,
      blockedReason,
    };
  });

  return json(
    {
      tenantId,
      scope: isPortfolio(principal) ? "portfolio" : "locations",
      caller: {
        email: principal.email,
        canGrantAdmin: isPortfolio(principal),
        authorizedLocations: isPortfolio(principal) ? null : scopeArray(principal),
      },
      items,
      nextCursor: null,
    },
    200,
  );
}

// ---------------------------------------------------------------------------
// POST /api/admin/users — invite a directory account
// ---------------------------------------------------------------------------
async function inviteUserImpl(request: Request, env: EnvWithDb): Promise<Response> {
  const gate = await adminGate(request, env);
  if (gate instanceof Response) return gate;
  const { principal, db } = gate;
  const body = await parseBody(request);
  if (body instanceof Response) return body;
  const parsed = inviteUserSchema.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_body", { details: parsed.error.issues.map((i) => i.path.join(".")) });

  const tenantId = principal.tenantId;
  const { email, displayName, role, locationIds, reason } = parsed.data;

  if (role === "admin" && !isPortfolio(principal)) return fail(403, "admin_grant_requires_portfolio");

  const uniqueLocations = [...new Set(locationIds)];
  if (!isPortfolio(principal)) {
    const scope = new Set(scopeArray(principal));
    const outside = uniqueLocations.filter((id) => !scope.has(id));
    if (outside.length) return fail(403, "location_out_of_caller_scope", { locations: outside });
  }
  const unknown = await unknownLocations(db, tenantId, uniqueLocations);
  if (unknown.length) return fail(404, "unknown_location", { locations: unknown });

  const existing = await db
    .prepare("SELECT id FROM users WHERE tenant_id = ?1 AND lower(email) = lower(?2)")
    .bind(tenantId, email)
    .first<{ id: string }>();
  if (existing) return fail(409, "user_exists");

  const self = await callerRow(db, tenantId, principal);
  const userId = crypto.randomUUID();
  const statements: Stmt[] = [
    db
      .prepare(
        "INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, display_name, role, status, is_global, created_by) " +
          "VALUES (?1, ?2, 'cloudflare_access', ?3, ?4, ?5, ?6, 'invited', 0, ?7)",
      )
      .bind(userId, tenantId, `invite:${crypto.randomUUID()}`, email, displayName, role, self?.id ?? null),
    ...uniqueLocations.map((locationId) =>
      db.prepare("INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, ?2, ?3)").bind(tenantId, userId, locationId),
    ),
    auditStatement(db, principal, userId, "user_invited", {
      email,
      after: { role, status: "invited", isGlobal: false, locations: uniqueLocations },
      reason,
    }),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    const message = String((error as Error)?.message ?? "");
    if (message.includes("global_requires_admin")) return fail(400, "global_requires_admin");
    // A racing invite for the same tenant+email loses on the unique index.
    if (message.includes("UNIQUE constraint failed")) return fail(409, "user_exists");
    throw error;
  }

  const row = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, userId).first<UserRow>();
  if (!row) return fail(503, "directory_write_unconfirmed");
  return json({ user: await toDto(db, principal, self?.id ?? null, row) }, 201);
}

// ---------------------------------------------------------------------------
// PATCH /api/admin/users/:id — role / status / global / display changes
// ---------------------------------------------------------------------------
async function updateUserImpl(request: Request, env: EnvWithDb, userId: string): Promise<Response> {
  const gate = await adminGate(request, env);
  if (gate instanceof Response) return gate;
  const { principal, db } = gate;
  const body = await parseBody(request);
  if (body instanceof Response) return body;
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_body", { details: parsed.error.issues.map((i) => i.path.join(".")) });

  const tenantId = principal.tenantId;
  const target = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, userId).first<UserRow>();
  if (!target) return fail(404, "user_not_found");

  const self = await callerRow(db, tenantId, principal);
  if (self && target.id === self.id) {
    const permissionFields =
      parsed.data.role !== undefined || parsed.data.status !== undefined || parsed.data.isGlobal !== undefined;
    if (permissionFields) return fail(403, "self_modification_forbidden");
  } else {
    const targetLocations = await locationsByUser(db, tenantId, [target.id]);
    const shares = sharesWithCaller(principal, (targetLocations.get(target.id) ?? []).map((l) => l.id));
    const { manageable, blockedReason } = manageability(principal, self?.id ?? null, target, shares);
    if (!manageable) return fail(403, blockedReason ?? "forbidden");
  }

  const { role, status, isGlobal, displayName, reason } = parsed.data;
  const touchesPermissions = role !== undefined || status !== undefined || isGlobal !== undefined;
  if (touchesPermissions && !reason) return fail(400, "reason_required");

  if (!isPortfolio(principal) && (role === "admin" || isGlobal === true)) {
    return fail(403, "admin_grant_requires_portfolio");
  }
  if (target.is_global === 1 && !isPortfolio(principal) && touchesPermissions) return fail(403, "target_portfolio");

  const nextRole = role ?? target.role;
  const nextGlobal = isGlobal ?? target.is_global === 1;
  if (nextGlobal && nextRole !== "admin") return fail(400, "global_requires_admin");

  const nextStatus = status ?? target.status;
  if (status && status !== target.status) {
    const edges = STATUS_EDGES[target.status];
    if (!edges.includes(status)) return fail(400, "invalid_status_transition", { from: target.status, to: status });
    if (target.status === "archived" && !isPortfolio(principal)) return fail(403, "target_immutable");
  }

  // Last active global admin guard: the tenant must keep one break-glass
  // portfolio admin after any demotion, suspension or archive.
  const wasProtectedAdmin = target.is_global === 1 && target.role === "admin" && target.status === "active";
  const stopsProtected = nextGlobal !== true || nextRole !== "admin" || nextStatus !== "active";
  if (wasProtectedAdmin && stopsProtected) {
    const others = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM users WHERE tenant_id = ?1 AND is_global = 1 AND role = 'admin' AND status = 'active' AND id <> ?2",
      )
      .bind(tenantId, target.id)
      .first<{ n: number }>();
    if (!others || Number(others.n) <= 0) return fail(409, "last_portfolio_admin");
  }

  const sets: string[] = [];
  const values: unknown[] = [];
  const after: Record<string, unknown> = {};
  const audits: Stmt[] = [];
  if (role !== undefined && role !== target.role) {
    sets.push("role = ?");
    values.push(role);
    after.role = role;
    audits.push(
      auditStatement(db, principal, target.id, "user_role_changed", {
        before: { role: target.role },
        after: { role },
        reason,
      }),
    );
  }
  if (status !== undefined && status !== target.status) {
    sets.push("status = ?");
    values.push(status);
    after.status = status;
    audits.push(
      auditStatement(db, principal, target.id, "user_status_changed", {
        before: { status: target.status },
        after: { status },
        reason,
      }),
    );
  }
  if (isGlobal !== undefined && isGlobal !== (target.is_global === 1)) {
    sets.push("is_global = ?");
    values.push(isGlobal ? 1 : 0);
    after.isGlobal = isGlobal;
    audits.push(
      auditStatement(db, principal, target.id, "user_global_changed", {
        before: { isGlobal: target.is_global === 1 },
        after: { isGlobal },
        reason,
      }),
    );
  }
  if (displayName !== undefined && displayName !== target.display_name) {
    sets.push("display_name = ?");
    values.push(displayName);
    after.displayName = displayName;
  }

  if (!sets.length && !audits.length) {
    // displayName-only no-op or same values: nothing changed, nothing audited.
    return json({ user: await toDto(db, principal, self?.id ?? null, target) }, 200);
  }

  sets.push("updated_at = datetime('now')");
  try {
    await db.batch([
      db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE tenant_id = ?${values.length + 1} AND id = ?${values.length + 2}`).bind(...values, tenantId, target.id),
      ...audits,
    ]);
  } catch (error) {
    const message = String((error as Error)?.message ?? "");
    if (message.includes("global_requires_admin")) return fail(400, "global_requires_admin");
    if (message.includes("last_portfolio_admin")) return fail(409, "last_portfolio_admin");
    throw error;
  }

  const row = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, target.id).first<UserRow>();
  if (!row) return fail(503, "directory_write_unconfirmed");
  return json({ user: await toDto(db, principal, self?.id ?? null, row) }, 200);
}

// ---------------------------------------------------------------------------
// PUT /api/admin/users/:id/locations — replace user_locations
// ---------------------------------------------------------------------------
async function replaceUserLocationsImpl(request: Request, env: EnvWithDb, userId: string): Promise<Response> {
  const gate = await adminGate(request, env);
  if (gate instanceof Response) return gate;
  const { principal, db } = gate;
  const body = await parseBody(request);
  if (body instanceof Response) return body;
  const parsed = replaceUserLocationsSchema.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_body", { details: parsed.error.issues.map((i) => i.path.join(".")) });

  const tenantId = principal.tenantId;
  const target = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, userId).first<UserRow>();
  if (!target) return fail(404, "user_not_found");

  const self = await callerRow(db, tenantId, principal);
  if (self && target.id === self.id) return fail(403, "self_modification_forbidden");
  const targetLocations = await locationsByUser(db, tenantId, [target.id]);
  const shares = sharesWithCaller(principal, (targetLocations.get(target.id) ?? []).map((l) => l.id));
  const { manageable, blockedReason } = manageability(principal, self?.id ?? null, target, shares);
  if (!manageable) return fail(403, blockedReason ?? "forbidden");
  if (target.is_global === 1) return fail(409, "global_user_locations_locked");

  const wanted = [...new Set(parsed.data.locationIds)];
  const scope = new Set(scopeArray(principal));
  if (!isPortfolio(principal)) {
    const outside = wanted.filter((id) => !scope.has(id));
    if (outside.length) return fail(403, "location_out_of_caller_scope", { locations: outside });
  }
  const unknown = await unknownLocations(db, tenantId, wanted);
  if (unknown.length) return fail(404, "unknown_location", { locations: unknown });

  const before = (targetLocations.get(target.id) ?? []).map((l) => l.id).sort();
  // A scoped caller replaces only the in-scope part of the grant set;
  // out-of-scope grants (which they cannot manage) are preserved, never
  // silently dropped by the full-replacement DELETE.
  const retained = isPortfolio(principal) ? [] : before.filter((id) => !scope.has(id));
  const final = [...new Set([...retained, ...wanted])].sort();
  try {
    await db.batch([
      db.prepare("DELETE FROM user_locations WHERE tenant_id = ?1 AND user_id = ?2").bind(tenantId, target.id),
      ...final.map((locationId) =>
        db.prepare("INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, ?2, ?3)").bind(tenantId, target.id, locationId),
      ),
      db.prepare("UPDATE users SET updated_at = datetime('now') WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, target.id),
      auditStatement(db, principal, target.id, "user_locations_changed", {
        before: { locations: before },
        after: { locations: final },
        reason: parsed.data.reason,
      }),
    ]);
  } catch (error) {
    if (String((error as Error)?.message ?? "").includes("global_user_cannot_have_locations")) {
      return fail(409, "global_user_locations_locked");
    }
    throw error;
  }

  const row = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, target.id).first<UserRow>();
  if (!row) return fail(503, "directory_write_unconfirmed");
  return json({ user: await toDto(db, principal, self?.id ?? null, row) }, 200);
}

// ---------------------------------------------------------------------------
// GET /api/admin/users/audit — access-management audit trail
// ---------------------------------------------------------------------------
async function listAccessAuditImpl(request: Request, env: EnvWithDb): Promise<Response> {
  const gate = await adminGate(request, env);
  if (gate instanceof Response) return gate;
  const { principal, db } = gate;
  const tenantId = principal.tenantId;
  const params = new URL(request.url).searchParams;
  const userId = params.get("userId");
  const action = params.get("action");
  if (action && !(ACCESS_AUDIT_ACTIONS as readonly string[]).includes(action)) return fail(400, "invalid_action");
  let limit = Number.parseInt(params.get("limit") ?? "50", 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 50;
  limit = Math.min(limit, 200);

  const where = ["a.tenant_id = ?1", "a.target_type = 'user'", `a.action IN (${ACCESS_AUDIT_ACTIONS.map((a) => `'${a}'`).join(", ")})`];
  const binds: unknown[] = [tenantId];
  if (userId) {
    binds.push(userId);
    where.push(`a.target_id = ?${binds.length}`);
  }
  if (action) {
    binds.push(action);
    where.push(`a.action = ?${binds.length}`);
  }
  if (!isPortfolio(principal)) {
    const scope = scopeArray(principal);
    const start = binds.length + 1;
    binds.push(...scope);
    const placeholders = scope.map((_, i) => `?${start + i}`).join(", ");
    const self = await callerRow(db, tenantId, principal);
    const parts = [
      `a.target_id IN (SELECT ul.user_id FROM user_locations ul WHERE ul.tenant_id = ?1 AND ul.location_id IN (${placeholders}))`,
    ];
    if (self) {
      binds.push(self.id);
      parts.push(`a.target_id = ?${binds.length}`);
    }
    binds.push(principal.email || principal.sub);
    parts.push(`a.actor = ?${binds.length}`);
    where.push(`(${parts.join(" OR ")})`);
  }
  binds.push(limit);

  const result = await db
    .prepare(`SELECT a.* FROM audit_logs a WHERE ${where.join(" AND ")} ORDER BY a.created_at DESC, a.id DESC LIMIT ?${binds.length}`)
    .bind(...binds)
    .all<{ id: string; actor: string | null; action: string; target_id: string | null; created_at: string; metadata_json: string | null }>();

  const items = (result.results ?? []).map((entry) => {
    let metadata: Record<string, unknown> = {};
    try {
      const raw = entry.metadata_json ? JSON.parse(entry.metadata_json) : {};
      if (raw && typeof raw === "object" && !Array.isArray(raw)) metadata = raw as Record<string, unknown>;
    } catch {
      metadata = {};
    }
    return {
      id: entry.id,
      action: entry.action,
      actor: entry.actor ?? null,
      targetId: entry.target_id ?? null,
      createdAt: entry.created_at,
      metadata,
    };
  });

  return json({ tenantId, items, nextCursor: null }, 200);
}

// ---------------------------------------------------------------------------
// Export surface: a D1 incident returns a stable 503 instead of throwing.
// ---------------------------------------------------------------------------
async function guarded(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    console.warn("[user-admin] directory operation failed", error);
    return fail(503, "directory_unavailable");
  }
}

export function listUsers(request: Request, env: EnvWithDb): Promise<Response> {
  return guarded(() => listUsersImpl(request, env));
}
export function inviteUser(request: Request, env: EnvWithDb): Promise<Response> {
  return guarded(() => inviteUserImpl(request, env));
}
export function updateUser(request: Request, env: EnvWithDb, userId: string): Promise<Response> {
  return guarded(() => updateUserImpl(request, env, userId));
}
export function replaceUserLocations(request: Request, env: EnvWithDb, userId: string): Promise<Response> {
  return guarded(() => replaceUserLocationsImpl(request, env, userId));
}
export function listAccessAudit(request: Request, env: EnvWithDb): Promise<Response> {
  return guarded(() => listAccessAuditImpl(request, env));
}
