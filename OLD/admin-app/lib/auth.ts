/**
 * Pure admin authorization logic. Safe to import from tests and route handlers.
 * Identity originates from the Worker's verified Cloudflare Access JWT;
 * roles, property scope, and capabilities derive from verified claims and the
 * booking Worker's authoritative verified directory scope.
 */
import { PORTFOLIO_PROPERTIES, type PropertyScope } from "./blueprint-nav.ts";
import type { AccessClaims } from "../../worker/access.ts";
import { principalFromClaims, type Principal, type Role } from "../../worker/auth.ts";

export type AdminCapability =
  | "read"
  | "edit"
  | "publish"
  | "settings"
  | "recovery"
  | "destructiveMedia";

/** Every capability is checked on the server; UI visibility is never the gate. */
export const CAPABILITY_ROLES: Readonly<Record<AdminCapability, Role>> = {
  read: "viewer",
  edit: "admin",
  publish: "admin",
  settings: "admin",
  // The Worker's /api/recovery handler requires the admin role.
  recovery: "admin",
  destructiveMedia: "admin",
};

export interface AdminAuthEnv {
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ADMIN_EMAILS?: string;
  ADMIN_GROUPS?: string;
  PORTFOLIO_ADMIN_EMAILS?: string;
  PORTFOLIO_ADMIN_GROUPS?: string;
  PROPERTY_GRANTS?: string;
  TENANT_ID?: string;
}

export interface AdminSession extends Principal {
  /** Access token expiry in epoch seconds; null only for injected fixtures. */
  expiresAt: number | null;
  /** Verified booking-Worker scope, never populated from browser input. */
  propertyOptions?: readonly PropertyScope[];
  systemRole?: "system_admin" | "system_support" | null;
  systemPermissions?: string[];
}

export function authEnvFromProcess(): AdminAuthEnv {
  return {
    CF_ACCESS_TEAM_DOMAIN: process.env.CF_ACCESS_TEAM_DOMAIN,
    CF_ACCESS_AUD: process.env.CF_ACCESS_AUD,
    ADMIN_EMAILS: process.env.ADMIN_EMAILS,
    ADMIN_GROUPS: process.env.ADMIN_GROUPS,
    PORTFOLIO_ADMIN_EMAILS: process.env.PORTFOLIO_ADMIN_EMAILS,
    PORTFOLIO_ADMIN_GROUPS: process.env.PORTFOLIO_ADMIN_GROUPS,
    PROPERTY_GRANTS: process.env.PROPERTY_GRANTS,
    TENANT_ID: process.env.TENANT_ID,
  };
}

export function sessionFromClaims(claims: AccessClaims, env: AdminAuthEnv): AdminSession {
  const principal = principalFromClaims(claims, env);
  return {
    ...principal,
    expiresAt: typeof claims.exp === "number" && Number.isFinite(claims.exp) ? claims.exp : null,
  };
}

/** The authenticated booking Worker applies the authoritative D1 directory.
 * Bootstrap claims prove identity, but cannot add or remove managed grants.
 * Deploy the booking Worker before the Admin Worker so required scope fields
 * are present on all responses.
 */
export function sessionFromVerifiedScope(session: AdminSession, data: unknown): AdminSession {
  const denied: AdminSession = {
    ...session, roles: [], authorizedProperties: [], directoryRole: null,
    canManageUsers: false, canGrantAdmin: false, propertyOptions: [], systemRole:null, systemPermissions:[],
  };
  if (!data || typeof data !== "object") return denied;
  const scope = data as Record<string, unknown>;
  if (!session.tenantId || scope.tenantId !== session.tenantId ||
      typeof scope.portfolio !== "boolean" || !Array.isArray(scope.items) ||
      !Array.isArray(scope.roles) || !scope.roles.includes("viewer") ||
      scope.roles.some(role => role !== "viewer" && role !== "admin")) return denied;
  // Fail closed on malformed directoryRole or capability fields rather than normalizing.
  if (scope.directoryRole !== undefined && scope.directoryRole !== null &&
      scope.directoryRole !== "admin" && scope.directoryRole !== "editor" && scope.directoryRole !== "viewer") {
    return denied;
  }
  if (scope.canManageUsers !== undefined && typeof scope.canManageUsers !== "boolean") return denied;
  if (scope.canGrantAdmin !== undefined && typeof scope.canGrantAdmin !== "boolean") return denied;
  if (scope.systemRole !== undefined && scope.systemRole !== null &&
      scope.systemRole !== "system_admin" && scope.systemRole !== "system_support") return denied;
  if (scope.systemPermissions !== undefined && !Array.isArray(scope.systemPermissions)) return denied;
  const locations: PropertyScope[] = [];
  const ids = new Set<string>();
  for (const row of scope.items) {
    if (!row || typeof row.id !== "string" || !row.id || row.id === "all" ||
        ids.has(row.id) || typeof row.name !== "string" || typeof row.slug !== "string") return denied;
    ids.add(row.id);
    locations.push({ id: row.id, name: row.name, shortName: row.name, location: row.slug });
  }
  if (!scope.portfolio && !locations.length) return denied;
  const roles: Role[] = scope.roles.includes("admin") ? ["viewer", "admin"] : ["viewer"];
  const directoryRole = scope.directoryRole === "admin" || scope.directoryRole === "editor" ||
    scope.directoryRole === "viewer" ? scope.directoryRole : null;
  return {
    ...session, roles, directoryRole,
    authorizedProperties: scope.portfolio ? "all" : [...ids],
    canManageUsers: roles.includes("admin") && directoryRole !== "editor" && scope.canManageUsers === true,
    canGrantAdmin: roles.includes("admin") && directoryRole !== "editor" && scope.portfolio && scope.canGrantAdmin === true,
    systemRole: scope.systemRole === "system_admin" || scope.systemRole === "system_support" ? scope.systemRole : null,
    systemPermissions: Array.isArray(scope.systemPermissions) ? scope.systemPermissions.filter((p):p is string=>typeof p==="string") : [],
    propertyOptions: [...(scope.portfolio ? [PORTFOLIO_PROPERTIES[0]] : []), ...locations],
  };
}

export function can(session: AdminSession | null, capability: AdminCapability): boolean {
  if (!session) return false;
  if (!session.roles.includes(CAPABILITY_ROLES[capability])) return false;
  // Editors are content-only: keep admin-only capabilities (settings, recovery, destructive media) admin-gated.
  if (session.directoryRole === "editor") {
    return capability === "read" || capability === "edit" || capability === "publish";
  }
  if (session.directoryRole === "viewer") {
    return capability === "read";
  }
  return true;
}

/** Local sign-in state for the shell; no credential material is returned. */
export function publicSession(session: AdminSession | null) {
  if (!session) return null;
  return {
    email: session.email,
    roles: session.roles,
    tenantId: session.tenantId,
    expiresAt: session.expiresAt,
    systemRole: session.systemRole ?? null,
  };
}

/**
 * Mutations require an explicit same-origin Origin header. A missing or foreign
 * Origin fails closed. Cloudflare Access still verifies identity independently.
 */
export function isSameOriginMutation(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function assertionFromHeaders(headerList: Headers): string | null {
  const assertion = headerList.get("cf-access-jwt-assertion")?.trim();
  if (assertion) return assertion;
  const bearer = /^Bearer\s+(.+)$/i.exec(headerList.get("authorization") ?? "");
  return bearer?.[1]?.trim() ?? null;
}
