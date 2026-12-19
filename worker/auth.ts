// Role and tenant gate for private operational routes.
//
// Identity and tenant scope come from a verified Cloudflare Access JWT and
// server-side configuration (worker/access.ts). There is no shared-token
// fallback. A ?tenant= query parameter can narrow nothing: it is accepted only
// when it matches the configured scope and rejected otherwise.

import { tokenFromRequest, verifyAccessJwt, type AccessClaims, type AccessEnv } from "./access.ts";

export type Role = "viewer" | "admin";

export interface AuthEnv extends AccessEnv {
  // Comma-separated Access emails / group IDs allowed the admin role.
  ADMIN_EMAILS?: string;
  ADMIN_GROUPS?: string;
  // Comma-separated Access emails / group IDs granted portfolio-wide scope ("all").
  PORTFOLIO_ADMIN_EMAILS?: string;
  PORTFOLIO_ADMIN_GROUPS?: string;
  // Server-side mapping of email/group to property grants (JSON or delimited string).
  // Example JSON: '{"manager@example.com": ["catskills"], "lead@example.com": ["nashville"]}'
  PROPERTY_GRANTS?: string;
  // Tenant this Worker serves. Bound server-side; never taken from the request.
  TENANT_ID?: string;
  // COW-114: local-only D1 preview. Intentionally absent from wrangler.toml
  // [vars] and from the deploy script, so a deployed Worker never has it.
  LOCAL_DEV_PREVIEW?: string;
}

/** Plain marker header used by the local preview; never a signed assertion. */
export const LOCAL_PREVIEW_HEADER = "x-local-preview";
export const PREVIEW_EMAIL = "local-preview@invalid.local";

export interface Principal {
  sub: string;
  email: string;
  groups: string[];
  roles: Role[];
  tenantId: string;
  authorizedProperties: string[] | "all";
  /**
   * COW-163 — effective application authority after the directory overlay.
   * `directoryRole` is null for env-bootstrap principals without a row.
   * The users-administration surface requires `canManageUsers`; granting the
   * admin tier or portfolio scope requires `canGrantAdmin` (portfolio only).
   */
  directoryRole?: "viewer" | "editor" | "admin" | null;
  canManageUsers?: boolean;
  canGrantAdmin?: boolean;
  systemRole?: "system_admin" | "system_support" | null;
  systemPermissions?: string[];
}

function allowlist(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/** COW-163: which env allowlist entries reference a given email (bootstrap visibility only). */
export function envAccessSummary(email: string | null | undefined, env: AuthEnv): { admin: boolean; portfolio: boolean; grants: string[] } {
  const lower = (email ?? "").toLowerCase();
  const grants = lower ? parseGrants(env.PROPERTY_GRANTS, lower, []) : [];
  return {
    admin: Boolean(lower) && allowlist(env.ADMIN_EMAILS).includes(lower),
    portfolio: Boolean(lower) && allowlist(env.PORTFOLIO_ADMIN_EMAILS).includes(lower),
    grants,
  };
}

function parseGrants(grantsStr: string | undefined, email: string, groups: string[]): string[] {
  if (!grantsStr?.trim()) return [];
  const text = grantsStr.trim();
  const lowerEmail = email.toLowerCase();
  const lowerGroups = groups.map((g) => g.toLowerCase());
  const results: string[] = [];

  // Try JSON map first
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const map = parsed as Record<string, unknown>;
      const keys = [lowerEmail, ...lowerGroups];
      for (const [k, v] of Object.entries(map)) {
        if (keys.includes(k.toLowerCase())) {
          if (Array.isArray(v)) {
            for (const item of v) if (typeof item === "string") results.push(item);
          } else if (typeof v === "string") {
            results.push(...v.split(","));
          }
        }
      }
      return results;
    }
  } catch {
    // Fall back to delimited format: user@domain.com:catskills,nashville;group:catskills
  }

  // Format: key:prop1,prop2;key2:prop3
  const entries = text.split(";");
  for (const entry of entries) {
    const colonIdx = entry.indexOf(":");
    if (colonIdx === -1) continue;
    const key = entry.slice(0, colonIdx).trim().toLowerCase();
    const props = entry.slice(colonIdx + 1).split(",");
    if (key === lowerEmail || lowerGroups.includes(key)) {
      results.push(...props);
    }
  }

  return results;
}

