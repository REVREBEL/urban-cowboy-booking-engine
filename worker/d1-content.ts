import type { Env } from "./mews/_lib.ts";
import { getDb, listContentItems } from "./d1.ts";
import {
  authorizeScopedRequest,
  isLocalDevPreview,
  verifyLocationAuthorized, requestedProperty,
  type Principal,
} from "./auth.ts";
import { tokenFromRequest } from "./access.ts";

type Ctx = { request: Request; env: Env };

export async function onRequestGet(ctx: Ctx): Promise<Response> {
  const url = new URL(ctx.request.url);
  const requestedTenant = url.searchParams.get("tenant");
  const configuredTenant = ctx.env.TENANT_ID?.trim();

  if (!configuredTenant) return new Response(JSON.stringify({error:"tenant_scope_not_configured"}), {status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});

  // Reject cross-tenant parameter on public and private queries alike
  if (requestedTenant && requestedTenant !== configuredTenant) {
    return new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const token = tokenFromRequest(ctx.request);
  const isPreview = isLocalDevPreview(ctx.request, ctx.env);
  let principal: Principal | null = null;

  if (token || isPreview) {
    const authResult = await authorizeScopedRequest(ctx.request, ctx.env, "viewer");
    if (authResult instanceof Response) return authResult;
    principal = authResult;
  }

  const db = getDb(ctx.env);
  if (!db) {
    return new Response(JSON.stringify({ error: "D1 not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const locationId = requestedProperty(ctx.request);
  if (locationId instanceof Response) return locationId;

  if (!principal && locationId) {
    const owned = await db.prepare("SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2").bind(configuredTenant, locationId).first();
    if (!owned) return new Response(JSON.stringify({error:"forbidden"}), {status:403,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  }
  if (principal) {
    const propertyDenial = await verifyLocationAuthorized(principal, locationId, db);
    if (propertyDenial) return propertyDenial;
  }

  const tenantId = principal ? principal.tenantId : configuredTenant;
  const kind = url.searchParams.get("kind") ?? undefined;
  const rows = await listContentItems(db, { tenantId, locationId: locationId ?? undefined }, kind, true);
  const items = rows.map((r: any) => ({
    id: r.id,
    tenantId: r.tenant_id,
    locationId: r.location_id,
    kind: r.kind,
    slug: r.slug,
    status: r.status,
    currentRevisionId: r.current_revision_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
  return new Response(JSON.stringify({ items }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}