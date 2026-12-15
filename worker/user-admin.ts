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
import {
  authorizeScopedRequest,
  envAccessSummary,
  type AuthEnv,
  type Principal,
} from "./auth.ts";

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
  // COW-163 capability separation: a directory `editor` is content-admin only.
  // The users-administration surface requires the directory `admin` tier
  // (env-bootstrap admins keep it; undefined = legacy/env principal).
  if (principal.canManageUsers === false) return fail(403, "user_admin_requires_admin");
  const db = env.DB as Db | undefined;
  if (!db) return fail(503, "D1 not configured");
  return { principal, db };
}

/** True when this caller may grant the admin tier or portfolio scope. */
function canGrantCaller(principal: Principal): boolean {
  return principal.canGrantAdmin ?? isPortfolio(principal);
}

/**
 * Commit-time actor authority re-assertion (PR #584 rounds 3–4). When the
 * directory overlay authorized the caller (a row existed at hydration,
 * `directoryRole` set), the write batch must find that SAME row still
 * active, admin tier, and portfolio-consistent. A managed identity whose
 * row vanished between hydration and commit (deletion race) fails CLOSED.
 * Only genuinely unmanaged callers — env bootstrap before first
 * registration, and the local-preview identity, which bypasses the
 * overlay architecturally inside `verifiedPrincipal` — have no row to
 * verify and rest on the env/preview trust already enforced at the gate.
 */
function actorAuthorityGate(
  p: (v: unknown) => string,
  tenantId: string,
  caller: Principal,
  callerRowId: string | null,
  decisionWasPortfolio: boolean,
): string {
  if (!callerRowId) return caller.directoryRole == null ? "1 = 1" : "1 = 0";
  return (
    `EXISTS (SELECT 1 FROM users c WHERE c.tenant_id = ${p(tenantId)} AND c.id = ${p(callerRowId)} AND c.status = 'active' AND c.role = 'admin'` +
    (decisionWasPortfolio ? " AND c.is_global = 1)" : ")")
  );
}

/**
 * The directory row this verified principal maps to. Email fallback matches
 * only unclaimed placeholder rows, mirroring worker/auth.ts: a row bound to
 * another subject never lends its identity to a different verified subject.
 */
async function callerRow(db: Db, tenantId: string, principal: Principal): Promise<UserRow | null> {
  if (principal.sub) {
    const bySub = await db
      .prepare("SELECT * FROM users WHERE tenant_id = ?1 AND auth_provider = 'cloudflare_access' AND external_subject = ?2")
      .bind(tenantId, principal.sub)
      .first<UserRow>();
    if (bySub && (!principal.email || String(bySub.email ?? "").toLowerCase() === principal.email.toLowerCase())) {
      return bySub;
    }
  }
  if (principal.email) {
    return db
      .prepare(
        "SELECT * FROM users WHERE tenant_id = ?1 AND lower(email) = lower(?2) AND auth_provider = 'cloudflare_access' AND (external_subject LIKE 'invite:%' OR external_subject = 'subject:' || ?2 OR external_subject = ?3)",
      )
      .bind(tenantId, principal.email, principal.sub || "\u0000none")
      .first<UserRow>();
  }
  return null;
}

async function locationsByUser(db: Db, tenantId: string, userIds: string[]): Promise<Map<string, { id: string; name: string | null }[]>> {
  const map = new Map<string, { id: string; name: string | null }[]>();
  // D1 caps a statement at 100 bind parameters; chunk well below that.
  const CHUNK = 90;
  for (let offset = 0; offset < userIds.length; offset += CHUNK) {
    const chunk = userIds.slice(offset, offset + CHUNK);
    const placeholders = chunk.map((_, i) => `?${i + 2}`).join(", ");
    const result = await db
      .prepare(
        "SELECT ul.user_id AS user_id, l.id AS id, l.name AS name FROM user_locations ul " +
          "JOIN locations l ON l.tenant_id = ul.tenant_id AND l.id = ul.location_id " +
          `WHERE ul.tenant_id = ?1 AND ul.user_id IN (${placeholders}) ORDER BY l.name, l.id`,
      )
      .bind(tenantId, ...chunk)
      .all<{ user_id: string; id: string; name: string | null }>();
    for (const row of result.results ?? []) {
      const list = map.get(row.user_id) ?? [];
      list.push({ id: row.id, name: row.name ?? null });
      map.set(row.user_id, list);
    }
  }
  return map;
}

