/**
 * Admin endpoints for Outlets, Outlet Types, and Local Insights (Activities & Activity Locations) - COW-161.
 */
import type { Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  type Principal,
} from "./auth.ts";
import {
  outletContentPayloadSchema,
  activityPayloadSchema,
  activityLocationAssignmentSchema,
} from "../src/types/editor-contracts.ts";

const NO_STORE: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: NO_STORE });

export type AdminAuthorize = (
  request: Request,
  env: Env,
  role: "admin" | "viewer",
) => Promise<Principal | Response>;

function normalizeOutletInput(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  const lat = raw.latitude !== undefined && raw.latitude !== null && raw.latitude !== "" ? Number(raw.latitude) : null;
  const lon = raw.longitude !== undefined && raw.longitude !== null && raw.longitude !== "" ? Number(raw.longitude) : null;
  return {
    name: raw.name,
    outletName: raw.outletName ?? raw.outlet_name ?? null,
    shortName: raw.shortName ?? raw.short_name ?? null,
    slug: raw.slug,
    status: raw.status ?? "draft",
    outletTypeId: raw.outletTypeId ?? raw.outlet_type_id ?? null,
    shortDescription: raw.shortDescription ?? raw.short_description ?? null,
    longDescription: raw.longDescription ?? raw.long_description ?? null,
    hoursOfOperation: raw.hoursOfOperation ?? raw.hours_of_operation ?? null,
    addressLine1: raw.addressLine1 ?? raw.address_line_1 ?? null,
    addressLine2: raw.addressLine2 ?? raw.address_line_2 ?? null,
    city: raw.city ?? null,
    state: raw.state ?? null,
    postalCode: raw.postalCode ?? raw.postal_code ?? null,
    latitude: lat !== null && Number.isFinite(lat) ? lat : null,
    longitude: lon !== null && Number.isFinite(lon) ? lon : null,
    phone: raw.phone ?? null,
    email: raw.email ?? null,
    website: raw.website ?? null,
    instagram: raw.instagram ?? null,
    facebook: raw.facebook ?? null,
    yelp: raw.yelp ?? null,
    reservationsUrl: raw.reservationsUrl ?? raw.reservations_url ?? null,
    googleMapsUrl: raw.googleMapsUrl ?? raw.google_maps_url ?? null,
    imageMediaAssetId: raw.imageMediaAssetId ?? raw.image_media_asset_id ?? null,
  };
}

/** A portfolio principal may name any location; only this tenant's rows qualify. */
async function locationBelongsToTenant(db: D1Database, tenantId: string, locationId: string): Promise<boolean> {
  const row = await db.prepare(
    "SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2",
  ).bind(tenantId, locationId).first();
  return Boolean(row);
}

/** Map outlet unique-index violations without mislabelling an id collision as a slug conflict. */
function outletUniqueConflictResponse(error: unknown): Response | null {
  const message = error instanceof Error ? error.message : String(error);
  if (!/UNIQUE constraint failed/i.test(message)) return null;
  if (/outlets\.slug/i.test(message)) {
    return json({ error: "slug_conflict", message: "An outlet with this slug already exists" }, 409);
  }
  return json({ error: "conflict", message: "An outlet with this ID already exists" }, 409);
}

function normalizeActivityInput(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  return {
    name: raw.name ?? raw.title,
    slug: raw.slug,
    fullName: raw.fullName ?? raw.full_name ?? null,
    shortName: raw.shortName ?? raw.short_name ?? null,
    shortDescription: raw.shortDescription ?? raw.short_description ?? null,
    longDescription: raw.longDescription ?? raw.long_description ?? null,
    benefitHeadline: raw.benefitHeadline ?? raw.benefit_headline ?? null,
    benefitBody: raw.benefitBody ?? raw.benefit_body ?? null,
    marketingHeadline: raw.marketingHeadline ?? raw.marketing_headline ?? null,
    marketingSubheadline: raw.marketingSubheadline ?? raw.marketing_subheadline ?? null,
    imageName: raw.imageName ?? raw.image_name ?? null,
    imagePath: raw.imagePath ?? raw.image_path ?? null,
    active: raw.active !== undefined ? Boolean(raw.active) : true,
    sortOrder: raw.sortOrder ?? raw.sort_order ?? 0,
  };
}

