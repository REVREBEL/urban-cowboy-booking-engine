import type { Env } from "../types/env.ts";

export interface TenantScope {
  tenantId: string;
  locationId?: string;
}

export interface PropertyBinding {
  key: string;
  label: string;
  configId: string;
}

export function resolveTenantId(env: Env): string {
  return env.TENANT_ID?.trim() || "urban-cowboy";
}

export function propertiesForEnv(env: Env): PropertyBinding[] {
  return [
    {
      key: "hotel",
      label: "Urban Cowboy Lodge Catskills",
      configId: env.MEWS_CONFIG_ID?.trim() || "",
    },
  ];
}

export function propertyByKey(env: Env, key: string): PropertyBinding | undefined {
  return propertiesForEnv(env).find((candidate) => candidate.key === key);
}

export function propertyByConfig(env: Env, configId: string): PropertyBinding | undefined {
  return propertiesForEnv(env).find((candidate) => candidate.configId === configId);
}

/**
 * Resolves a tenant-scoped property key (`hotel`) to its single matching D1 `locations.id`
 * via the configured Mews hotel/config identifiers.
 */
export async function resolvePropertyLocationId(
  db: D1Database,
  env: Env,
  tenantId: string,
  propertyKey: string,
): Promise<string | null> {
  const binding = propertyByKey(env, propertyKey);
  if (!binding) return null;
  const primaryKey = propertiesForEnv(env)[0]?.key;
  const identities = [
    ...new Set(
      [binding.configId, propertyKey === primaryKey ? env.MEWS_HOTEL_ID : undefined]
        .filter((value): value is string => Boolean(value?.trim()))
        .map((value) => value.trim()),
    ),
  ];
  if (!identities.length) return null;
  const placeholders = identities.map((_, index) => `?${index + 2}`).join(",");
  const result = await db
    .prepare(
      `SELECT DISTINCT id FROM locations
        WHERE tenant_id = ?1 AND mews_hotel_id IN (${placeholders})
        ORDER BY id LIMIT 2`,
    )
    .bind(tenantId, ...identities)
    .all<{ id: string }>();
  const matches = result.results ?? [];
  return matches.length === 1 ? matches[0].id : null;
}

/** Resolve public guest selectors strictly within the Worker-bound tenant. */
export async function resolveGuestScope(request: Request, env: Env): Promise<TenantScope> {
  if (!env.DB) throw new Error("d1_not_configured");
  const tenantId = resolveTenantId(env);
  const scope: TenantScope = { tenantId };
  const url = new URL(request.url);
  const locations = url.searchParams.getAll("location");
  const properties = url.searchParams.getAll("property");

  if (
    locations.length > 1 ||
    properties.length > 1 ||
    locations.some((value) => !value || value !== value.trim()) ||
    properties.some((value) => !value || value !== value.trim()) ||
    (locations.length > 0 && properties.length > 0)
  ) {
    throw new Error("ambiguous_property_scope");
  }

  if (locations.length === 1) {
    const locationId = locations[0];
    const row = await env.DB.prepare(
      "SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2",
    )
      .bind(tenantId, locationId)
      .first();
    if (!row) throw new Error("property_not_found");
    scope.locationId = locationId;
  } else if (properties.length === 1) {
    const property = properties[0];
    if (!propertiesForEnv(env).some((candidate) => candidate.key === property)) {
      throw new Error("property_not_found");
    }
    const locationId = await resolvePropertyLocationId(env.DB, env, tenantId, property);
    if (!locationId) throw new Error("d1_content_incomplete");
    scope.locationId = locationId;
  }

  return scope;
}

/** Public selectors hide cross-tenant locations behind the same 404. */
export function guestScopeFailure(error: unknown): { error: string; status: 400 | 404 | 503 } | null {
  if (!(error instanceof Error)) return null;
  if (error.message === "d1_not_configured") return { error: "d1_not_configured", status: 503 };
  if (error.message === "d1_content_incomplete") return { error: "d1_content_incomplete", status: 503 };
  if (error.message === "property_not_found") return { error: "property_not_found", status: 404 };
  if (error.message === "ambiguous_property_scope") {
    return { error: "invalid_property_scope", status: 400 };
  }
  return null;
}
