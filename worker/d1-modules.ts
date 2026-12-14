import type { Env } from "./mews/_lib.ts";
import { getDb, listScopedAddOns, listScopedExtraAssignments, listScopedUpgrades } from "./d1.ts";
import { authorizeScopedRequest, verifyLocationAuthorized, requestedProperty } from "./auth.ts";

type Ctx = { request: Request; env: Env };

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function toCamelRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = value;
  }
  return out;
}

function makeList(table: string) {
  return async (ctx: Ctx): Promise<Response> => {
    const principal = await authorizeScopedRequest(ctx.request, ctx.env, "viewer");
    if (principal instanceof Response) return principal;

    const db = getDb(ctx.env);
    if (!db) {
      return new Response(JSON.stringify({ error: "D1 not configured" }), {
        status: 503,
        headers: JSON_HEADERS,
      });
    }

    const tenantId = principal.tenantId;
    const locationId = requestedProperty(ctx.request);
    if (locationId instanceof Response) return locationId;
    const isLocationScoped = Boolean(locationId && locationId !== "all");
    const scope = { tenantId, ...(isLocationScoped ? { locationId } : {}) };

    // Enforce property authorization: fail-closed for restricted principals
    const propertyDenial = await verifyLocationAuthorized(principal, locationId, db);
    if (propertyDenial) return propertyDenial;

    // COW-158: one scoped read path for extras and upgrades. Extras carry the
    // full merchandising row plus their property assignments; upgrades carry
    // the canonical row. Ordering is deterministic (merchandising order, then
    // identity), never created_at.
    if (table === "extras") {
      // Use tenant-wide assignments so locationIds reflect all property assignments
      const scopeForAssignments = { tenantId: scope.tenantId };
      const [rows, assignments] = await Promise.all([
        listScopedAddOns(db, scope),
        listScopedExtraAssignments(db, scopeForAssignments),
      ]);
      const byExtra = new Map<string, string[]>();
      for (const assignment of assignments) {
        const list = byExtra.get(assignment.extraId) ?? [];
        list.push(assignment.locationId);
        byExtra.set(assignment.extraId, list);
      }
      return new Response(
        JSON.stringify({
          items: rows.map((row) => ({ ...row, locationIds: byExtra.get(row.id) ?? [] })),
        }),
        { status: 200, headers: JSON_HEADERS },
      );
    }

    if (table === "upgrades") {
      const rows = await listScopedUpgrades(db, scope);
      return new Response(JSON.stringify({ items: rows }), {
        status: 200,
        headers: JSON_HEADERS,
      });
    }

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
    } else {
      // rates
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
    const items = (result.results ?? []).map((row: Record<string, unknown>) => toCamelRow(row));
    return new Response(JSON.stringify({ items }), { status: 200, headers: JSON_HEADERS });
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
