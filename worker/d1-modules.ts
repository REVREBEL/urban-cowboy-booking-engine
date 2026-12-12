import type { Env } from "./mews/_lib.ts";
import { getDb } from "./d1.ts";
import { authorizeScopedRequest, verifyLocationAuthorized, requestedProperty } from "./auth.ts";

type Ctx = { request: Request; env: Env };

const TABLES: Record<string, string> = {
  events: "events",
  "add-ons": "extras",
  offers: "rates",
  upgrades: "upgrades",
};

function makeList(table: string) {
  return async (ctx: Ctx): Promise<Response> => {
    const principal = await authorizeScopedRequest(ctx.request, ctx.env, "viewer");
    if (principal instanceof Response) return principal;

    const db = getDb(ctx.env);
    if (!db) {
      return new Response(JSON.stringify({ error: "D1 not configured" }), {
        status: 503,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const url = new URL(ctx.request.url);
    const tenantId = principal.tenantId;
    const locationId = requestedProperty(ctx.request);
    if (locationId instanceof Response) return locationId;
    const isLocationScoped = Boolean(locationId && locationId !== "all");

    // Enforce property authorization: fail-closed for restricted principals
    const propertyDenial = await verifyLocationAuthorized(principal, locationId, db);
    if (propertyDenial) return propertyDenial;

    let stmt;
    if (table === "events") {
      if (isLocationScoped) {
        stmt = db
          .prepare(
            "SELECT * FROM events WHERE tenant_id = ?1 AND display_flag = 1 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=events.location_id AND l.tenant_id=events.tenant_id)) AND (location_id = ?2 OR location_id IS NULL) ORDER BY created_at DESC",
          )
          .bind(tenantId, locationId);
      } else {
        stmt = db
          .prepare("SELECT * FROM events WHERE tenant_id = ?1 AND display_flag = 1 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=events.location_id AND l.tenant_id=events.tenant_id)) ORDER BY created_at DESC")
          .bind(tenantId);
      }
    } else if (table === "extras") {
      if (isLocationScoped) {
        stmt = db
          .prepare(
            `SELECT e.* FROM extras e WHERE e.tenant_id = ?1 AND e.status = 'published'
             AND (NOT EXISTS (SELECT 1 FROM location_extras le WHERE le.tenant_id = e.tenant_id AND le.extra_id = e.id)
                  OR EXISTS (SELECT 1 FROM location_extras le WHERE le.tenant_id = e.tenant_id AND le.extra_id = e.id AND le.location_id = ?2))
             ORDER BY e.created_at DESC`,
          )
          .bind(tenantId, locationId);
      } else {
        stmt = db
          .prepare("SELECT * FROM extras WHERE tenant_id = ?1 AND status = 'published' ORDER BY created_at DESC")
          .bind(tenantId);
      }
    } else {
      // rates or upgrades
      if (isLocationScoped) {
        stmt = db
          .prepare(
            `SELECT * FROM ${table} WHERE tenant_id = ?1 AND status = 'published' AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=${table}.location_id AND l.tenant_id=${table}.tenant_id)) AND (location_id = ?2 OR location_id IS NULL) ORDER BY created_at DESC`,
          )
          .bind(tenantId, locationId);
      } else {
        stmt = db
          .prepare(`SELECT * FROM ${table} WHERE tenant_id = ?1 AND status = 'published' AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=${table}.location_id AND l.tenant_id=${table}.tenant_id)) ORDER BY created_at DESC`)
          .bind(tenantId);
      }
    }

    const result = await stmt.all();
    const items = (result.results ?? []).map((r: any) => {
      const out: any = {};
      for (const [k, v] of Object.entries(r)) {
        const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
        out[camel] = v;
      }
      return out;
    });
    return new Response(JSON.stringify({ items }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  };
}

export const eventsList = makeList("events");
export const addOnsList = makeList("extras");
export const offersList = makeList("rates");
export const upgradesList = makeList("upgrades");

export async function onRequestGetFactory(
  _ctx: Ctx,
): Promise<Response> {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}