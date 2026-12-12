import type { Env } from "./mews/_lib.ts";
import { authorizeScopedRequest, verifyLocationAuthorized, requestedProperty } from "./auth.ts";

type Ctx = { request: Request; env: Env };

export async function recoveryList(ctx: Ctx): Promise<Response> {
  // Guest recovery rows contain PII: require an allowlisted admin in scope.
  const principal = await authorizeScopedRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB ?? null;
  if (!db) {
    return new Response(JSON.stringify({ error: "D1 not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const url = new URL(ctx.request.url);
  const locationId = requestedProperty(ctx.request);
    if (locationId instanceof Response) return locationId;
  const isLocationScoped = Boolean(locationId && locationId !== "all");

  // Enforce property authorization: restricted admins cannot access recovery data without authorized scope
  const propertyDenial = await verifyLocationAuthorized(principal, locationId, db);
  if (propertyDenial) return propertyDenial;

  const stmt = isLocationScoped
    ? db
        .prepare(
          "SELECT ca.* FROM cart_abandonments ca JOIN guest_sessions gs ON gs.id = ca.session_id WHERE gs.tenant_id = ?1 AND gs.location_id = ?2 ORDER BY ca.created_at DESC LIMIT 100",
        )
        .bind(principal.tenantId, locationId)
    : db
        .prepare(
          "SELECT ca.* FROM cart_abandonments ca JOIN guest_sessions gs ON gs.id = ca.session_id WHERE gs.tenant_id = ?1 AND (gs.location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=gs.location_id AND l.tenant_id=gs.tenant_id)) ORDER BY ca.created_at DESC LIMIT 100",
        )
        .bind(principal.tenantId);

  const result = await stmt.all();
  return new Response(JSON.stringify({ items: result.results ?? [] }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}