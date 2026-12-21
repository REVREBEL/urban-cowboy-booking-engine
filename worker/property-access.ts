import { authorizeScopedRequest, isPropertyAuthorized, requestedProperty, verifyLocationAuthorized, type AuthEnv } from "./auth.ts";
import { json } from "./mews/_lib.ts";

/** Return only canonical D1 locations authorized for this verified session. */
export async function listAuthorizedProperties(request: Request, env: AuthEnv & { DB?: D1Database }): Promise<Response> {
  const principal = await authorizeScopedRequest(request, env, "viewer");
  if (principal instanceof Response) return principal;
  if (!env.DB) return json({ error: "D1 not configured" }, 503, "no-store");
  const rows = await env.DB.prepare("SELECT id, name, slug FROM locations WHERE tenant_id = ?1 ORDER BY name, id").bind(principal.tenantId).all();
  const items = (rows.results ?? []).filter(row => typeof row.id === "string" && row.id !== "all" && isPropertyAuthorized(principal, row.id));
  if (principal.authorizedProperties !== "all" && !items.length) return json({ error: "forbidden" }, 403, "no-store");
  return new Response(JSON.stringify({ tenantId: principal.tenantId, portfolio: principal.authorizedProperties === "all", roles: principal.roles, directoryRole: principal.directoryRole ?? null, canManageUsers: principal.canManageUsers === true, canGrantAdmin: principal.canGrantAdmin === true, systemRole: principal.systemRole ?? null, systemPermissions: principal.systemPermissions ?? [], items }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store, private" },
  });
}

/** Named reference data only; no guest/session identifiers or unapproved seed data. */
export async function listAdminReferences(request: Request, env: AuthEnv & { DB?: D1Database }): Promise<Response> {
  const principal = await authorizeScopedRequest(request, env, "viewer");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const location = requestedProperty(request);
  if (location instanceof Response) return location;
  const denied = await verifyLocationAuthorized(principal, location, db);
  if (denied) return denied;
  const tenant = principal.tenantId;
  const locations = await db.prepare("SELECT id, name, slug, tenant_id FROM locations WHERE tenant_id=?1 AND (?2 IS NULL OR id=?2)").bind(tenant,location).all();
  const rooms = await db.prepare("SELECT id,name,tenant_id FROM room_types WHERE tenant_id=?1 AND (?2 IS NULL OR location_id=?2) AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=room_types.location_id AND l.tenant_id=room_types.tenant_id))").bind(tenant,location).all();
  // Buildings domain: id, name, tenant_id, location_id — scoped like room_types.
  const buildings = await db.prepare("SELECT id, name, tenant_id, location_id FROM buildings WHERE tenant_id=?1 AND (?2 IS NULL OR location_id=?2) AND EXISTS (SELECT 1 FROM locations l WHERE l.tenant_id=?1 AND l.id=buildings.location_id)").bind(tenant,location).all();
  const domains: Record<string, unknown[]> = {locations: locations.results ?? [], room_types: rooms.results ?? [], buildings: buildings.results ?? []};
  if (principal.authorizedProperties === "all" && location === null) {
    for (const domain of ["amenity_feature_categories", "amenity_feature_types"] as const) {
      const result = await db.prepare("SELECT id,name,tenant_id,active FROM "+domain+" WHERE tenant_id=?1 ORDER BY sort_order,id").bind(tenant).all();
      domains[domain] = result.results ?? [];
    }
  }
  return json({tenantId:tenant,domains},200,"no-store");
}
