/**
 * Instagram posts admin endpoints (COW-160).
 * Curated property-scoped Instagram feed CRUD and status management.
 *
 * NOTE: All D1 SQL column names are snake_case. The JSON response uses camelCase.
 * The Zod schema (instagramPostSchema) uses camelCase. The normalizer bridges the two.
 */

import type { Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  requestedProperty,
  verifyLocationAuthorized,
  type Principal,
} from "./auth.ts";
import {
  instagramPostSchema,
  INSTAGRAM_MEDIA_TYPES,
  INSTAGRAM_POST_STATUSES,
} from "../src/types/editor-contracts.ts";
import {
  classifyInstagramUrl,
  applyInstagramDefaults,
} from "../src/lib/instagram.ts";
import {
  sanitizeRichText,
} from "../src/lib/rich-text.ts";

const NO_STORE: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: NO_STORE });

/** Map a D1 UNIQUE violation to the scoped identity field that collided. */
function uniqueConflict(error: unknown): "duplicate_slug" | "duplicate_shortcode" | null {
  const message = error instanceof Error ? error.message : String(error);
  if (!/UNIQUE constraint failed/i.test(message)) return null;
  return /shortcode/i.test(message) ? "duplicate_shortcode" : "duplicate_slug";
}

/** Canonical camelCase representation of an instagram_posts row. */
function toCamelPost(row: Record<string, any>) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    locationId: row.location_id,
    name: row.name,
    slug: row.slug,
    mediaType: row.media_type,
    caption: row.caption,
    captionRichText: row.caption_rich_text,
    instagramUrl: row.instagram_url,
    shortcode: row.shortcode,
    instagramUsername: row.instagram_username,
    imageAssetId: row.image_asset_id,
    imageUrl: row.image_url,
    sortOrder: row.sort_order,
    status: row.status,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Admin authorization helper: requires "admin" role.
 */
export async function adminAuthorize(
  request: Request,
  env: any,
  role: "admin" | "viewer",
): Promise<Principal | Response> {
  return await authorizeScopedRequest(request, env, role);
}

export type AdminAuthorize = (
  request: Request,
  env: any,
  role: "admin" | "viewer",
) => Promise<Principal | Response>;

/**
 * Normalize raw incoming payload: produce camelCase keys matching the Zod schema,
 * mapping both camelCase and snake_case from the raw body. Then apply URL-derived
 * defaults (shortcode/mediaType) but never overwrite an explicit editor shortcode.
 */
function normalizeInstagramInput(raw: any): any {
  if (!raw || typeof raw !== "object") return raw;

  const normalized: any = {};

  // Explicitly map known fields to camelCase keys
  // Accept both camelCase and snake_case from the raw body
  if (raw.name !== undefined) normalized.name = raw.name;

  if (raw.slug !== undefined) normalized.slug = raw.slug;

  // mediaType: accept mediaType, media_type, or type
  if (raw.mediaType !== undefined) normalized.mediaType = raw.mediaType;
  else if (raw.media_type !== undefined) normalized.mediaType = raw.media_type;
  else if (raw.type !== undefined) normalized.mediaType = raw.type;

  if (raw.caption !== undefined) normalized.caption = raw.caption;

  // captionRichText: accept captionRichText, caption_rich_text
  if (raw.captionRichText !== undefined)
    normalized.captionRichText = raw.captionRichText;
  else if (raw.caption_rich_text !== undefined)
    normalized.captionRichText = raw.caption_rich_text;

  if (raw.instagramUrl !== undefined) normalized.instagramUrl = raw.instagramUrl;
  else if (raw.instagram_url !== undefined) normalized.instagramUrl = raw.instagram_url;

  if (raw.shortcode !== undefined) normalized.shortcode = raw.shortcode;
  else if (raw.short_code !== undefined) normalized.shortcode = raw.short_code;

  if (raw.instagramUsername !== undefined)
    normalized.instagramUsername = raw.instagramUsername;
  else if (raw.instagram_username !== undefined)
    normalized.instagramUsername = raw.instagram_username;

  if (raw.imageAssetId !== undefined)
    normalized.imageAssetId = raw.imageAssetId;
  else if (raw.image_asset_id !== undefined)
    normalized.imageAssetId = raw.image_asset_id;

  if (raw.imageUrl !== undefined) normalized.imageUrl = raw.imageUrl;
  else if (raw.image_url !== undefined) normalized.imageUrl = raw.image_url;

  // sortOrder: accept sortOrder, sort_order
  let sortOrder = 0;
  if (raw.sortOrder !== undefined) sortOrder = Number(raw.sortOrder);
  else if (raw.sort_order !== undefined) sortOrder = Number(raw.sort_order);
  normalized.sortOrder = sortOrder;

  if (raw.status !== undefined) normalized.status = raw.status;

  // Apply URL-derived defaults (shortcode/mediaType) but do NOT overwrite
  // explicit editor shortcode
  if (normalized.instagramUrl) {
    const derived = classifyInstagramUrl(normalized.instagramUrl);
    // Only set shortcode if editor didn't provide one
    if (!normalized.shortcode) {
      normalized.shortcode = derived.shortcode || "";
    }
    // Only set mediaType if editor didn't provide one (or provided "unknown")
    if (!normalized.mediaType || normalized.mediaType === "unknown") {
      normalized.mediaType = derived.mediaType;
    }
  }

  return normalized;
}