export function principalFromClaims(claims: AccessClaims, env: AuthEnv): Principal {
  const groups = Array.isArray(claims.groups)
    ? claims.groups.filter((group): group is string => typeof group === "string")
    : [];
  const email = typeof claims.email === "string" ? claims.email : "";
  const roles: Role[] = ["viewer"];
  const adminEmails = allowlist(env.ADMIN_EMAILS);
  const adminGroups = allowlist(env.ADMIN_GROUPS);
  if (
    (email && adminEmails.includes(email.toLowerCase())) ||
    groups.some((group) => adminGroups.includes(group.toLowerCase()))
  ) {
    roles.push("admin");
  }

  // Derive authorizedProperties
  let authorizedProperties: string[] | "all" = [];
  const portfolioAdminEmails = allowlist(env.PORTFOLIO_ADMIN_EMAILS);
  const portfolioAdminGroups = allowlist(env.PORTFOLIO_ADMIN_GROUPS);

  const claimsProperties = claims.properties;
  const claimsLocations = claims.locations;

  const claimsHasAll =
    claimsProperties === "all" ||
    claimsLocations === "all" ||
    (Array.isArray(claimsProperties) && claimsProperties.some((p) => p === "all" || p === "*")) ||
    (Array.isArray(claimsLocations) && claimsLocations.some((l) => l === "all" || l === "*"));

  const rawProps: string[] = [];
  if (Array.isArray(claimsProperties)) {
    for (const p of claimsProperties) {
      if (typeof p === "string" && p !== "all" && p !== "*") rawProps.push(p);
    }
  } else if (
    typeof claimsProperties === "string" &&
    claimsProperties !== "all" &&
    claimsProperties !== "*"
  ) {
    rawProps.push(...claimsProperties.split(","));
  }

  if (Array.isArray(claimsLocations)) {
    for (const l of claimsLocations) {
      if (typeof l === "string" && l !== "all" && l !== "*") rawProps.push(l);
    }
  } else if (
    typeof claimsLocations === "string" &&
    claimsLocations !== "all" &&
    claimsLocations !== "*"
  ) {
    rawProps.push(...claimsLocations.split(","));
  }

  rawProps.push(...parseGrants(env.PROPERTY_GRANTS, email, groups));

  const explicitProperties = [
    ...new Set(
      rawProps
        .map((p) => p.trim())
        .filter((p) => p && p !== "all" && p !== "*"),
    ),
  ];

  if (
    claimsHasAll ||
    (email && portfolioAdminEmails.includes(email.toLowerCase())) ||
    groups.some((group) => portfolioAdminGroups.includes(group.toLowerCase()))
  ) {
    authorizedProperties = "all";
  } else if (explicitProperties.length > 0) {
    authorizedProperties = explicitProperties;
  } else {
    // Fail-closed: unassigned users or admins under an active portfolio policy without grants
    authorizedProperties = [];
  }

  return {
    sub: typeof claims.sub === "string" ? claims.sub : "",
    email,
    groups,
    roles,
    tenantId: env.TENANT_ID?.trim() ?? "",
    authorizedProperties,
    // Env bootstrap defaults; applyDirectory replaces these with the row's
    // authoritative values once a directory record exists.
    directoryRole: null,
    canManageUsers: roles.includes("admin"),
    canGrantAdmin: authorizedProperties === "all",
  };
}

function deny(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" ||
    hostname === "::1" || hostname === "[::1]";
}

/**
 * COW-114 local D1 preview gate. All three conditions must hold:
 *   1. an opt-in binding that is absent from every deployed Worker config,
 *   2. a loopback request host (a workers.dev/custom-domain request fails),
 *   3. an explicit plain-text marker header (never a JWT or shared secret).
 * A deployed Worker therefore fails closed even if the header is supplied.
 */
