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
}

function allowlist(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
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
  };
}

/**
 * COW-163 — D1 users-directory enforcement overlay.
 *
 * The Access allowlists/claims in `principalFromClaims` remain the identity
 * bootstrap; the directory row (when one exists) then applies on top:
 *
 *   • status suspended/archived → deny. The kill-switch works even for
 *     allowlisted emails, so an authorized access change takes effect on the
 *     next request without an env redeploy.
 *   • row role editor/admin → grants the app-level admin role, scoped to the
 *     union of env/claim grants and the row's user_locations. "editor" is
 *     location-scoped by definition (the DB rejects a global editor).
 *   • is_global admin row → portfolio scope.
 *   • invited row whose subject is still the invite placeholder → bound to
 *     the verified subject and activated (audited) on first sign-in.
 *   • no row → self-register the verified user (audited once), so the
 *     directory reflects the real team.
 *
 * A D1 read failure fails OPEN to the env-derived principal: admin availability
 * during a D1 incident outranks the kill-switch for that single request (the
 * ledger records nothing for the skipped check; documented in
 * docs/application/users-access-administration.md). Registration, binding and
 * sign-in bookkeeping are all best-effort writes. The local preview identity
 * never passes through here.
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

async function findDirectoryRow(
  db: DirectoryDb,
  tenantId: string,
  principal: Principal,
): Promise<DirectoryUserRow | null> {
  if (principal.sub) {
    const bySub = await db
      .prepare("SELECT id, external_subject, email, role, status, is_global, last_sign_in_at FROM users WHERE tenant_id = ?1 AND auth_provider = 'cloudflare_access' AND external_subject = ?2")
      .bind(tenantId, principal.sub)
      .first<DirectoryUserRow>();
    if (bySub) return bySub;
  }
  if (principal.email) {
    return db
      .prepare("SELECT id, external_subject, email, role, status, is_global, last_sign_in_at FROM users WHERE tenant_id = ?1 AND lower(email) = lower(?2) AND auth_provider = 'cloudflare_access'")
      .bind(tenantId, principal.email)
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
    // Fail closed: a D1 outage must not silently bypass a suspension written
    // through the audited API. Private admin routes depend on D1 anyway.
    console.warn("[directory] lookup failed; denying to keep the kill-switch authoritative", error);
    return deny(503, "directory_unavailable");
  }

  if (!row) {
    // Self-registration is best-effort: a missing tenants row or a racing
    // insert must never lock the admin surface.
    try {
      const id = crypto.randomUUID();
      const role: "viewer" | "admin" = principal.roles.includes("admin") ? "admin" : "viewer";
      const isGlobal = role === "admin" && principal.authorizedProperties === "all" ? 1 : 0;
      await db.batch([
        db
          .prepare("INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, role, status, is_global, last_sign_in_at) VALUES (?1, ?2, 'cloudflare_access', ?3, ?4, ?5, 'active', ?6, datetime('now'))")
          .bind(id, tenantId, principal.sub || `subject:${principal.email}`, principal.email, role, isGlobal),
        auditStatement(db, tenantId, principal.email || principal.sub || "unknown", id, "user_self_registered", {
          email: principal.email,
          after: { role, status: "active", isGlobal: isGlobal === 1 },
        }),
      ]);
    } catch (error) {
      console.warn("[directory] self-registration skipped", error);
    }
    return principal;
  }

  if (row.status === "suspended") return deny(403, "user_suspended");
  if (row.status === "archived") return deny(403, "user_archived");

  const actor = principal.email || principal.sub || "unknown";
  let next: Principal = { ...principal, roles: [...principal.roles], authorizedProperties: principal.authorizedProperties };

  if (row.status === "invited" && row.external_subject.startsWith("invite:") && principal.sub) {
    try {
      await db.batch([
        db
          .prepare("UPDATE users SET external_subject = ?1, status = 'active', last_sign_in_at = datetime('now'), updated_at = datetime('now') WHERE tenant_id = ?2 AND id = ?3")
          .bind(principal.sub, tenantId, row.id),
        auditStatement(db, tenantId, actor, row.id, "user_directory_activated", {
          email: principal.email,
          before: { status: "invited" },
          after: { status: "active" },
        }),
      ]);
      row = { ...row, status: "active" };
    } catch (error) {
      console.warn("[directory] invite binding failed", error);
    }
  } else if (row.status !== "invited") {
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

  // A pending invite grants nothing until its subject binds (§4 of the COW-163
  // matrix); activation above flips the in-memory row when binding succeeds.
  if (row.status !== "invited" && (row.role === "admin" || row.role === "editor")) {
    if (!next.roles.includes("admin")) next.roles.push("admin");
    if (row.is_global === 1) {
      next.authorizedProperties = "all";
    } else {
      let grants: string[];
      try {
        grants = await directoryLocations(db, tenantId, row.id);
      } catch (error) {
        console.warn("[directory] grant lookup failed; denying to keep scope authoritative", error);
        return deny(503, "directory_unavailable");
      }
      if (next.authorizedProperties !== "all") {
        const existing = Array.isArray(next.authorizedProperties) ? next.authorizedProperties : [];
        next.authorizedProperties = [...new Set([...existing, ...grants])];
      }
    }
  }
  return next;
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
  if (principal.authorizedProperties !== "all" && !principal.authorizedProperties?.length) return deny(403, "forbidden");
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