/**
 * Server-side manageability. UI never decides this alone; every write repeats
 * the check against current rows and re-gates it atomically at commit time.
 * Per the owner-approved matrix, a property admin may manage ONLY users whose
 * every grant sits inside that admin's own scope (multi-property users need
 * portfolio authority — a role/status edit is tenant-wide).
 */
function manageability(
  caller: Principal,
  selfRowId: string | null,
  target: UserRow,
  targetLocations: string[],
): { manageable: boolean; blockedReason: AdminUserDto["blockedReason"] } {
  if (selfRowId && target.id === selfRowId) return { manageable: false, blockedReason: "self" };
  if (isPortfolio(caller)) return { manageable: true, blockedReason: null };
  // Property-scoped caller from here on.
  const scope = new Set(scopeArray(caller));
  if (!targetLocations.some((id) => scope.has(id))) return { manageable: false, blockedReason: "outside_scope" };
  if (target.is_global === 1) return { manageable: false, blockedReason: "target_portfolio" };
  if (target.role === "admin") return { manageable: false, blockedReason: "target_admin" };
  if (targetLocations.some((id) => !scope.has(id))) return { manageable: false, blockedReason: "multi_property" };
  if (target.status === "archived") return { manageable: false, blockedReason: "target_immutable" };
  return { manageable: true, blockedReason: null };
}