export function isLocalDevPreview(request: Request, env: AuthEnv): boolean {
  if (env.LOCAL_DEV_PREVIEW !== "1") return false;
  if (request.headers.get(LOCAL_PREVIEW_HEADER)?.trim() !== "1") return false;
  try {
    return isLoopbackHost(new URL(request.url).hostname);
  } catch {
    return false;
  }
}

function localPreviewPrincipal(env: AuthEnv): Principal {
  const configured = env.TENANT_ID?.trim() ?? "";
  // Local wrangler.toml carries unrendered __ENV_* placeholders; never treat
  // one as a real tenant scope for the preview identity.
  const tenantId = configured && !configured.startsWith("__ENV_")
    ? configured
    : "urban-cowboy";
  return {
    sub: "local-preview-admin",
    email: PREVIEW_EMAIL,
    groups: [],
    roles: ["viewer", "admin"],
    tenantId,
    authorizedProperties: "all",
    directoryRole: null,
    canManageUsers: true,
    canGrantAdmin: true,
  };
}

/**
 * COW-163 — D1 users-directory enforcement overlay.
 *
 * Cloudflare Access (worker/access.ts) remains the identity provider; the env
 * allowlists/claims in `principalFromClaims` are the bootstrap. Authority
 * policy (owner-approved on the #584 review):
 *
 *   • UNREGISTERED verified users → env bootstrap; they self-register a
 *     directory row mirroring their current grants (audited once).
 *   • REGISTERED users → the directory row is authoritative. Role, status and
 *     `user_locations` come exclusively from the row; env-derived
 *     permissions never override an existing row (no additive exceptions).
 *     A demotion or grant removal therefore takes effect on the next
 *     authenticated request.
 *   • `editor` = property-scoped content administration only: it satisfies
 *     the app-level admin role for content routes but `canManageUsers` is
 *     false, so the users-administration surface is unreachable at the
 *     Worker and hidden in the UI.
 *   • `admin` + `is_global` = portfolio authority (`canGrantAdmin`);
 *     scoped `admin` = property authority (`canManageUsers`, within scope).
 *   • The last active global admin is protected (API + atomic DB trigger).
 *   • Invited rows bind to the verified subject via compare-and-set
 *     (invited status + exact placeholder) on first sign-in; the activation
 *     audit writes only when the CAS actually landed. A lost bind re-reads
 *     authoritative state and denies elevation — pending invites never
 *     grant access.
 *   • Email fallback lookups match ONLY unbound placeholder rows
 *     (`invite:%` / `subject:%`); a row already bound to a different subject
 *     can never lend its role or scope to another identity.
 *
 * A D1 lookup or grant-lookup failure fails CLOSED with 503
 * `directory_unavailable`: a written suspension must never be silently
 * bypassed by an outage (private admin routes depend on D1 anyway).
 * Registration, binding and sign-in bookkeeping are best-effort writes. The
 * local preview identity never passes through here.
 */