export async function listAdminOutletTypes(
  request: Request,
  env: Env,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const result = await db.prepare(
    "SELECT tenant_id, id, id AS code, name, help_description, sort_order, active FROM outlet_types WHERE tenant_id = ?1 ORDER BY sort_order, name",
  ).bind(principal.tenantId).all();

  return json({ types: result.results ?? [] });
}

export async function listAdminOutlets(
  request: Request,
  env: Env,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(request.url);
  const locationId = url.searchParams.get("locationId") || url.searchParams.get("location_id");

  if (locationId && !isPropertyAuthorized(principal, locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  let query = "SELECT * FROM outlets WHERE tenant_id = ?1";
  const params: unknown[] = [principal.tenantId];

  if (locationId) {
    query += " AND location_id = ?2";
    params.push(locationId);
  } else if (principal.authorizedProperties !== "all") {
    if (principal.authorizedProperties.length === 0) {
      return json({ outlets: [] });
    }
    const placeholders = principal.authorizedProperties.map((_, i) => `?${i + 2}`).join(", ");
    query += ` AND location_id IS NOT NULL AND location_id IN (${placeholders})`;
    params.push(...principal.authorizedProperties);
  }

  query += " ORDER BY name, id";
  const result = await db.prepare(query).bind(...params).all();
  return json({ outlets: result.results ?? [] });
}

export async function getAdminOutlet(
  request: Request,
  env: Env,
  outletId: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const outlet = await db.prepare(
    "SELECT * FROM outlets WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, outletId).first() as Record<string, unknown> | null;

  if (!outlet) return json({ error: "outlet_not_found" }, 404);

  if (outlet.location_id) {
    if (!isPropertyAuthorized(principal, outlet.location_id as string)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  return json({ outlet });
}

export async function saveAdminOutlet(
  request: Request,
  env: Env,
  outletId?: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const normalized = normalizeOutletInput(rawBody);
  const parsed = outletContentPayloadSchema.safeParse(normalized);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const url = new URL(request.url);
  const rawLocationId = (rawBody as any)?.locationId ?? (rawBody as any)?.location_id ?? url.searchParams.get("locationId");

  if (!outletId) {
    // POST (creation): insert-only
    const targetId = (rawBody as any)?.id || crypto.randomUUID();
    const locationId = rawLocationId ?? null;
    if (locationId) {
      if (!isPropertyAuthorized(principal, locationId) || !(await locationBelongsToTenant(db, principal.tenantId, locationId))) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }

    const existing = await db.prepare(
      "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, targetId).first() as { location_id: string | null } | null;
    if (existing) {
      if (existing.location_id) {
        if (!isPropertyAuthorized(principal, existing.location_id)) {
          return json({ error: "forbidden" }, 403);
        }
      } else if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "An outlet with this ID already exists" }, 409);
    }

    const insertStatement = db.prepare(
      `INSERT INTO outlets (
         id, tenant_id, location_id, name, outlet_name, short_name, slug, status,
         outlet_type_id, short_description, long_description, hours_of_operation,
         address_line_1, address_line_2, city, state, postal_code, latitude, longitude,
         phone, email, website, instagram, facebook, yelp, reservations_url,
         google_maps_url, image_media_asset_id, created_at, updated_at
       ) VALUES (
         ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
         ?9, ?10, ?11, ?12,
         ?13, ?14, ?15, ?16, ?17, ?18, ?19,
         ?20, ?21, ?22, ?23, ?24, ?25, ?26,
         ?27, ?28, datetime('now'), datetime('now')
       )`,
    );
    try {
      await insertStatement.bind(
        targetId,
        principal.tenantId,
        locationId,
        value.name,
        value.outletName ?? null,
        value.shortName ?? null,
        value.slug,
        value.status,
        value.outletTypeId ?? null,
        value.shortDescription ?? null,
        value.longDescription ?? null,
        value.hoursOfOperation ?? null,
        value.addressLine1 ?? null,
        value.addressLine2 ?? null,
        value.city ?? null,
        value.state ?? null,
        value.postalCode ?? null,
        value.latitude ?? null,
        value.longitude ?? null,
        value.phone ?? null,
        value.email ?? null,
        value.website ?? null,
        value.instagram ?? null,
        value.facebook ?? null,
        value.yelp ?? null,
        value.reservationsUrl ?? null,
        value.googleMapsUrl ?? null,
        value.imageMediaAssetId ?? null,
      ).run();
    } catch (error) {
      const conflict = outletUniqueConflictResponse(error);
      if (conflict) return conflict;
      throw error;
    }

    const saved = await db.prepare(
      "SELECT * FROM outlets WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, targetId).first();

    return json({ outlet: saved }, 201);
  }

  // PUT / PATCH (update): scoped update
  const existing = await db.prepare(
    "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, outletId).first() as { location_id: string | null } | null;

  if (!existing) {
    return json({ error: "outlet_not_found" }, 404);
  }

  if (existing.location_id) {
    if (!isPropertyAuthorized(principal, existing.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  const locationId = rawLocationId !== undefined ? rawLocationId : existing.location_id;
  if (locationId) {
    if (!isPropertyAuthorized(principal, locationId) || !(await locationBelongsToTenant(db, principal.tenantId, locationId))) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  let updateRes: { meta?: { changes?: number } };
  try {
    updateRes = (await db.prepare(
      `UPDATE outlets SET
         location_id = ?3,
         name = ?4,
         outlet_name = ?5,
         short_name = ?6,
         slug = ?7,
         status = ?8,
         outlet_type_id = ?9,
         short_description = ?10,
         long_description = ?11,
         hours_of_operation = ?12,
         address_line_1 = ?13,
         address_line_2 = ?14,
         city = ?15,
         state = ?16,
         postal_code = ?17,
         latitude = ?18,
         longitude = ?19,
         phone = ?20,
         email = ?21,
         website = ?22,
         instagram = ?23,
         facebook = ?24,
         yelp = ?25,
         reservations_url = ?26,
         google_maps_url = ?27,
         image_media_asset_id = ?28,
         updated_at = datetime('now')
       WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?29`,
    ).bind(
      principal.tenantId,
      outletId,
      locationId,
      value.name,
      value.outletName ?? null,
      value.shortName ?? null,
      value.slug,
      value.status,
      value.outletTypeId ?? null,
      value.shortDescription ?? null,
      value.longDescription ?? null,
      value.hoursOfOperation ?? null,
      value.addressLine1 ?? null,
      value.addressLine2 ?? null,
      value.city ?? null,
      value.state ?? null,
      value.postalCode ?? null,
      value.latitude ?? null,
      value.longitude ?? null,
      value.phone ?? null,
      value.email ?? null,
      value.website ?? null,
      value.instagram ?? null,
      value.facebook ?? null,
      value.yelp ?? null,
      value.reservationsUrl ?? null,
      value.googleMapsUrl ?? null,
      value.imageMediaAssetId ?? null,
      existing.location_id ?? null,
    ).run()) as { meta?: { changes?: number } };
  } catch (error) {
    const conflict = outletUniqueConflictResponse(error);
    if (conflict) return conflict;
    throw error;
  }

  if ((updateRes.meta?.changes ?? 0) === 0) {
    const current = (await db.prepare(
      "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, outletId).first()) as { location_id: string | null } | null;
    if (!current) {
      return json({ error: "outlet_not_found" }, 404);
    }
    if (current.location_id) {
      if (!isPropertyAuthorized(principal, current.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Outlet scope changed concurrently" }, 409);
  }

  const saved = await db.prepare(
    "SELECT * FROM outlets WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, outletId).first();

  return json({ outlet: saved }, 200);
}

export async function deleteAdminOutlet(
  request: Request,
  env: Env,
  outletId: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const existing = await db.prepare(
    "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, outletId).first() as { location_id: string | null } | null;

  if (!existing) return json({ error: "outlet_not_found" }, 404);
  if (existing.location_id) {
    if (!isPropertyAuthorized(principal, existing.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  const deleteRes = (await db.prepare(
    "DELETE FROM outlets WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?3",
  ).bind(principal.tenantId, outletId, existing.location_id ?? null).run()) as { meta?: { changes?: number } };

  if ((deleteRes.meta?.changes ?? 0) === 0) {
    const current = (await db.prepare(
      "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, outletId).first()) as { location_id: string | null } | null;
    if (!current) {
      return json({ error: "outlet_not_found" }, 404);
    }
    if (current.location_id) {
      if (!isPropertyAuthorized(principal, current.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Outlet scope changed concurrently" }, 409);
  }

  return json({ success: true, id: outletId });
}

// ---------------------------------------------------------------------------
// Local Insights: Activities & Activity Locations
// ---------------------------------------------------------------------------

export async function listAdminActivities(
  request: Request,
  env: Env,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(request.url);
  const locationId = url.searchParams.get("locationId") || url.searchParams.get("location_id");

  if (locationId && !isPropertyAuthorized(principal, locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  let activitiesSql = "SELECT * FROM activities WHERE tenant_id = ?1 ORDER BY sort_order, name";
  const activities = (await db.prepare(activitiesSql).bind(principal.tenantId).all()).results ?? [];

  let locSql = "SELECT * FROM activity_locations WHERE tenant_id = ?1";
  const locParams: unknown[] = [principal.tenantId];
  if (locationId) {
    locSql += " AND location_id = ?2";
    locParams.push(locationId);
  } else if (principal.authorizedProperties !== "all") {
    if (principal.authorizedProperties.length === 0) {
      locSql += " AND 1 = 0";
    } else {
      const placeholders = principal.authorizedProperties.map((_, i) => `?${i + 2}`).join(", ");
      locSql += ` AND location_id IN (${placeholders})`;
      locParams.push(...principal.authorizedProperties);
    }
  }
  const locations = (await db.prepare(locSql).bind(...locParams).all()).results ?? [];

  const locsByActivity = new Map<string, any[]>();
  for (const loc of locations as any[]) {
    const list = locsByActivity.get(loc.activity_id) || [];
    list.push(loc);
    locsByActivity.set(loc.activity_id, list);
  }

  const result = activities.map((act: any) => {
    const actLocs = locsByActivity.get(act.id) || [];
    const enabledLocIds = actLocs
      .filter((l: any) => l.enabled === 1 || l.enabled === true)
      .map((l: any) => String(l.location_id));
    return {
      ...act,
      locations: actLocs,
      locationIds: enabledLocIds,
      location_ids: enabledLocIds,
    };
  });

  return json({ activities: result });
}

export async function getAdminActivity(
  request: Request,
  env: Env,
  activityId: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const activity = await db.prepare(
    "SELECT * FROM activities WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, activityId).first() as Record<string, unknown> | null;

  if (!activity) return json({ error: "activity_not_found" }, 404);

  let locSql = "SELECT * FROM activity_locations WHERE tenant_id = ?1 AND activity_id = ?2";
  const locParams: unknown[] = [principal.tenantId, activityId];
  if (principal.authorizedProperties !== "all") {
    if (principal.authorizedProperties.length === 0) {
      locSql += " AND 1 = 0";
    } else {
      const placeholders = principal.authorizedProperties.map((_, i) => `?${i + 3}`).join(", ");
      locSql += ` AND location_id IN (${placeholders})`;
      locParams.push(...principal.authorizedProperties);
    }
  }

  const locations = (await db.prepare(locSql).bind(...locParams).all()).results ?? [];
  const enabledLocIds = (locations as any[])
    .filter((l: any) => l.enabled === 1 || l.enabled === true)
    .map((l: any) => String(l.location_id));

  return json({
    activity: {
      ...activity,
      locations,
      locationIds: enabledLocIds,
      location_ids: enabledLocIds,
    },
  });
}

export async function saveAdminActivity(
  request: Request,
  env: Env,
  activityId?: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden", message: "Portfolio authorization required to modify shared activity catalog" }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const normalized = normalizeActivityInput(rawBody);
  const parsed = activityPayloadSchema.safeParse(normalized);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const targetId = activityId || (rawBody as any)?.id || crypto.randomUUID();

  await db.prepare(
    `INSERT INTO activities (
       id, tenant_id, name, slug, full_name, short_name, short_description,
       long_description, benefit_headline, benefit_body, marketing_headline,
       marketing_subheadline, image_name, image_path, active, sort_order, updated_at
     ) VALUES (
       ?1, ?2, ?3, ?4, ?5, ?6, ?7,
       ?8, ?9, ?10, ?11,
       ?12, ?13, ?14, ?15, ?16, datetime('now')
     )
     ON CONFLICT(tenant_id, id) DO UPDATE SET
       name = excluded.name,
       slug = excluded.slug,
       full_name = excluded.full_name,
       short_name = excluded.short_name,
       short_description = excluded.short_description,
       long_description = excluded.long_description,
       benefit_headline = excluded.benefit_headline,
       benefit_body = excluded.benefit_body,
       marketing_headline = excluded.marketing_headline,
       marketing_subheadline = excluded.marketing_subheadline,
       image_name = excluded.image_name,
       image_path = excluded.image_path,
       active = excluded.active,
       sort_order = excluded.sort_order,
       updated_at = datetime('now')`,
  ).bind(
    targetId,
    principal.tenantId,
    value.name,
    value.slug,
    value.fullName ?? null,
    value.shortName ?? null,
    value.shortDescription ?? null,
    value.longDescription ?? null,
    value.benefitHeadline ?? null,
    value.benefitBody ?? null,
    value.marketingHeadline ?? null,
    value.marketingSubheadline ?? null,
    value.imageName ?? null,
    value.imagePath ?? null,
    value.active ? 1 : 0,
    value.sortOrder,
  ).run();

  const saved = await db.prepare(
    "SELECT * FROM activities WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, targetId).first();

  return json({ activity: saved }, activityId ? 200 : 201);
}

export async function deleteAdminActivity(
  request: Request,
  env: Env,
  activityId: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden", message: "Portfolio authorization required to delete shared activity catalog item" }, 403);
  }

  const existing = await db.prepare(
    "SELECT id FROM activities WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, activityId).first();

  if (!existing) return json({ error: "activity_not_found" }, 404);

  await db.prepare(
    "DELETE FROM activities WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, activityId).run();

  return json({ success: true, id: activityId });
}

export async function saveActivityLocationAssignment(
  request: Request,
  env: Env,
  activityId: string,
  locationId: string,
  authorize: AdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (!isPropertyAuthorized(principal, locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    // empty body default is acceptable
  }

  const parsed = activityLocationAssignmentSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const { enabled, overrides } = parsed.data;

  await db.prepare(
    `INSERT INTO activity_locations (
       tenant_id, activity_id, location_id, enabled, overrides_json, updated_at
     ) VALUES (
       ?1, ?2, ?3, ?4, ?5, datetime('now')
     )
     ON CONFLICT(tenant_id, activity_id, location_id) DO UPDATE SET
       enabled = excluded.enabled,
       overrides_json = excluded.overrides_json,
       updated_at = datetime('now')`,
  ).bind(
    principal.tenantId,
    activityId,
    locationId,
    enabled ? 1 : 0,
    JSON.stringify(overrides),
  ).run();

  const saved = await db.prepare(
    "SELECT * FROM activity_locations WHERE tenant_id = ?1 AND activity_id = ?2 AND location_id = ?3",
  ).bind(principal.tenantId, activityId, locationId).first();

  return json({ assignment: saved });
}