/**
 * Duplicate slug/shortcode check for (tenant_id, location_id) scope.
 * Correct form: WHERE tenant_id=?1 AND location_id=?2 AND (slug=?3 OR shortcode=?4) [AND id != ?5]
 * Returns 'duplicate_slug' | 'duplicate_shortcode' | null.
 */
async function checkDuplicateSlugShortcode(
  db: any,
  tenantId: string,
  locationId: string,
  slug: string,
  shortcode: string,
  excludeId?: string,
): Promise<"duplicate_slug" | "duplicate_shortcode" | null> {
  const bindings: any[] = [tenantId, locationId, slug, shortcode];
  let where = "WHERE tenant_id = ?1 AND location_id = ?2 AND (slug = ?3 OR shortcode = ?4)";
  if (excludeId) {
    where += " AND id != ?5";
    bindings.push(excludeId);
  }

  const result = await db.prepare(
    `SELECT id, slug, shortcode FROM instagram_posts ${where}`,
  ).bind(...bindings).first();

  if (result) {
    if (result.slug === slug) return "duplicate_slug";
    if (result.shortcode === shortcode) return "duplicate_shortcode";
  }
  return null;
}

/** Guest route: list published instagram posts for a property (public, no admin auth). */
export async function listGuestInstagramPosts(
  request: Request,
  env: Env,
): Promise<Response> {
  // Read configured tenant from env (never trust caller-supplied tenantId)
  const configuredTenant = env.TENANT_ID?.trim();
  if (!configuredTenant) {
    return json({ error: "tenant_scope_not_configured" }, 503);
  }

  // Reject a tenant query param that differs from the configured tenant
  const url = new URL(request.url);
  const queryTenant = url.searchParams.get("tenant");
  if (queryTenant && queryTenant !== configuredTenant) {
    return json({ error: "forbidden" }, 403);
  }

  // Scope by configured tenant only
  const principalTenantId = configuredTenant;

  // Accept: locationId, location_id, or location (client rewrites to `location`).
  // requestedProperty returns a Response for conflicting/invalid property values.
  const requestedProp = requestedProperty(request);
  if (requestedProp instanceof Response) return requestedProp;
  const locationId = requestedProp;
  // Public guest feed MUST be property-scoped; do not allow portfolio-wide queries.
  if (!locationId) {
    return json({ error: "location_required", message: "Property scope is required for guest feed" }, 400);
  }

  // Accept: mediaType or type (type is the client alias)
  const mediaType = url.searchParams.get("mediaType") || url.searchParams.get("type");

  let query = `
    SELECT ip.id, ip.name, ip.slug, ip.media_type, ip.shortcode, ip.instagram_username,
           ip.instagram_url, ip.caption, ip.caption_rich_text, ip.sort_order, ip.status,
           COALESCE(v.squarespace_url, a.squarespace_url) AS hostedImageUrl,
           ip.image_url AS imageUrl
    FROM instagram_posts ip
    LEFT JOIN media_assets a ON a.id = ip.image_asset_id AND a.tenant_id = ip.tenant_id
    LEFT JOIN media_assets_metadata md ON md.media_asset_id = ip.image_asset_id AND md.tenant_id = ip.tenant_id
    LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = ip.image_asset_id
    WHERE ip.tenant_id = ?1 AND ip.status = 'published'
  `;
  const bindings: any[] = [principalTenantId];

  if (locationId) {
    query += ` AND ip.location_id = ?2`;
    bindings.push(locationId);
  }

  if (mediaType) {
    query += ` AND ip.media_type = ?3`;
    bindings.push(mediaType);
  }

  query += ` ORDER BY ip.sort_order, ip.id`;

  const db = env.DB;
  if (!db) return json({ error: "D1 not configured", posts: [] }, 503);

  const result = await db.prepare(query).bind(...bindings).all();
  const posts = (result.results ?? []) as any[];

  // Map to guest-safe camelCase fields, sanitize captionRichText
  const guestPosts = posts.map((p: any) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    mediaType: p.media_type,
    shortcode: p.shortcode,
    instagramUsername: p.instagram_username,
    instagramUrl: p.instagram_url,
    caption: p.caption,
    captionRichText: p.caption_rich_text ? sanitizeRichText(p.caption_rich_text) : null,
    imageUrl: p.imageUrl,
    hostedImageUrl: p.hostedImageUrl,
    sortOrder: p.sort_order,
    publishedAt: p.published_at,
    status: p.status,
  }));

  return json({ posts: guestPosts });
}