interface DirectoryStatement {
  bind(...values: unknown[]): DirectoryStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
interface DirectoryDb {
  prepare(query: string): DirectoryStatement;
  batch(statements: DirectoryStatement[]): Promise<unknown>;
}

interface DirectoryUserRow {
  id: string;
  external_subject: string;
  email: string;
  role: "viewer" | "editor" | "admin";
  status: "invited" | "active" | "suspended" | "archived";
  is_global: number;
  last_sign_in_at: string | null;
}

const DIRECTORY_ROW_COLUMNS =
  "id, external_subject, email, role, status, is_global, last_sign_in_at";

/**
 * Identity → directory row. Subject match is authoritative. The email
 * fallback NEVER matches a row already bound to a different subject; it only
 * finds unclaimed placeholder rows so an invite can be bound (§ above).
 */
async function findDirectoryRow(
  db: DirectoryDb,
  tenantId: string,
  principal: Principal,
): Promise<DirectoryUserRow | null> {
  if (principal.sub) {
    const bySub = await db
      .prepare(`SELECT ${DIRECTORY_ROW_COLUMNS} FROM users WHERE tenant_id = ?1 AND auth_provider = 'cloudflare_access' AND external_subject = ?2`)
      .bind(tenantId, principal.sub)
      .first<DirectoryUserRow>();
    if (bySub) {
      // A row governs its identity only when BOTH subject and email agree.
      // Same subject with a different email is an identity anomaly (never
      // legitimate Access): the row must not lend its role/scope, and the
      // other identity's pending invite (if any) can still be claimed by
      // email below.
      const emailMatches =
        !principal.email || !bySub.email || bySub.email.toLowerCase() === principal.email.toLowerCase();
      if (emailMatches) return bySub;
    }
  }
  if (principal.email) {
    return db
      .prepare(`SELECT ${DIRECTORY_ROW_COLUMNS} FROM users WHERE tenant_id = ?1 AND lower(email) = lower(?2) AND auth_provider = 'cloudflare_access' AND (external_subject LIKE 'invite:%' OR external_subject = 'subject:' || ?2${principal.sub ? " OR external_subject = ?3" : ""})`)
      .bind(tenantId, principal.email, ...(principal.sub ? [principal.sub] : []))
      .first<DirectoryUserRow>();
  }
  return null;
}

async function directoryLocations(db: DirectoryDb, tenantId: string, userId: string): Promise<string[]> {
  const rows = await db
    .prepare("SELECT location_id FROM user_locations WHERE tenant_id = ?1 AND user_id = ?2")
    .bind(tenantId, userId)
    .all<{ location_id: string }>();
  return (rows.results ?? []).map((row) => row.location_id);
}

function auditStatement(db: DirectoryDb, tenantId: string, actor: string, targetId: string, action: string, metadata: Record<string, unknown>): DirectoryStatement {
  return db
    .prepare("INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, ?4, 'user', ?5, ?6)")
    .bind(crypto.randomUUID(), tenantId, actor, action, targetId, JSON.stringify(metadata));
}

export async function applyDirectory(principal: Principal, db: DirectoryDb): Promise<Principal | Response> {
  if (!principal.tenantId) return principal;
  const tenantId = principal.tenantId;
  let row: DirectoryUserRow | null;
  try {
    row = await findDirectoryRow(db, tenantId, principal);
  } catch (error) {
    console.warn("[directory] lookup failed; denying to keep the kill-switch authoritative", error);
    return deny(503, "directory_unavailable");
  }

  if (!row) {
    // Managed-email conflict check BEFORE bootstrap: an existing row bound
    // to a different subject (e.g. a suspended managed account) must deny
    // this identity — env grants never resurrect or override it (§ policy:
    // bootstrap applies only to genuinely unregistered users).
    if (principal.email) {
      let clash: { id: string } | null;
      try {
        clash = await db
          .prepare("SELECT id FROM users WHERE tenant_id = ?1 AND lower(email) = lower(?2) AND external_subject <> ?3")
          .bind(tenantId, principal.email, principal.sub || "\u0000sub")
          .first<{ id: string }>();
      } catch (error) {
        console.warn("[directory] conflict lookup failed; denying to keep the kill-switch authoritative", error);
        return deny(503, "directory_unavailable");
      }
      if (clash) return deny(403, "identity_conflict");
    }
    // Bootstrap path: self-registration mirrors the Access-derived state so
    // the next request is directory-authoritative. On a registration race we
    // re-read authoritative state — never stale bootstrap access.
    try {
      const id = crypto.randomUUID();
      const role: "viewer" | "editor" | "admin" = principal.roles.includes("admin")
        ? (principal.directoryRole === "editor" ? "editor" : "admin")
        : "viewer";
      // The row mirrors the bootstrap state: portfolio principals (env or
      // claims "all") register global; a global principal that is not an
      // admin becomes a portfolio VIEWER (read-only), never an editor.
      const isGlobal = principal.authorizedProperties === "all" ? 1 : 0;
      const envGrants = Array.isArray(principal.authorizedProperties) ? principal.authorizedProperties : [];
      const statements: DirectoryStatement[] = [
        db
          .prepare("INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, role, status, is_global, last_sign_in_at) VALUES (?1, ?2, 'cloudflare_access', ?3, ?4, ?5, 'active', ?6, datetime('now'))")
          .bind(id, tenantId, principal.sub || `subject:${principal.email}`, principal.email, role, isGlobal),
        ...envGrants.map((locationId) =>
          db.prepare("INSERT OR IGNORE INTO user_locations (tenant_id, user_id, location_id) VALUES (?1, ?2, ?3)").bind(tenantId, id, locationId),
        ),
        auditStatement(db, tenantId, principal.email || principal.sub || "unknown", id, "user_self_registered", {
          email: principal.email,
          after: { role, status: "active", isGlobal: isGlobal === 1, locations: envGrants },
        }),
      ];
      await db.batch(statements);
      return principal;
    } catch (error) {
      // Registration collided. Re-read: a row now matching THIS identity
      // (same subject double-submit) applies; otherwise this is the
      // synthetic same-subject/different-email case, which must not borrow
      // the other identity's row — it keeps its env bootstrap (never the
      // row). A managed EMAIL conflict was already denied above.
      console.warn("[directory] self-registration raced", error);
      let fresh: DirectoryUserRow | null;
      let message = "";
      try {
        fresh = await findDirectoryRow(db, tenantId, principal);
      } catch {
        return deny(503, "directory_unavailable");
      }
      message = String((error as Error)?.message ?? "");
      if (fresh && fresh.external_subject === principal.sub) {
        row = fresh;
      } else if (/UNIQUE constraint failed: users\.tenant_id, users\.email/.test(message)) {
        // A row for this managed email was committed concurrently under a
        // different subject (the pre-INSERT check raced): deny — env
        // bootstrap must never resurrect or override a managed identity.
        return deny(403, "identity_conflict");
      } else {
        // Either the SUBJECT uniqueness raced (synthetic/duplicate subject
        // tokens — keep this identity on its own env bootstrap, never the
        // other row) or the write failed transiently with no evidence of an
        // identity conflict. Both fall back to the env-derived principal;
        // managed-write paths still fail closed without a live row.
        return principal;
      }
    }
  }

  if (row.status === "suspended") return deny(403, "user_suspended");
  if (row.status === "archived") return deny(403, "user_archived");

  const actor = principal.email || principal.sub || "unknown";
  let effective: DirectoryUserRow = row;

  if (row.status === "invited") {
    // Claim-audit bind: the activation audit is written FIRST, gated on the
    // exact pre-state (invited status + the placeholder subject read under
    // this verified identity). The UPDATE applies under the same gate, so a
    // duplicate or racy claim writes no second activation event. Privileges
    // then apply only from a refreshed row matching provider, subject, email
    // and active status; suspended/archived or foreign-bound rows are denied.
    if (principal.sub) {
      try {
        await db.batch([
          db
            .prepare("INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) SELECT ?1, ?2, ?3, 'user_directory_activated', 'user', ?4, ?5 WHERE (SELECT status FROM users WHERE tenant_id = ?2 AND id = ?4) = 'invited' AND (SELECT external_subject FROM users WHERE tenant_id = ?2 AND id = ?4) = ?6")
            .bind(
              crypto.randomUUID(),
              tenantId,
              actor,
              row.id,
              JSON.stringify({ email: principal.email, before: { status: "invited" }, after: { status: "active" }, actor_email: principal.email || null, actor_sub: principal.sub || null }),
              row.external_subject,
            ),
          db
            .prepare("UPDATE users SET external_subject = ?1, status = 'active', last_sign_in_at = datetime('now'), updated_at = datetime('now') WHERE tenant_id = ?2 AND id = ?3 AND status = 'invited' AND external_subject = ?4")
            .bind(principal.sub, tenantId, row.id, row.external_subject),
        ]);
      } catch (error) {
        console.warn("[directory] invite binding failed", error);
      }
      try {
        const refreshed = await db
          .prepare(`SELECT ${DIRECTORY_ROW_COLUMNS} FROM users WHERE tenant_id = ?1 AND id = ?2`)
          .bind(tenantId, row.id)
          .first<DirectoryUserRow>();
        if (!refreshed) return deny(403, "invite_unbound");
        if (refreshed.status === "suspended") return deny(403, "user_suspended");
        if (refreshed.status === "archived") return deny(403, "user_archived");
        const identityMatches =
          refreshed.status === "active" &&
          refreshed.external_subject === principal.sub &&
          (!principal.email || String(refreshed.email ?? "").toLowerCase() === principal.email.toLowerCase());
        if (identityMatches) effective = refreshed;
      } catch {
        return deny(503, "directory_unavailable");
      }
    }
    if (effective === row) {
      // Pending invite not bound by this exact identity: deny elevation.
      return deny(403, "invite_unbound");
    }
  } else {
    const stale = !row.last_sign_in_at ||
      Date.now() / 1000 - Date.parse(`${row.last_sign_in_at.replace(" ", "T")}Z`) / 1000 > 15 * 60;
    if (stale) {
      try {
        await db.batch([
          db.prepare("UPDATE users SET last_sign_in_at = datetime('now') WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, row.id),
        ]);
      } catch {
        /* cosmetic only */
      }
    }
  }

  // Directory-authoritative application permissions (env never adds here).
  let grants: string[] = [];
  if (effective.is_global !== 1) {
    try {
      grants = await directoryLocations(db, tenantId, effective.id);
    } catch (error) {
      console.warn("[directory] grant lookup failed; denying to keep scope authoritative", error);
      return deny(503, "directory_unavailable");
    }
  }

  return {
    ...principal,
    roles: effective.role === "viewer" ? ["viewer"] : ["viewer", "admin"],
    authorizedProperties: effective.is_global === 1 ? "all" : [...new Set(grants)],
    directoryRole: effective.role,
    canManageUsers: effective.role === "admin",
    canGrantAdmin: effective.role === "admin" && effective.is_global === 1,
  };
}
async function applySystemAccess(principal: Principal, db: DirectoryDb): Promise<Principal | Response> {
  try {
    // Explicitly seeded pending identities bind only to a verified Access JWT.
    // This function is never called by the synthetic local preview path.
    if (principal.sub && principal.email) {
      const email = principal.email.toLowerCase();
      await db.batch([db.prepare(`UPDATE system_users SET external_subject=?1,updated_at=datetime('now')
        WHERE status='active' AND lower(email)=?2 AND external_subject='pending-access:' || ?2
        AND NOT EXISTS(SELECT 1 FROM system_users WHERE external_subject=?1)`).bind(principal.sub,email)]);
    }
    const row = await db.prepare(`SELECT su.id,su.role_id,sr.code AS role_code
      FROM system_users su JOIN system_roles sr ON sr.id=su.role_id
      WHERE su.status='active' AND su.external_subject=?1 AND lower(su.email)=lower(?2)
      LIMIT 1`).bind(principal.sub,principal.email).first<{id:string;role_id:string;role_code:string}>();
    if (!row || (row.role_code !== "system_admin" && row.role_code !== "system_support")) return principal;
    if (row.role_code === "system_admin") return { ...principal, systemRole:"system_admin", systemPermissions:["*"] };
    const access = await db.prepare(`SELECT a.id,a.access_mode FROM system_user_tenant_access a
      WHERE a.system_user_id=?1 AND a.tenant_id=?2`).bind(row.id,principal.tenantId).first<{id:string;access_mode:string}>();
    if (!access) return principal;
    const permissions = await db.prepare(`SELECT p.code FROM system_user_tenant_permissions ap
      JOIN system_permissions p ON p.id=ap.permission_id WHERE ap.access_id=?1 AND p.active=1`).bind(access.id).all<{code:string}>();
    return { ...principal, systemRole:"system_support", systemPermissions:(permissions.results??[]).map(p=>p.code) };
  } catch (error) {
    console.warn("[system-access] lookup failed; denying system access",error);
    return deny(503,"system_access_unavailable");
  }
}

async function verifiedPrincipal(
  request: Request,
  env: AuthEnv,
  role: Role,
): Promise<Principal | Response> {
  // Centralized local preview identity: no JWT is read, verified or forwarded
  // on this path. The real Access verification below is untouched in production.
  if (isLocalDevPreview(request, env)) {
    const principal = localPreviewPrincipal(env);
    if (!principal.roles.includes(role)) return deny(403, "forbidden");
    return principal;
  }
  const claims = await verifyAccessJwt(tokenFromRequest(request), env);
  if (!claims) return deny(401, "unauthorized");
  let principal = principalFromClaims(claims, env);
  // Tenant spoofing is rejected before any D1 work (directory included).
  const requestedTenant = new URL(request.url).searchParams.get("tenant");
  if (requestedTenant && principal.tenantId && requestedTenant !== principal.tenantId) {
    return deny(403, "forbidden");
  }
  const db = (env as AuthEnv & { DB?: DirectoryDb }).DB;
  if (db && principal.tenantId) {
    const hydrated = await applyDirectory(principal, db);
    if (hydrated instanceof Response) return hydrated;
    principal = hydrated;
    const systemAccess = await applySystemAccess(principal, db);
    if (systemAccess instanceof Response) return systemAccess;
    principal = systemAccess;
    if (principal.systemRole === "system_admin") {
      principal = { ...principal, roles:["viewer","admin"], authorizedProperties:"all", canManageUsers:true, canGrantAdmin:true };
    } else if (principal.systemRole === "system_support") {
      // Support access is tenant-assignment scoped. Delegated write permissions
      // are evaluated separately; they never silently become tenant-admin.
      principal = { ...principal, authorizedProperties:"all", roles:["viewer"] };
    }
  }
  if (!principal.roles.includes(role)) return deny(403, "forbidden");
  return principal;
}

/** Returns null when the verified principal holds the role, otherwise a response. */
export async function requireRole(
  request: Request,
  env: AuthEnv,
  role: Role,
): Promise<Response | null> {
  const result = await verifiedPrincipal(request, env, role);
  return result instanceof Response ? result : null;
}

/**
 * Returns the verified principal whose tenantId is the only scope queries may
 * use. A caller-supplied tenant value is rejected unless it matches that scope.
 */
export async function authorizeScopedRequest(
  request: Request,
  env: AuthEnv,
  role: Role,
): Promise<Principal | Response> {
  const principal = await verifiedPrincipal(request, env, role);
  if (principal instanceof Response) return principal;
  if (!principal.tenantId) return deny(503, "tenant_scope_not_configured");
  const requested = new URL(request.url).searchParams.get("tenant");
  if (requested && requested !== principal.tenantId) return deny(403, "forbidden");
  if (principal.authorizedProperties !== "all" && !principal.authorizedProperties?.length && !principal.systemRole) return deny(403, "forbidden");
  return principal;
}

export function requireViewer(request: Request, env: AuthEnv): Promise<Response | null> {
  return requireRole(request, env, "viewer");
}

export function requireAdmin(request: Request, env: AuthEnv): Promise<Response | null> {
  return requireRole(request, env, "admin");
}

export function isPropertyAuthorized(
  principal: Principal,
  locationId: string | null | undefined,
): boolean {
  if (principal.authorizedProperties === "all") return true;
  if (!locationId || locationId === "all") return false;
  return (
    Array.isArray(principal.authorizedProperties) &&
    principal.authorizedProperties.includes(locationId.trim())
  );
}

export async function verifyLocationAuthorized(
  principal: Principal,
  locationId: string | null | undefined,
  db?: { prepare: (sql: string) => { bind: (...args: any[]) => { first: () => Promise<any> } } } | null,
): Promise<Response | null> {
  const normalized = locationId?.trim();
  const isPortfolioRequest = !normalized || normalized === "all";

  if (principal.authorizedProperties === "all") {
    if (isPortfolioRequest) return null;
    if (db) {
      const loc = await db
        .prepare("SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2")
        .bind(principal.tenantId, locationId)
        .first();
      if (!loc) return deny(403, "forbidden");
    }
    return null;
  }

  // Restricted principal: portfolio requests are strictly forbidden
  if (isPortfolioRequest) {
    return deny(403, "forbidden");
  }

  if (
    !Array.isArray(principal.authorizedProperties) ||
    !principal.authorizedProperties.includes(normalized)
  ) {
    return deny(403, "forbidden");
  }

  if (db) {
    const loc = await db
      .prepare("SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, locationId)
      .first();
    if (!loc) return deny(403, "forbidden");
  }

  return null;
}

/** Verify that a principal is authorized for the given building id.
 * `authorizedProperties` holds location ids, so the building is resolved to
 * its `location_id` (within the principal's tenant) and that location is
 * checked. A missing/"all" building id is a portfolio request: allowed only
 * for portfolio principals, mirroring verifyLocationAuthorized. Unknown or
 * cross-tenant buildings fail closed with 403. Returns null when authorized,
 * or a Response on failure. */
export async function verifyBuildingAuthorized(
  principal: Principal,
  buildingId: string | null | undefined,
  db?: { prepare: (sql: string) => { bind: (...args: any[]) => { first: () => Promise<any> } } } | null,
): Promise<Response | null> {
  const normalized = buildingId?.trim();
  const isPortfolioRequest = !normalized || normalized === "all";

  if (isPortfolioRequest) {
    return principal.authorizedProperties === "all" ? null : deny(403, "forbidden");
  }

  let buildingLocationId: string | null = null;
  if (db) {
    const building = await db
      .prepare("SELECT location_id FROM buildings WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, normalized)
      .first();
    if (!building) return deny(403, "forbidden");
    buildingLocationId =
      typeof building.location_id === "string" ? building.location_id : null;
    if (!buildingLocationId) return deny(403, "forbidden");
  } else if (principal.authorizedProperties !== "all") {
    // Without the DB a restricted principal's building cannot be resolved to
    // an authorized location; fail closed rather than trusting the raw id.
    return deny(403, "forbidden");
  }

  if (principal.authorizedProperties === "all") return null;
  return Array.isArray(principal.authorizedProperties) &&
    buildingLocationId !== null &&
    principal.authorizedProperties.includes(buildingLocationId.trim())
    ? null
    : deny(403, "forbidden");
}

/** Scope parsing is shared; conflicting aliases and empty explicit values are invalid. */
export function requestedProperty(request: Request): string | null | Response {
  const params = new URL(request.url).searchParams;
  const values = ["location", "location_id", "locationId"].flatMap(key => params.getAll(key));
  if (!values.length) return null;
  if (values.some(value => !value || value !== value.trim() || value !== values[0])) return deny(403, "forbidden");
  return values[0] === "all" ? null : values[0];
}

/** Workflows without proven property-level ownership remain portfolio-only. */
export async function authorizePortfolioRequest(request: Request, env: AuthEnv, role: Role): Promise<Principal | Response> {
  const principal = await authorizeScopedRequest(request, env, role);
  if (principal instanceof Response) return principal;
  if (principal.authorizedProperties !== "all") return deny(403, "forbidden");
  const location = requestedProperty(request);
  if (location instanceof Response) return location;
  if (location !== null) return deny(403, "property_workflow_unavailable");
  return principal;
}

/** Existing portfolio workflows with a proven location filter (not a restricted-role grant). */
export async function authorizePortfolioFilteredRequest(
  request: Request, env: AuthEnv & { DB?: Parameters<typeof verifyLocationAuthorized>[2] }, role: Role,
): Promise<Principal | Response> {
  const principal = await authorizeScopedRequest(request, env, role);
  if (principal instanceof Response) return principal;
  if (principal.authorizedProperties !== "all") return deny(403, "forbidden");
  const location = requestedProperty(request);
  if (location instanceof Response) return location;
  if (location && !env.DB) return deny(503, "D1 not configured");
  const denied = await verifyLocationAuthorized(principal, location, env.DB);
  return denied ?? principal;
}

/** Platform administration is independent of tenant-admin roles. */
export async function requireSystemAdmin(request: Request, env: AuthEnv): Promise<Principal | Response> {
  const result = await verifiedPrincipal(request,env,"viewer");
  if (result instanceof Response) return result;
  return result.systemRole === "system_admin" ? result : deny(403,"system_admin_required");
}
