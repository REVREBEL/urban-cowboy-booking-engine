import { propertiesForEnv, type Env } from "./mews/_lib.ts";
import { resolvePropertyLocationId } from "./app-copy.ts";
import type { TenantScope } from "./d1.ts";

/** Resolve public guest selectors only inside the Worker-bound tenant. */
export async function resolveGuestScope(request: Request, env: Env): Promise<TenantScope> {
  if (!env.DB) throw new Error("d1_not_configured");
  const tenantId = env.TENANT_ID?.trim() || "urban-cowboy";
  const scope: TenantScope = { tenantId };
  const url = new URL(request.url);
  const locations = url.searchParams.getAll("location");
  const properties = url.searchParams.getAll("property");

  if (
    locations.length > 1 || properties.length > 1 ||
    locations.some((value) => !value || value !== value.trim()) ||
    properties.some((value) => !value || value !== value.trim()) ||
    (locations.length > 0 && properties.length > 0)
  ) {
    throw new Error("ambiguous_property_scope");
  }

  if (locations.length === 1) {
    const locationId = locations[0];
    const row = await env.DB.prepare(
      "SELECT id FROM locations WHERE tenant_id=?1 AND id=?2",
    ).bind(tenantId, locationId).first();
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
export function guestScopeFailure(error: unknown): { error: string; status: number } | null {
  if (!(error instanceof Error)) return null;
  if (error.message === "d1_not_configured") return { error: "d1_not_configured", status: 503 };
  if (error.message === "property_not_found") return { error: "property_not_found", status: 404 };
  if (error.message === "ambiguous_property_scope") return { error: "invalid_property_scope", status: 400 };
  return null;
}