async function toDto(
  db: Db,
  caller: Principal,
  selfRowId: string | null,
  row: UserRow,
  env: AuthEnv,
): Promise<AdminUserDto> {
  const locationsMap = await locationsByUser(db, row.tenant_id, [row.id]);
  const locations = locationsMap.get(row.id) ?? [];
  const isSelf = Boolean(selfRowId && row.id === selfRowId);
  const { manageable, blockedReason } = manageability(
    caller,
    selfRowId,
    row,
    locations.map((l) => l.id),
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
    envListed: envAccessSummary(row.email, env),
  };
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
    const { manageable, blockedReason } = manageability(principal, self?.id ?? null, row, locations.map((l) => l.id));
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
      envListed: envAccessSummary(row.email, env),
    };
  });

  return json(
    {
      tenantId,
      scope: isPortfolio(principal) ? "portfolio" : "locations",
      caller: {
        email: principal.email,
        canManageUsers: principal.canManageUsers !== false,
        canGrantAdmin: canGrantCaller(principal),
        directoryRole: principal.directoryRole ?? null,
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

  if (role === "admin" && !canGrantCaller(principal)) return fail(403, "admin_grant_requires_portfolio");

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
  const claimAuditId = crypto.randomUUID();

  // Claim-audit first: the audit row is written only while the actor still
  // holds managed admin authority (and, for property admins, every granted
  // location is still inside their live grants). If the claim lands, every
  // write gates on its existence; otherwise the whole batch is a no-op and
  // the response is 409 — no invite survives a lost authority.
  const claimVals: unknown[] = [
    claimAuditId,
    tenantId,
    principal.email || principal.sub || "unknown",
    userId,
    JSON.stringify({
      email,
      after: { role, status: "invited", isGlobal: false, locations: uniqueLocations },
      reason,
      actor_email: principal.email || null,
      actor_sub: principal.sub || null,
    }),
  ];
  const cp = (v: unknown) => {
    claimVals.push(v);
    return `?${claimVals.length}`;
  };
  const claimGates = [actorAuthorityGate(cp, tenantId, principal, self?.id ?? null, isPortfolio(principal))];
  if (!isPortfolio(principal) && self?.id && uniqueLocations.length) {
    claimGates.push(
      `NOT EXISTS (SELECT 1 FROM json_each(${cp(JSON.stringify(uniqueLocations))}) w WHERE NOT EXISTS (SELECT 1 FROM user_locations c WHERE c.tenant_id = ${cp(tenantId)} AND c.user_id = ${cp(self.id)} AND c.location_id = w.value))`,
    );
  }
  const claimSql = `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) SELECT ?1, ?2, ?3, 'user_invited', 'user', ?4, ?5 WHERE ${claimGates.join(" AND ")}`;
  const claimExists = (t: string, i: string): string => `EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id = ${t} AND id = ${i})`;
  const inviteSubject = `invite:${crypto.randomUUID()}`;

  const uVals: unknown[] = [userId, tenantId, inviteSubject, email, displayName, role, self?.id ?? null];
  const up2 = (v: unknown) => {
    uVals.push(v);
    return `?${uVals.length}`;
  };
  const userSql =
    "INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, display_name, role, status, is_global, created_by) " +
    `SELECT ?1, ?2, 'cloudflare_access', ?3, ?4, ?5, ?6, 'invited', 0, ?7 WHERE ${claimExists(up2(tenantId), up2(claimAuditId))}`;

  const statements: Stmt[] = [
    db.prepare(claimSql).bind(...claimVals),
    db.prepare(userSql).bind(...uVals),
    ...uniqueLocations.map((locationId) => {
      const lVals: unknown[] = [tenantId, userId, locationId];
      const lp = (v: unknown) => {
        lVals.push(v);
        return `?${lVals.length}`;
      };
      return db
        .prepare(`INSERT OR IGNORE INTO user_locations (tenant_id, user_id, location_id) SELECT ?1, ?2, ?3 WHERE ${claimExists(lp(tenantId), lp(claimAuditId))}`)
        .bind(...lVals);
    }),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    const message = String((error as Error)?.message ?? "");
    if (message.includes("global_editor_forbidden")) return fail(400, "global_editor_forbidden");
    // A racing invite for the same tenant+email loses on the unique index.
    if (message.includes("UNIQUE constraint failed")) return fail(409, "user_exists");
    throw error;
  }

  const claim = await db.prepare("SELECT id FROM audit_logs WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, claimAuditId).first<{ id: string }>();
  if (!claim) {
    return fail(409, "concurrent_modification", { reason: "actor authority changed at commit" });
  }

  const row = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, userId).first<UserRow>();
  if (!row) return fail(503, "directory_write_unconfirmed");
  return json({ user: await toDto(db, principal, self?.id ?? null, row, env) }, 201);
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
  const targetLocations = await locationsByUser(db, tenantId, [target.id]);
  const targetLocIds = (targetLocations.get(target.id) ?? []).map((l) => l.id);

  if (self && target.id === self.id) {
    const permissionFields =
      parsed.data.role !== undefined || parsed.data.status !== undefined || parsed.data.isGlobal !== undefined;
    if (permissionFields) return fail(403, "self_modification_forbidden");
  } else {
    const { manageable, blockedReason } = manageability(principal, self?.id ?? null, target, targetLocIds);
    if (!manageable) return fail(403, blockedReason ?? "forbidden");
  }

  const { role, status, isGlobal, displayName, reason } = parsed.data;
  const touchesPermissions = role !== undefined || status !== undefined || isGlobal !== undefined;
  if (touchesPermissions && !reason) return fail(400, "reason_required");

  if (!canGrantCaller(principal) && (role === "admin" || isGlobal === true)) {
    return fail(403, "admin_grant_requires_portfolio");
  }
  if (target.is_global === 1 && !isPortfolio(principal) && touchesPermissions) return fail(403, "target_portfolio");

  const nextRole = role ?? target.role;
  const nextGlobal = isGlobal ?? target.is_global === 1;
  if (nextGlobal && nextRole === "editor") return fail(400, "global_editor_forbidden");

  const nextStatus = status ?? target.status;
  if (status && status !== target.status) {
    const edges = STATUS_EDGES[target.status];
    if (!edges.includes(status)) return fail(400, "invalid_status_transition", { from: target.status, to: status });
    if (target.status === "archived" && !isPortfolio(principal)) return fail(403, "target_immutable");
  }

  // Last active global admin guard: the tenant must keep one break-glass
  // portfolio admin after any demotion, suspension or archive. (The same
  // invariant is enforced atomically by trg_cow163_keep_last_global_admin.)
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

  // --- commit-time CAS write -------------------------------------------------
  // The UPDATE re-asserts everything the authorization decision depended on:
  //   • target permission state unchanged since the read (role/status/is_global),
  //   • the actor's directory row is still active,
  //   • for scoped actors: a shared location still exists and the target has
  //     no grant outside the actor's CURRENT directory grants.
  // A drift in any of these makes the UPDATE a no-op; the audit INSERTs are
  // each conditioned on the target actually carrying the intended new state,
  // so nothing is ledgerred for a write that did not happen.
  const scopedActor = !isPortfolio(principal) && Boolean(self?.id);
  const uVals: unknown[] = [];
  const up = (v: unknown) => {
    uVals.push(v);
    return `?${uVals.length}`;
  };
  const setBits: string[] = [];
  if (role !== undefined && role !== target.role) setBits.push(`role = ${up(role)}`);
  if (status !== undefined && status !== target.status) setBits.push(`status = ${up(status)}`);
  if (isGlobal !== undefined && isGlobal !== (target.is_global === 1)) setBits.push(`is_global = ${up(isGlobal ? 1 : 0)}`);
  if (displayName !== undefined && displayName !== target.display_name) setBits.push(`display_name = ${up(displayName)}`);

  if (!setBits.length) {
    // Nothing effective changed: no write, no audit.
    return json({ user: await toDto(db, principal, self?.id ?? null, target, env) }, 200);
  }

  const uTenant = up(tenantId);
  const uTarget = up(target.id);
  const whereBits = [
    `tenant_id = ${uTenant}`,
    `id = ${uTarget}`,
    `role = ${up(target.role)}`,
    `status = ${up(target.status)}`,
    `is_global = ${up(target.is_global)}`,
  ];
  if (scopedActor) {
    whereBits.push(
      `EXISTS (SELECT 1 FROM user_locations t JOIN user_locations c ON c.tenant_id = t.tenant_id AND c.location_id = t.location_id WHERE t.tenant_id = ${up(tenantId)} AND t.user_id = ${uTarget} AND c.tenant_id = ${up(tenantId)} AND c.user_id = ${up(self!.id)})`,
    );
    whereBits.push(
      `NOT EXISTS (SELECT 1 FROM user_locations t WHERE t.tenant_id = ${up(tenantId)} AND t.user_id = ${uTarget} AND NOT EXISTS (SELECT 1 FROM user_locations c WHERE c.tenant_id = t.tenant_id AND c.user_id = ${up(self!.id)} AND c.location_id = t.location_id))`,
    );
  }
  setBits.push("updated_at = datetime('now')");

  // Claim-audit ordering (PR #584 round 3): the FIRST permission audit is
  // written gated on the full commit-time decision inputs — target
  // pre-state (role/status/is_global exactly as read), the actor's managed
  // row still active/admin/global-consistent, and for property admins a
  // still-shared, fully-covered target. Only if that audit row landed do
  // the remaining audits and the field UPDATE execute (each additionally
  // gates on the audit row's existence). A concurrent same-destination
  // write therefore produces NO audit attributed to this actor and NO
  // false 200: the claim fails and the response is 409. A displayName-only
  // edit has no permission dimension: it keeps the pre-state + actor gate
  // and is intentionally not claim-audited (cosmetic equivalence is safe).
  const claimAuditId = crypto.randomUUID();
  const auditActor = principal.email || principal.sub || "unknown";
  const dims: Array<{ action: string; metadata: Record<string, unknown> }> = [];
  if (role !== undefined && role !== target.role) {
    dims.push({ action: "user_role_changed", metadata: { before: { role: target.role }, after: { role }, reason, actor_email: principal.email || null, actor_sub: principal.sub || null } });
  }
  if (status !== undefined && status !== target.status) {
    dims.push({ action: "user_status_changed", metadata: { before: { status: target.status }, after: { status }, reason, actor_email: principal.email || null, actor_sub: principal.sub || null } });
  }
  if (isGlobal !== undefined && isGlobal !== (target.is_global === 1)) {
    dims.push({ action: "user_global_changed", metadata: { before: { isGlobal: target.is_global === 1 }, after: { isGlobal }, reason, actor_email: principal.email || null, actor_sub: principal.sub || null } });
  }
  const hasClaim = dims.length > 0;

  const decisionGates = (p: (v: unknown) => string, withClaim: boolean): string[] => {
    const bits = [
      `EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = ${p(tenantId)} AND u.id = ${p(target.id)} AND u.role = ${p(target.role)} AND u.status = ${p(target.status)} AND u.is_global = ${p(target.is_global)})`,
      actorAuthorityGate(p, tenantId, principal, self?.id ?? null, isPortfolio(principal)),
    ];
    if (withClaim) {
      bits.push(`EXISTS (SELECT 1 FROM audit_logs al WHERE al.tenant_id = ${p(tenantId)} AND al.id = ${p(claimAuditId)})`);
    }
    if (scopedActor) {
      bits.push(
        `EXISTS (SELECT 1 FROM user_locations t JOIN user_locations c ON c.tenant_id = t.tenant_id AND c.location_id = t.location_id WHERE t.tenant_id = ${p(tenantId)} AND t.user_id = ${p(target.id)} AND c.tenant_id = ${p(tenantId)} AND c.user_id = ${p(self!.id)})`,
      );
      bits.push(
        `NOT EXISTS (SELECT 1 FROM user_locations t WHERE t.tenant_id = ${p(tenantId)} AND t.user_id = ${p(target.id)} AND NOT EXISTS (SELECT 1 FROM user_locations c WHERE c.tenant_id = t.tenant_id AND c.user_id = ${p(self!.id)} AND c.location_id = t.location_id))`,
      );
    }
    return bits;
  };

  const statements: Stmt[] = [];
  dims.forEach((dim, index) => {
    const vals: unknown[] = [index === 0 ? claimAuditId : crypto.randomUUID(), tenantId, auditActor, target.id, JSON.stringify(dim.metadata)];
    const p = (v: unknown) => {
      vals.push(v);
      return `?${vals.length}`;
    };
    const gates = decisionGates(p, index > 0);
    statements.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
           SELECT ?1, ?2, ?3, '${dim.action}', 'user', ?4, ?5 WHERE ${gates.join(" AND ")}`,
        )
        .bind(...vals),
    );
  });

  {
    // UPDATE executes only when the claim landed (or there is no permission
    // dimension); re-asserts the same decision inputs directly.
    const extraBits: string[] = [];
    if (hasClaim) {
      extraBits.push(`EXISTS (SELECT 1 FROM audit_logs al WHERE al.tenant_id = ${up(tenantId)} AND al.id = ${up(claimAuditId)})`);
    }
    extraBits.push(actorAuthorityGate(up, tenantId, principal, self?.id ?? null, isPortfolio(principal)));
    if (scopedActor) {
      extraBits.push(
        `EXISTS (SELECT 1 FROM user_locations t JOIN user_locations c ON c.tenant_id = t.tenant_id AND c.location_id = t.location_id WHERE t.tenant_id = ${up(tenantId)} AND t.user_id = ${up(target.id)} AND c.user_id = ${up(self!.id)})`,
      );
      extraBits.push(
        `NOT EXISTS (SELECT 1 FROM user_locations t WHERE t.tenant_id = ${up(tenantId)} AND t.user_id = ${up(target.id)} AND NOT EXISTS (SELECT 1 FROM user_locations c WHERE c.tenant_id = t.tenant_id AND c.user_id = ${up(self!.id)} AND c.location_id = t.location_id))`,
      );
    }
    statements.push(
      db.prepare(`UPDATE users SET ${setBits.join(", ")} WHERE ${whereBits.join(" AND ")} AND ${extraBits.join(" AND ")}`).bind(...uVals),
    );
  }

  try {
    await db.batch(statements);
  } catch (error) {
    const message = String((error as Error)?.message ?? "");
    if (message.includes("global_editor_forbidden")) return fail(400, "global_editor_forbidden");
    if (message.includes("last_portfolio_admin")) return fail(409, "last_portfolio_admin");
    throw error;
  }

  // The claim audit row is the proof that THIS attempt wrote the change;
  // its absence means the decision inputs were stale at commit time.
  if (hasClaim) {
    const claim = await db.prepare("SELECT id FROM audit_logs WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, claimAuditId).first<{ id: string }>();
    if (!claim) {
      const raced = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, target.id).first<UserRow>();
      return json({ error: "concurrent_modification", user: raced ? await toDto(db, principal, self?.id ?? null, raced, env) : null }, 409);
    }
  }

  // Re-read authoritative state; a no-op CAS means the decision input drifted.
  const row = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, target.id).first<UserRow>();
  if (!row) return fail(503, "directory_write_unconfirmed");
  const intendedApplied =
    row.role === nextRole &&
    row.status === nextStatus &&
    row.is_global === (nextGlobal ? 1 : 0) &&
    (displayName === undefined || row.display_name === displayName);
  if (!intendedApplied) {
    return json(
      {
        error: "concurrent_modification",
        user: await toDto(db, principal, self?.id ?? null, row, env),
      },
      409,
    );
  }
  return json({ user: await toDto(db, principal, self?.id ?? null, row, env) }, 200);
}

// ---------------------------------------------------------------------------
// PUT /api/admin/users/:id/locations — replace the caller-managed grants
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
  if (target.is_global === 1) return fail(409, "global_user_locations_locked");

  const targetLocations = await locationsByUser(db, tenantId, [target.id]);
  const targetLocIds = (targetLocations.get(target.id) ?? []).map((l) => l.id);
  const { manageable, blockedReason } = manageability(principal, self?.id ?? null, target, targetLocIds);
  if (!manageable) return fail(403, blockedReason ?? "forbidden");

  const wanted = [...new Set(parsed.data.locationIds)];
  const scope = new Set(scopeArray(principal));
  if (!isPortfolio(principal)) {
    const outside = wanted.filter((id) => !scope.has(id));
    if (outside.length) return fail(403, "location_out_of_caller_scope", { locations: outside });
  }
  const unknown = await unknownLocations(db, tenantId, wanted);
  if (unknown.length) return fail(404, "unknown_location", { locations: unknown });

  const before = [...targetLocIds].sort();
  const sortedWanted = [...wanted].sort();
  const wantedJson = JSON.stringify(wanted);

  // Commit-time CAS (PR #584 round 3): the audit row is written FIRST and
  // doubles as the claim. It lands only while every input the decision
  // relied on is still true at commit: the target users row
  // (role/status/is_global, non-global), the ACTOR's managed row still
  // active + admin tier (global when the decision used portfolio
  // authority), the target's LIVE grant set still equal to the snapshot
  // read during authorization, and for property admins a still-shared,
  // fully-covered target with every wanted grant inside their live scope.
  // All mutation statements gate on the claim row existing, so a stale
  // snapshot or lost authority makes the entire batch a no-op. The
  // response verifies the claim landed and the final set equals the
  // intended replacement; otherwise 409. `before` is provably the live
  // pre-state (snapshot gate) and `after` the certain outcome.
  const scopedCaller = !isPortfolio(principal) && Boolean(self?.id);
  const callerRowId = self?.id ?? null;
  const auditId = crypto.randomUUID();
  const beforeConcat = before.join(","); // location ids are ASCII slugs; SQLite BINARY order matches JS sort
  const statements: Stmt[] = [];

  const decisionGates = (p: (v: unknown) => string): string[] => {
    const tenant = p(tenantId);
    const targetId = p(target.id);
    const bits = [
      `EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = ${tenant} AND u.id = ${targetId} AND u.role = ${p(target.role)} AND u.status = ${p(target.status)} AND u.is_global = ${p(target.is_global)})`,
      actorAuthorityGate(p, tenantId, principal, callerRowId, isPortfolio(principal)),
      `(SELECT IFNULL(group_concat(g.location_id), '') FROM (SELECT location_id FROM user_locations WHERE tenant_id = ${tenant} AND user_id = ${targetId} ORDER BY location_id) g) = ${p(beforeConcat)}`,
    ];
    if (scopedCaller) {
      const caller = p(callerRowId!);
      bits.push(
        `EXISTS (SELECT 1 FROM user_locations t JOIN user_locations c ON c.tenant_id = t.tenant_id AND c.location_id = t.location_id WHERE t.tenant_id = ${tenant} AND t.user_id = ${targetId} AND c.tenant_id = ${tenant} AND c.user_id = ${caller})`,
      );
      bits.push(
        `NOT EXISTS (SELECT 1 FROM user_locations t WHERE t.tenant_id = ${tenant} AND t.user_id = ${targetId} AND NOT EXISTS (SELECT 1 FROM user_locations c WHERE c.tenant_id = t.tenant_id AND c.user_id = ${caller} AND c.location_id = t.location_id))`,
      );
      bits.push(
        `NOT EXISTS (SELECT 1 FROM json_each(${p(wantedJson)}) w WHERE NOT EXISTS (SELECT 1 FROM user_locations c WHERE c.tenant_id = ${tenant} AND c.user_id = ${caller} AND c.location_id = w.value))`,
      );
    }
    return bits;
  };
  // All claim-gated mutations bind tenantId as ?1 already; claimGate reuses
  // that placeholder and adds only the audit-id binding.
  const claimGate = (p: (v: unknown) => string, tenantRef = "?1"): string =>
    `EXISTS (SELECT 1 FROM audit_logs al WHERE al.tenant_id = ${tenantRef} AND al.id = ${p(auditId)})`;

  {
    // Claim audit: the only statement evaluating the decision gates.
    const aVals: unknown[] = [
      auditId,
      tenantId,
      principal.email || principal.sub || "unknown",
      target.id,
      JSON.stringify({ locations: before }),
      parsed.data.reason,
      principal.email || null,
      principal.sub || null,
      JSON.stringify(sortedWanted),
    ];
    const ap = (v: unknown) => {
      aVals.push(v);
      return `?${aVals.length}`;
    };
    const gates = decisionGates(ap).join(" AND ");
    statements.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
           SELECT ?1, ?2, ?3, 'user_locations_changed', 'user', ?4,
                  json_object('before', json(?5), 'after',
                    json_object('locations', json(?9)),
                    'reason', ?6, 'actor_email', ?7, 'actor_sub', ?8)
           WHERE ${gates}`,
        )
        .bind(...aVals),
    );
  }
  for (const locationId of wanted) {
    const vals: unknown[] = [tenantId, target.id, locationId];
    const p = (v: unknown) => {
      vals.push(v);
      return `?${vals.length}`;
    };
    statements.push(
      db
        .prepare(`INSERT OR IGNORE INTO user_locations (tenant_id, user_id, location_id) SELECT ?1, ?2, ?3 WHERE ${claimGate(p)}`)
        .bind(...vals),
    );
  }
  {
    const vals: unknown[] = [tenantId, target.id];
    const p = (v: unknown) => {
      vals.push(v);
      return `?${vals.length}`;
    };
    statements.push(
      db.prepare(`UPDATE users SET updated_at = datetime('now') WHERE tenant_id = ?1 AND id = ?2 AND ${claimGate(p)}`).bind(...vals),
    );
  }
  {
    const vals: unknown[] = [tenantId, target.id];
    const p = (v: unknown) => {
      vals.push(v);
      return `?${vals.length}`;
    };
    const tenant = "?1";
    const targetId = "?2";
    const scopeFilter = scopedCaller
      ? `AND location_id IN (SELECT c.location_id FROM user_locations c WHERE c.tenant_id = ${tenant} AND c.user_id = ${p(callerRowId!)})`
      : "";
    const excludeWanted = wanted.length
      ? `AND location_id NOT IN (${wanted.map((id) => p(id)).join(", ")})`
      : "";
    statements.push(
      db
        .prepare(
          `DELETE FROM user_locations WHERE tenant_id = ${tenant} AND user_id = ${targetId} ${scopeFilter} ${excludeWanted} AND ${claimGate(p)}`,
        )
        .bind(...vals),
    );
  }

  try {
    await db.batch(statements);
  } catch (error) {
    const message = String((error as Error)?.message ?? "");
    if (message.includes("global_user_cannot_have_locations")) return fail(409, "global_user_locations_locked");
    if (message.includes("last_portfolio_admin")) return fail(409, "last_portfolio_admin");
    throw error;
  }

  // Re-read authoritative state: the audit row must have landed and the
  // post-state must equal the intended replacement exactly (including an
  // empty grant set). A guard no-op or concurrent drift answers 409 instead
  // of reporting a false success for writes that never happened.
  const row = await db.prepare("SELECT * FROM users WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, target.id).first<UserRow>();
  if (!row) return fail(503, "directory_write_unconfirmed");
  const audit = await db
    .prepare("SELECT id FROM audit_logs WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, auditId)
    .first<{ id: string }>();
  const afterMap = await locationsByUser(db, tenantId, [target.id]);
  const afterIds = (afterMap.get(target.id) ?? []).map((l) => l.id).sort();
  const drift =
    row.role !== target.role ||
    row.status !== target.status ||
    row.is_global !== target.is_global ||
    !audit ||
    afterIds.length !== sortedWanted.length ||
    afterIds.some((id, index) => id !== sortedWanted[index]);
  if (drift) {
    return json({ error: "concurrent_modification", user: await toDto(db, principal, callerRowId, row, env) }, 409);
  }
  return json({ user: await toDto(db, principal, callerRowId, row, env) }, 200);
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