/** Admin: list Instagram posts with filters. */
export async function listAdminInstagramPosts(
  request: Request,
  env: any,
  authorize: AdminAuthorize = adminAuthorize,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(request.url);
  // Accept: locationId, location_id, or location (client rewrites to `location`)
  const locationId = url.searchParams.get("locationId") || url.searchParams.get("location_id") || url.searchParams.get("location");
  // Accept: mediaType or type (type is the client alias)
  const mediaType = url.searchParams.get("mediaType") || url.searchParams.get("type");
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q"); // slug/name/shortcode like

  let query = `
    SELECT ip.*
    FROM instagram_posts ip
    WHERE ip.tenant_id = ?1
  `;
  const bindings: any[] = [principal.tenantId];

  // Property authorization: filter by authorized locations
  if (locationId) {
    const locationAuthDenial = await verifyLocationAuthorized(principal, locationId, db);
    if (locationAuthDenial) return locationAuthDenial;
    query += ` AND ip.location_id = ?2`;
    bindings.push(locationId);
  } else if (principal.authorizedProperties !== "all") {
    // If the principal has specific authorized properties, filter accordingly
    if (principal.authorizedProperties.length === 0) {
      return json({ posts: [] });
    }
    // Use verifyLocationAuthorized for each location to ensure tenant-scoped existence
    const authorizedLocations: string[] = [];
    for (const locId of principal.authorizedProperties) {
      const locCheck = await db.prepare(
        "SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2"
      ).bind(principal.tenantId, locId).first();
      if (locCheck) authorizedLocations.push(locId);
    }
    if (authorizedLocations.length === 0) {
      return json({ posts: [] });
    }
    const placeholders = authorizedLocations.map((_, i) => `?${i + 2}`).join(", ");
    query += ` AND ip.location_id IN (${placeholders})`;
    bindings.push(...authorizedLocations);
  }

  if (mediaType) {
    query += ` AND ip.media_type = ?${bindings.length + 1}`;
    bindings.push(mediaType);
  }

  if (status) {
    query += ` AND ip.status = ?${bindings.length + 1}`;
    bindings.push(status);
  }

  if (q) {
    // q can match slug or shortcode or name (partial, case-insensitive)
    query += ` AND (LOWER(ip.slug) LIKE LOWER(?${bindings.length + 1}) OR LOWER(ip.shortcode) LIKE LOWER(?${bindings.length + 1}) OR LOWER(ip.name) LIKE LOWER(?${bindings.length + 1}))`;
    bindings.push(`%${q}%`);
  }

  query += ` ORDER BY ip.sort_order, ip.id`;

  const result = await db.prepare(query).bind(...bindings).all();
  const posts = (result.results ?? []) as Record<string, any>[];

  return json({ posts: posts.map(toCamelPost) });
}

