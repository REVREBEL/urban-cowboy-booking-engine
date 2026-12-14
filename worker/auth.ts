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
  const principal = principalFromClaims(claims, env);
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
