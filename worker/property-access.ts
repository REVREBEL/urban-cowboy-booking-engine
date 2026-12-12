import { authorizeScopedRequest, isPropertyAuthorized, type AuthEnv } from "./auth.ts";
import { json } from "./mews/_lib.ts";

/** Return only canonical D1 locations authorized for this verified session. */
export async function listAuthorizedProperties(request: Request, env: AuthEnv & { DB?: D1Database }): Promise<Response> {
  const principal = await authorizeScopedRequest(request, env, "viewer");
  if (principal instanceof Response) return principal;
  if (!env.DB) return json({ error: "D1 not configured" }, 503, "no-store");
  const rows = await env.DB.prepare("SELECT id, name, slug FROM locations WHERE tenant_id = ?1 ORDER BY name, id").bind(principal.tenantId).all();
  const items = (rows.results ?? []).filter(row => typeof row.id === "string" && row.id !== "all" && isPropertyAuthorized(principal, row.id));
  if (principal.authorizedProperties !== "all" && !items.length) return json({ error: "forbidden" }, 403, "no-store");
  return new Response(JSON.stringify({ tenantId: principal.tenantId, portfolio: principal.authorizedProperties === "all", items }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store, private" },
  });
}