/** Admin: get a single Instagram post. */
export async function getAdminInstagramPost(
  request: Request,
  env: any,
  id: string,
  authorize: AdminAuthorize = adminAuthorize,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  // First check existence and property authorization
  const post = await db.prepare(
    "SELECT * FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, id).first() as any | null;

  if (!post) return json({ error: "post_not_found" }, 404);

  // Property authorization with tenant-scoped location verification
  const locationAuthDenial = await verifyLocationAuthorized(principal, post.location_id, db);
  if (locationAuthDenial) return locationAuthDenial;

  // Map snake_case DB row to camelCase response
  return json({
    post: {
      id: post.id,
      tenant_id: post.tenant_id,
      location_id: post.location_id,
      name: post.name,
      slug: post.slug,
      mediaType: post.media_type,
      shortcode: post.shortcode,
      instagramUsername: post.instagram_username,
      instagramUrl: post.instagram_url,
      caption: post.caption,
      captionRichText: post.caption_rich_text,
      imageAssetId: post.image_asset_id,
      imageUrl: post.image_url,
      sortOrder: post.sort_order,
      status: post.status,
      published_at: post.published_at,
      created_at: post.created_at,
      updated_at: post.updated_at,
    },
  });
}

/** Admin: create or update an Instagram post. */
export async function saveAdminInstagramPost(
  request: Request,
  env: any,
  id?: string,
  authorize: AdminAuthorize = adminAuthorize,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: any;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json", message: "Request body must be valid JSON" }, 400);
  }

  // Normalize: camelCase keys matching Zod schema
  const normalized = normalizeInstagramInput(rawBody);

  // Parse with Zod schema (camelCase)
  const parsed = instagramPostSchema.safeParse(normalized);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const url = new URL(request.url);
  const rawLocationId = rawBody.locationId ?? rawBody.location_id ?? url.searchParams.get("locationId");

  // Helper to run a SQL statement and check result
  const runStmt = (
    sql: string,
    bindings: any[],
  ): Promise<{ meta?: { changes?: number } }> =>
    db.prepare(sql).bind(...bindings).run();

  // For create (no id) or update (with id)
  if (!id) {
    // --- CREATE ---
    const targetId = (rawBody as any)?.id || crypto.randomUUID();

    // Enforce locationId requirement
    if (!rawLocationId) {
      return json({ error: "location_id_required", message: "locationId is required for create" }, 400);
    }

    // Use verifyLocationAuthorized which checks both tenant-scoped existence and authorization
    const locationAuthDenial = await verifyLocationAuthorized(principal, rawLocationId, db);
    if (locationAuthDenial) return locationAuthDenial;

    // Check duplicate slug and shortcode scoped to (tenant_id, location_id)
    const dupCheck = await checkDuplicateSlugShortcode(
      db,
      principal.tenantId,
      rawLocationId,
      value.slug,
      value.shortcode,
    );
    if (dupCheck) {
      return json({ error: dupCheck }, 409);
    }

    // Verify image_asset_id is a same-tenant media_assets row AND belongs to the same property (or is global)
    if (value.imageAssetId) {
      const assetCheck = await db.prepare(
        "SELECT id, location_id FROM media_assets WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, value.imageAssetId).first();
      if (!assetCheck) {
        return json({ error: "image_asset_not_found", message: "imageAssetId not found in same tenant" }, 400);
      }
      // Cross-property asset assignment not allowed: asset must be global (location_id IS NULL) or match the post's location_id
      if (assetCheck.location_id && assetCheck.location_id !== rawLocationId) {
        return json({ error: "image_asset_cross_property", message: "imageAssetId belongs to a different property" }, 400);
      }
    }

    // CREATE: force status to 'draft' so published_at CHECK cannot fail
    // Use D1 datetime('now') expression for created_at/updated_at
    try {
      await runStmt(
      `INSERT INTO instagram_posts (
        id, tenant_id, location_id, name, slug, media_type, caption, caption_rich_text,
        instagram_url, shortcode, instagram_username, image_asset_id, image_url,
        sort_order, status, created_at, updated_at
      ) VALUES (
        ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, datetime('now'), datetime('now')
      )`,
      [
        targetId,
        principal.tenantId,
        rawLocationId,
        value.name,
        value.slug,
        value.mediaType,
        value.caption ?? null,
        sanitizeRichText(value.captionRichText),
        value.instagramUrl ?? null,
        value.shortcode,
        value.instagramUsername,
        value.imageAssetId ?? null,
        value.imageUrl ?? null,
        value.sortOrder,
        "draft", // always draft on create
      ],
      );
    } catch (error) {
      const conflict = uniqueConflict(error);
      if (conflict) return json({ error: conflict }, 409);
      throw error;
    }

    const saved = await db.prepare(
      "SELECT id, tenant_id, location_id, name, slug, media_type, caption, caption_rich_text, instagram_url, shortcode, instagram_username, image_asset_id, image_url, sort_order, status, published_at, created_at, updated_at FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, targetId).first();

    // Map snake_case to camelCase for response
    return json({
      post: {
        id: saved.id,
        tenantId: saved.tenant_id,
        locationId: saved.location_id,
        name: saved.name,
        slug: saved.slug,
        mediaType: saved.media_type,
        shortcode: saved.shortcode,
        instagramUsername: saved.instagram_username,
        instagramUrl: saved.instagram_url,
        caption: saved.caption,
        captionRichText: saved.caption_rich_text,
        imageAssetId: saved.image_asset_id,
        imageUrl: saved.image_url,
        sortOrder: saved.sort_order,
        status: saved.status,
        publishedAt: saved.published_at,
        createdAt: saved.created_at,
        updatedAt: saved.updated_at,
      }
    }, 201);
  }

  // --- UPDATE (id provided) ---
  const existing = await db.prepare(
    "SELECT * FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, id).first() as any | null;

  if (!existing) {
    return json({ error: "post_not_found" }, 404);
  }

  // Property authorization: check existing post's location
  if (existing.location_id) {
    if (!isPropertyAuthorized(principal, existing.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  // Resolve the location ID for this update: use rawLocationId from body/query,
  // fallback to existing.location_id
  const finalLocationId = rawLocationId !== undefined ? rawLocationId : existing.location_id;

  if (!finalLocationId) {
    return json({ error: "location_id_required", message: "locationId is required" }, 400);
  }

  // Use verifyLocationAuthorized which checks both tenant-scoped existence and authorization
  const locationAuthDenial = await verifyLocationAuthorized(principal, finalLocationId, db);
  if (locationAuthDenial) return locationAuthDenial;

  // Check duplicate slug and shortcode on update (excluding self)
  const dupCheck = await checkDuplicateSlugShortcode(
    db,
    principal.tenantId,
    finalLocationId,
    value.slug,
    value.shortcode,
    id,
  );
  if (dupCheck) {
    return json({ error: dupCheck }, 409);
  }

  // Verify image_asset_id is a same-tenant media_assets row AND belongs to the same property (or is global)
  if (value.imageAssetId) {
    const assetCheck = await db.prepare(
      "SELECT id, location_id FROM media_assets WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, value.imageAssetId).first();
    if (!assetCheck) {
      return json({ error: "image_asset_not_found", message: "imageAssetId not found in same tenant" }, 400);
    }
    // Cross-property asset assignment not allowed: asset must be global (location_id IS NULL) or match the post's location_id
    if (assetCheck.location_id && assetCheck.location_id !== finalLocationId) {
      return json({ error: "image_asset_cross_property", message: "imageAssetId belongs to a different property" }, 400);
    }
  }

  // Normalize/sanitize captionRichText
  const sanitizedCaptionRichText = value.captionRichText != null
    ? sanitizeRichText(value.captionRichText)
    : null;

  // URL-derived defaults were already applied by the normalizer.
  const workingValue = value;

  // CAS: UPDATE ... WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?3
  // We use location_id IS ?3 to detect scope change (if location_id changes,
  // the CAS will fail because the old location_id won't match the new one)
  let updateRes: { meta?: { changes?: number } };
  try {
  updateRes = await db.prepare(
    `UPDATE instagram_posts SET
       name = ?3,
       slug = ?4,
       media_type = ?5,
       caption = ?6,
       caption_rich_text = ?7,
       instagram_url = ?8,
       shortcode = ?9,
       instagram_username = ?10,
       image_asset_id = ?11,
       image_url = ?12,
       sort_order = ?13,
       status = ?14,
       updated_at = datetime('now')
     WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?15`,
  ).bind(
    principal.tenantId,
    id,
    workingValue.name,
    workingValue.slug,
    workingValue.mediaType,
    workingValue.caption ?? null,
    sanitizedCaptionRichText,
    workingValue.instagramUrl ?? null,
    workingValue.shortcode,
    workingValue.instagramUsername,
    // Explicit null clears the association; an omitted field keeps the current asset.
    (Object.prototype.hasOwnProperty.call(rawBody, "imageAssetId")
      || Object.prototype.hasOwnProperty.call(rawBody, "image_asset_id"))
      ? (value.imageAssetId ?? null)
      : (existing.image_asset_id ?? null),
    workingValue.imageUrl ?? null,
    workingValue.sortOrder,
    // Status transitions are owned by the /status endpoint so published_at
    // can never be left inconsistent with the published status.
    existing.status,
    existing.location_id ?? null,
  ).run();
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return json({ error: conflict }, 409);
    throw error;
  }

  // Check if the update actually affected rows (CAS gate)
  if ((updateRes.meta?.changes ?? 0) === 0) {
    // Could be concurrent scope change, deletion, or modification
    const current = await db.prepare(
      "SELECT location_id FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, id).first() as { location_id: string | null } | null;

    if (!current) {
      return json({ error: "post_not_found" }, 404);
    }
    // Check if location_id actually changed (concurrent scope change)
    if (current.location_id !== existing.location_id) {
      if (current.location_id) {
        if (!isPropertyAuthorized(principal, current.location_id)) {
          return json({ error: "forbidden" }, 403);
        }
      } else if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "Instagram post location_id changed concurrently" }, 409);
    }
    // Row exists, location_id unchanged -> concurrent modification
    if (current.location_id) {
      if (!isPropertyAuthorized(principal, current.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Instagram post modified concurrently, please reload" }, 409);
  }

  const saved = await db.prepare(
    "SELECT id, tenant_id, location_id, name, slug, media_type, caption, caption_rich_text, instagram_url, shortcode, instagram_username, image_asset_id, image_url, sort_order, status, published_at, created_at, updated_at FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, id).first();

  // Map snake_case to camelCase for response
  return json({
    post: {
      id: saved.id,
      tenantId: saved.tenant_id,
      locationId: saved.location_id,
      name: saved.name,
      slug: saved.slug,
      mediaType: saved.media_type,
      shortcode: saved.shortcode,
      instagramUsername: saved.instagram_username,
      instagramUrl: saved.instagram_url,
      caption: saved.caption,
      captionRichText: saved.caption_rich_text,
      imageAssetId: saved.image_asset_id,
      imageUrl: saved.image_url,
      sortOrder: saved.sort_order,
      status: saved.status,
      publishedAt: saved.published_at,
      createdAt: saved.created_at,
      updatedAt: saved.updated_at,
    }
  }, 200);
}

/** Admin: delete an Instagram post. */
export async function deleteAdminInstagramPost(
  request: Request,
  env: any,
  id: string,
  authorize: AdminAuthorize = adminAuthorize,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const existing = await db.prepare(
    "SELECT location_id FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, id).first() as { location_id: string | null } | null;

  if (!existing) return json({ error: "post_not_found" }, 404);

  // Property authorization with tenant-scoped location verification
  const locationAuthDenial = await verifyLocationAuthorized(principal, existing.location_id, db);
  if (locationAuthDenial) return locationAuthDenial;

  const deleteRes = await db.prepare(
    "DELETE FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?3",
  ).bind(principal.tenantId, id, existing.location_id ?? null).run();

  if ((deleteRes.meta?.changes ?? 0) === 0) {
    const current = await db.prepare(
      "SELECT location_id FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, id).first() as { location_id: string | null } | null;
    if (!current) {
      return json({ error: "post_not_found" }, 404);
    }
    // Check if location_id actually changed (concurrent scope change)
    if (current.location_id !== existing.location_id) {
      if (current.location_id) {
        if (!isPropertyAuthorized(principal, current.location_id)) {
          return json({ error: "forbidden" }, 403);
        }
      } else if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "Instagram post location_id changed concurrently" }, 409);
    }
    // Row exists, location_id unchanged -> concurrent modification
    if (current.location_id) {
      if (!isPropertyAuthorized(principal, current.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Instagram post modified concurrently, please reload" }, 409);
  }

  return json({ success: true, id: id });
}

/** Admin: set Instagram post status (draft/published/archived). */
export async function setAdminInstagramPostStatus(
  request: Request,
  env: any,
  id: string,
  authorize: AdminAuthorize = adminAuthorize,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let body: { status: string } | null = null;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  if (!body?.status || !INSTAGRAM_POST_STATUSES.includes(body.status as any)) {
    return json({ error: "invalid_status", message: `status must be one of: ${INSTAGRAM_POST_STATUSES.join(",")}` }, 400);
  }

  const newStatus = body.status as "draft" | "published" | "archived";

  // Fetch existing post
  const existing = await db.prepare(
    "SELECT * FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, id).first() as any | null;

  if (!existing) {
    return json({ error: "post_not_found" }, 404);
  }

  // Property authorization with tenant-scoped location verification
  const locationAuthDenial = await verifyLocationAuthorized(principal, existing.location_id, db);
  if (locationAuthDenial) return locationAuthDenial;

  // Publishing sets a valid timestamp; unpublishing/archive clears it.
  // `publishedAtExpr` is a fixed SQL expression (never caller input).
  const publishedAtExpr = newStatus === "published" ? "datetime('now')" : "NULL";

  const updateRes = await db.prepare(
    `UPDATE instagram_posts SET
       status = ?3,
       published_at = ${publishedAtExpr},
       updated_at = datetime('now')
     WHERE tenant_id = ?1 AND id = ?2 AND location_id IS ?4`,
  ).bind(
    principal.tenantId,
    id,
    newStatus,
    existing.location_id ?? null,
  ).run();

  if ((updateRes.meta?.changes ?? 0) === 0) {
    const current = await db.prepare(
      "SELECT location_id FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, id).first() as { location_id: string | null } | null;
    if (!current) {
      return json({ error: "post_not_found" }, 404);
    }
    // Check if location_id actually changed (concurrent scope change)
    if (current.location_id !== existing.location_id) {
      if (current.location_id) {
        if (!isPropertyAuthorized(principal, current.location_id)) {
          return json({ error: "forbidden" }, 403);
        }
      } else if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "Instagram post location_id changed concurrently" }, 409);
    }
    // Row exists, location_id unchanged -> concurrent modification
    if (current.location_id) {
      if (!isPropertyAuthorized(principal, current.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Instagram post modified concurrently, please reload" }, 409);
  }

  const saved = await db.prepare(
    "SELECT id, tenant_id, location_id, name, slug, media_type, caption, caption_rich_text, instagram_url, shortcode, instagram_username, image_asset_id, image_url, sort_order, status, published_at, created_at, updated_at FROM instagram_posts WHERE tenant_id = ?1 AND id = ?2",
  ).bind(principal.tenantId, id).first();

  // Map snake_case to camelCase for response
  return json({
    post: {
      id: saved.id,
      tenantId: saved.tenant_id,
      locationId: saved.location_id,
      name: saved.name,
      slug: saved.slug,
      mediaType: saved.media_type,
      shortcode: saved.shortcode,
      instagramUsername: saved.instagram_username,
      instagramUrl: saved.instagram_url,
      caption: saved.caption,
      captionRichText: saved.caption_rich_text,
      imageAssetId: saved.image_asset_id,
      imageUrl: saved.image_url,
      sortOrder: saved.sort_order,
      status: saved.status,
      publishedAt: saved.published_at,
      createdAt: saved.created_at,
      updatedAt: saved.updated_at,
    }
  });
}
