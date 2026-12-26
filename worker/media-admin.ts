// COW-147 Media Library Admin API endpoints.
//
// Tenant scope comes from the verified Access principal (bound TENANT_ID),
// and property scope is verified against the principal's authorized properties.
// Logical media identity (media_assets.id) is stable for its whole life;
// source URL changes add media_versions rows with a new version_id.
// Placements, aliases, and global metadata remain attached to media_assets.id.

import { json, type Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  requestedProperty,
  verifyLocationAuthorized,
  type Principal,
} from "./auth.ts";
import { getDb } from "./d1.ts";
import {
  createMediaAsset,
  linkExistingMedia,
  replaceMediaVersion,
  retireMediaAsset,
  MediaConflictError,
  setMediaPlacement,
} from "./media-registry.ts";
import {
  mediaAliasTypeSchema,
  mediaPlacementTypeSchema,
  type MediaAction,
  type MediaAliasType,
  type MediaPlacementType,
} from "../src/types/d1-contracts.ts";
import { z } from "zod";

export interface MediaAdminCtx {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

export type MediaAdminAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

function failClosedTenant(authorization: Principal | Response): string | Response {
  if (authorization instanceof Response) return authorization;
  const tenant = authorization.tenantId?.trim();
  if (!tenant) return json({ error: "tenant_scope_not_configured" }, 503, "no-store");
  return tenant;
}

async function resolveMetadataTable(db: D1Database): Promise<string> {
  const row = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = 'media_assets_metadata'",
  ).first();
  return row ? "media_assets_metadata" : "media_asset_metadata";
}

export function resolveDeliveryUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

const TARGET_LOCATION_QUERIES: Record<string, string> = {
  locations: "SELECT id, id AS location_id FROM locations WHERE id = ?1 AND tenant_id = ?2",
  room_types: "SELECT location_id FROM room_types WHERE id = ?1 AND tenant_id = ?2",
  buildings: "SELECT location_id FROM buildings WHERE id = ?1 AND tenant_id = ?2",
  location_content_sections: "SELECT location_id FROM location_content_sections WHERE id = ?1 AND tenant_id = ?2",
  events: "SELECT location_id FROM events WHERE id = ?1 AND tenant_id = ?2",
  add_ons: "SELECT location_id FROM add_ons WHERE id = ?1 AND tenant_id = ?2",
  extras: "SELECT location_id FROM add_ons WHERE id = ?1 AND tenant_id = ?2",
  offers: "SELECT location_id FROM offers WHERE id = ?1 AND tenant_id = ?2",
  upgrades: "SELECT location_id FROM upgrades WHERE id = ?1 AND tenant_id = ?2",
  content_items: "SELECT location_id FROM content_items WHERE id = ?1 AND tenant_id = ?2",
  rate_merchandising: "SELECT location_id FROM rate_merchandising WHERE id = ?1 AND tenant_id = ?2",
  amenities: "SELECT NULL AS location_id FROM amenities WHERE id = ?1 AND tenant_id = ?2",
};

async function resolveTargetLocation(
  db: D1Database,
  tenantId: string,
  targetTable: string,
  targetId: string,
): Promise<{ exists: boolean; locationId: string | null }> {
  const query = TARGET_LOCATION_QUERIES[targetTable];
  if (!query) return { exists: false, locationId: null };
  try {
    const row = await db.prepare(query).bind(targetId, tenantId).first() as
      | { location_id?: string | null }
      | null;
    return { exists: !!row, locationId: row?.location_id ?? null };
  } catch {
    return { exists: false, locationId: null };
  }
}

async function verifyAssetAccess(
  authorization: Principal,
  locationId: string | null,
  db: D1Database,
  allowSharedAsset: boolean,
): Promise<Response | null> {
  if (!locationId) {
    if (allowSharedAsset || authorization.authorizedProperties === "all") return null;
    return json(
      { error: "global_asset_forbidden", message: "Only portfolio administrators may mutate tenant-wide assets" },
      403,
      "no-store",
    );
  }
  return verifyLocationAuthorized(authorization, locationId, db);
}

export async function stableAliasId(
  tenantId: string,
  mediaId: string,
  aliasType: string,
  aliasValue: string,
): Promise<string> {
  const source = new TextEncoder().encode(`${tenantId}\0${mediaId}\0${aliasType}\0${aliasValue}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", source));
  const suffix = Array.from(digest.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${mediaId}:${aliasType}:${suffix}`;
}

async function stablePlacementId(
  tenantId: string,
  mediaId: string,
  targetTable: string,
  targetId: string,
  placementType: string,
): Promise<string> {
  const source = new TextEncoder().encode(
    `${tenantId}\0${mediaId}\0${targetTable}\0${targetId}\0${placementType}`,
  );
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", source));
  const suffix = Array.from(digest.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `placement-${suffix}`;
}

function mutationFailure(operation: string, error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  const status = error instanceof MediaConflictError || /unique constraint|constraint failed/i.test(message)
    ? 409
    : /required|must be|invalid|not found|versionId/i.test(message)
      ? 400
      : 500;
  return json({ error: `${operation}_failed`, message }, status, "no-store");
}

export async function findDuplicateMedia(
  db: D1Database,
  tenantId: string,
  metadataTable: string,
  sha256: string | null,
  sourceUrl: string | null,
  filename: string | null,
  locationId: string | null,
): Promise<any | null> {
  return db.prepare(`
    SELECT a.id, a.original_filename, a.location_id, a.kind, a.alt_text,
           COALESCE(v.squarespace_url, a.squarespace_url) AS source_url,
           COALESCE(v.width, a.width) AS width,
           COALESCE(v.height, a.height) AS height,
           md.caption, md.description, md.tags, md.current_version_id,
           COALESCE(md.status, 'active') AS status,
           COALESCE(v.version, 1) AS version,
           COALESCE(vf.sha256, (
             SELECT old_file.sha256
               FROM media_versions old_version
               JOIN media_version_files old_file ON old_file.version_id = old_version.id
              WHERE old_version.media_asset_id = a.id AND old_file.tenant_id = a.tenant_id
              ORDER BY old_version.version DESC LIMIT 1
           )) AS sha256,
           vf.byte_size, vf.mime_type
      FROM media_assets a
      LEFT JOIN ${metadataTable} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
      LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
      LEFT JOIN media_version_files vf ON vf.version_id = v.id AND vf.tenant_id = a.tenant_id
     WHERE a.tenant_id = ?1
       AND (
         (?2 IS NOT NULL AND EXISTS (
           SELECT 1
             FROM media_versions duplicate_version
             JOIN media_version_files duplicate_file ON duplicate_file.version_id = duplicate_version.id
            WHERE duplicate_version.media_asset_id = a.id
              AND duplicate_file.tenant_id = a.tenant_id
              AND duplicate_file.sha256 = ?2
         ))
         OR (?3 IS NOT NULL AND (
           a.squarespace_url = ?3
           OR EXISTS (
             SELECT 1 FROM media_versions duplicate_version
              WHERE duplicate_version.media_asset_id = a.id
                AND duplicate_version.squarespace_url = ?3
           )
         ))
         OR (?4 IS NOT NULL AND a.original_filename = ?4
             AND (?5 IS NULL OR a.location_id = ?5))
       )
     ORDER BY a.id
     LIMIT 1
  `).bind(tenantId, sha256, sourceUrl, filename, locationId).first();
}

export function duplicateAssetPayload(row: any) {
  return {
    id: row.id,
    mediaId: row.id,
    filename: row.original_filename ?? null,
    originalFilename: row.original_filename ?? null,
    sourceUrl: resolveDeliveryUrl(row.source_url ?? null),
    width: row.width ?? null,
    height: row.height ?? null,
    altText: row.alt_text ?? null,
    description: row.description ?? null,
    caption: row.caption ?? null,
    tags: (() => {
      try {
        const parsed = JSON.parse(row.tags ?? "[]");
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })(),
    status: row.status ?? "active",
    currentVersionId: row.current_version_id ?? null,
    version: Number(row.version ?? 1),
    locationId: row.location_id ?? null,
    kind: row.kind,
    sha256: row.sha256 ?? null,
    byteSize: row.byte_size != null ? Number(row.byte_size) : null,
    mimeType: row.mime_type ?? null,
  };
}

async function duplicateResponse(
  db: D1Database,
  authorization: Principal,
  duplicate: any,
): Promise<Response> {
  if (duplicate?.location_id) {
    const denial = await verifyLocationAuthorized(authorization, duplicate.location_id, db);
    if (denial) {
      return json({
        error: "duplicate_detected",
        message: "A matching media asset already exists in this tenant.",
      }, 409, "no-store");
    }
  }
  if (duplicate?.status === "retired") {
    return json({
      error: "duplicate_detected",
      message: "A matching source URL belongs to a retired asset; register a deliberate duplicate only if a separate logical asset is required.",
    }, 409, "no-store");
  }
  return json({
    error: "duplicate_detected",
    message: "A matching media asset already exists in this tenant.",
    existingAsset: duplicateAssetPayload(duplicate),
  }, 409, "no-store");
}

const fileInputSchema = z.object({
  sourceUrl: z.string().url().refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "https:" || protocol === "http:";
    } catch {
      return false;
    }
  }, "sourceUrl must be a valid HTTP(S) URL"),
  sourceAssetId: z.string().nullable().optional(),
  sha256: z.string().nullable().optional(),
  byteSize: z.number().int().nonnegative().nullable().optional(),
  mimeType: z.string().nullable().optional(),
}).strict();

const metadataInputSchema = z.object({
  description: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  attribution: z.string().nullable().optional(),
}).strict().optional();

const createMediaSchema = z.object({
  mediaId: z.string().min(1).optional(),
  locationId: z.string().nullable().optional(),
  kind: z.enum(["image", "video", "document"]).default("image"),
  originalFilename: z.string().nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  altText: z.string().nullable().optional(),
  file: fileInputSchema,
  metadata: metadataInputSchema,
  checkDuplicate: z.boolean().default(true),
  allowDuplicate: z.boolean().default(false),
  revisionId: z.string().optional(),
  actor: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();

const replaceVersionSchema = z.object({
  version: z.number().int().positive().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  file: fileInputSchema,
  revisionId: z.string().optional(),
  actor: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();

const placementSchema = z.object({
  id: z.string().optional(),
  targetTable: z.string().min(1).refine((value) => Object.hasOwn(TARGET_LOCATION_QUERIES, value), "Unsupported placement target"),
  targetId: z.string().min(1),
  placementType: mediaPlacementTypeSchema,
  displayOrder: z.number().int().optional(),
  altTextOverride: z.string().nullable().optional(),
  captionOverride: z.string().nullable().optional(),
  descriptionOverride: z.string().nullable().optional(),
  revisionId: z.string().optional(),
  actor: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();

const aliasSchema = z.object({
  id: z.string().optional(),
  aliasType: mediaAliasTypeSchema,
  aliasValue: z.string().min(1),
  revisionId: z.string().optional(),
  actor: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
}).strict();

const retireMediaSchema = z.object({
  note: z.string().nullable().optional(),
  revisionId: z.string().optional(),
}).strict();

/** List a bounded media catalog page with stable cursor pagination. */
export async function listAdminMedia(
  ctx: MediaAdminCtx,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const url = new URL(ctx.request.url);
  const propParam = url.searchParams.get("property")?.trim() || null;
  const reqProp = requestedProperty(ctx.request);
  if (reqProp instanceof Response) return reqProp;
  const locationId = reqProp ?? (propParam === "all" ? null : propParam);
  const propertyDenial = await verifyLocationAuthorized(authorization, locationId, db);
  if (propertyDenial) return propertyDenial;

  const rawKind = url.searchParams.get("kind")?.trim() || null;
  const kind = rawKind && rawKind !== "all" ? rawKind : null;
  if (kind && !["image", "video", "document"].includes(kind)) {
    return json({ error: "invalid_kind" }, 400, "no-store");
  }
  const rawStatus = url.searchParams.get("status")?.trim() || "active";
  if (!["active", "retired", "all"].includes(rawStatus)) {
    return json({ error: "invalid_status" }, 400, "no-store");
  }
  const sha256 = url.searchParams.get("sha256")?.trim() || null;
  const q = url.searchParams.get("q")?.trim() || url.searchParams.get("search")?.trim() || null;
  const cursor = url.searchParams.get("cursor")?.trim() || null;
  const requestedLimit = url.searchParams.get("limit");
  const limit = requestedLimit == null ? 50 : Number(requestedLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return json({ error: "invalid_limit", message: "limit must be an integer between 1 and 100" }, 400, "no-store");
  }

  const mdTable = await resolveMetadataTable(db);
  let sql = `
    SELECT a.id, a.tenant_id, a.location_id, a.kind, a.original_filename,
           COALESCE(v.squarespace_url, a.squarespace_url) AS squarespace_url,
           COALESCE(v.squarespace_asset_id, a.squarespace_asset_id) AS squarespace_asset_id,
           COALESCE(v.width, a.width) AS width,
           COALESCE(v.height, a.height) AS height,
           a.alt_text,
           md.description, md.caption, md.tags, md.attribution,
           COALESCE(md.status, 'active') AS status,
           md.current_version_id,
           COALESCE(v.version, 1) AS version,
           vf.cloudinary_public_id, vf.cloudinary_version, vf.sha256, vf.byte_size, vf.mime_type,
           a.created_at, a.updated_at,
           (SELECT COUNT(*) FROM media_placements p WHERE p.media_asset_id = a.id AND p.tenant_id = a.tenant_id) AS placements_count
      FROM media_assets a
      LEFT JOIN ${mdTable} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
      LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
      LEFT JOIN media_version_files vf ON vf.version_id = v.id AND vf.tenant_id = a.tenant_id
     WHERE a.tenant_id = ?1
       AND (a.location_id IS NULL OR EXISTS (
         SELECT 1 FROM locations l WHERE l.id = a.location_id AND l.tenant_id = a.tenant_id
       ))
       AND (?2 IS NULL OR a.location_id IS NULL OR a.location_id = ?2)
  `;
  const binds: (string | number | null)[] = [scope, locationId];
  if (kind) {
    binds.push(kind);
    sql += ` AND a.kind = ?${binds.length}`;
  }
  if (rawStatus !== "all") {
    binds.push(rawStatus);
    sql += ` AND COALESCE(md.status, 'active') = ?${binds.length}`;
  }
  if (sha256) {
    binds.push(sha256);
    sql += ` AND EXISTS (
      SELECT 1 FROM media_versions sv
      JOIN media_version_files sf ON sf.version_id = sv.id
      WHERE sv.media_asset_id = a.id AND sf.tenant_id = a.tenant_id AND sf.sha256 = ?${binds.length}
    )`;
  }
  if (q) {
    binds.push(`%${q}%`);
    const pIndex = binds.length;
    sql += ` AND (
      a.original_filename LIKE ?${pIndex}
      OR a.alt_text LIKE ?${pIndex}
      OR md.caption LIKE ?${pIndex}
      OR md.description LIKE ?${pIndex}
      OR COALESCE(v.squarespace_url, a.squarespace_url) LIKE ?${pIndex}
    )`;
  }
  if (cursor) {
    binds.push(cursor);
    sql += ` AND a.id > ?${binds.length}`;
  }
  sql += ` ORDER BY a.id LIMIT ?${binds.length + 1}`;
  binds.push(limit + 1);

  const result = await db.prepare(sql).bind(...binds).all();
  const rows = result.results ?? [];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const items = pageRows.map((row: any) => {
    let parsedTags: string[] = [];
    if (row.tags) {
      try {
        const parsed = JSON.parse(row.tags);
        if (Array.isArray(parsed)) parsedTags = parsed;
      } catch {}
    }
    return {
      id: row.id as string,
      mediaId: row.id as string,
      filename: row.original_filename ?? null,
      originalFilename: row.original_filename ?? null,
      sourceAssetId: row.squarespace_asset_id ?? null,
      sourceUrl: resolveDeliveryUrl(row.squarespace_url ?? null),
      width: row.width ?? null,
      height: row.height ?? null,
      altText: row.alt_text ?? null,
      description: row.description ?? null,
      caption: row.caption ?? null,
      tags: parsedTags,
      attribution: row.attribution ?? null,
      status: (row.status ?? "active") as "active" | "retired",
      currentVersionId: row.current_version_id ?? null,
      version: Number(row.version ?? 1),
      locationId: row.location_id ?? null,
      kind: row.kind as "image" | "video" | "document",
      cloudinaryPublicId: row.cloudinary_public_id ?? null,
      cloudinaryVersion: row.cloudinary_version ?? null,
      sha256: row.sha256 ?? null,
      byteSize: row.byte_size != null ? Number(row.byte_size) : null,
      mimeType: row.mime_type ?? null,
      createdAt: row.created_at ?? null,
      updatedAt: row.updated_at ?? null,
      placementsCount: Number(row.placements_count ?? 0),
    };
  });

  return json({
    items,
    nextCursor: hasMore ? String(pageRows[pageRows.length - 1]?.id ?? "") : null,
    hasMore,
  }, 200, "no-store");
}

/** Get a single media asset with complete version history, aliases, placements and revision audit. */
export async function getAdminMediaItem(
  ctx: MediaAdminCtx,
  mediaId: string,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const mdTable = await resolveMetadataTable(db);

  const assetRow = await db.prepare(`
    SELECT a.id, a.tenant_id, a.location_id, a.kind, a.original_filename,
           COALESCE(v.squarespace_url, a.squarespace_url) AS squarespace_url,
           COALESCE(v.squarespace_asset_id, a.squarespace_asset_id) AS squarespace_asset_id,
           COALESCE(v.width, a.width) AS width,
           COALESCE(v.height, a.height) AS height,
           a.alt_text,
           md.description, md.caption, md.tags, md.attribution,
           COALESCE(md.status, 'active') AS status,
           md.current_version_id,
           COALESCE(v.version, 1) AS version,
           vf.cloudinary_public_id, vf.cloudinary_version, vf.sha256, vf.byte_size, vf.mime_type,
           a.created_at, a.updated_at
      FROM media_assets a
      LEFT JOIN ${mdTable} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
      LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
      LEFT JOIN media_version_files vf ON vf.version_id = v.id AND vf.tenant_id = a.tenant_id
     WHERE a.id = ?1 AND a.tenant_id = ?2
  `).bind(mediaId, scope).first();

  if (!assetRow) return json({ error: "media_asset_not_found" }, 404, "no-store");

  if (assetRow.location_id && !(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(
      authorization,
      assetRow.location_id as string,
      db,
    );
    if (propertyDenial) return propertyDenial;
  }

  // Versions history
  const versionsResult = await db.prepare(`
    SELECT v.id, v.version, v.squarespace_asset_id, v.squarespace_url, v.width, v.height, v.created_at,
           vf.cloudinary_public_id, vf.cloudinary_version, vf.sha256, vf.byte_size, vf.mime_type
      FROM media_versions v
      LEFT JOIN media_version_files vf ON vf.version_id = v.id AND vf.tenant_id = ?1
     WHERE v.media_asset_id = ?2
     ORDER BY v.version DESC
  `).bind(scope, mediaId).all();

  // Aliases
  const aliasesResult = await db.prepare(`
    SELECT id, alias_type, alias_value, created_at
      FROM media_aliases
     WHERE media_asset_id = ?1 AND tenant_id = ?2
     ORDER BY created_at ASC
  `).bind(mediaId, scope).all();

  // Placements with flags
  const placementsResult = await db.prepare(`
    SELECT p.id, p.target_table, p.target_id, p.placement_type,
           p.alt_text_override, p.caption_override, p.description_override, p.display_order,
           COALESCE(pf.excluded, 0) AS excluded,
           p.created_at, p.updated_at
      FROM media_placements p
      LEFT JOIN media_placement_flags pf ON pf.placement_id = p.id AND pf.tenant_id = p.tenant_id
     WHERE p.media_asset_id = ?1 AND p.tenant_id = ?2
     ORDER BY p.display_order ASC
  `).bind(mediaId, scope).all();

  // Revisions history
  const revisionsResult = await db.prepare(`
    SELECT id, action, from_version_id, to_version_id, target_table, target_id,
           actor, note, metadata_json, created_at
      FROM media_revisions
     WHERE media_asset_id = ?1 AND tenant_id = ?2
     ORDER BY created_at DESC
  `).bind(mediaId, scope).all();

  let parsedTags: string[] = [];
  if (assetRow.tags) {
    try {
      const parsed = JSON.parse(assetRow.tags as string);
      if (Array.isArray(parsed)) parsedTags = parsed;
    } catch {}
  }

  const item = {
    id: assetRow.id as string,
    mediaId: assetRow.id as string,
    filename: assetRow.original_filename ?? null,
    originalFilename: assetRow.original_filename ?? null,
    sourceAssetId: assetRow.squarespace_asset_id ?? null,
    sourceUrl: resolveDeliveryUrl((assetRow.squarespace_url as string | null) ?? null),
    width: assetRow.width ?? null,
    height: assetRow.height ?? null,
    altText: assetRow.alt_text ?? null,
    description: assetRow.description ?? null,
    caption: assetRow.caption ?? null,
    tags: parsedTags,
    attribution: assetRow.attribution ?? null,
    status: (assetRow.status ?? "active") as "active" | "retired",
    currentVersionId: assetRow.current_version_id ?? null,
    version: Number(assetRow.version ?? 1),
    locationId: assetRow.location_id ?? null,
    kind: assetRow.kind as "image" | "video" | "document",
    cloudinaryPublicId: assetRow.cloudinary_public_id ?? null,
    cloudinaryVersion: assetRow.cloudinary_version ?? null,
    sha256: assetRow.sha256 ?? null,
    byteSize: assetRow.byte_size != null ? Number(assetRow.byte_size) : null,
    mimeType: assetRow.mime_type ?? null,
    createdAt: assetRow.created_at ?? null,
    updatedAt: assetRow.updated_at ?? null,
  };

  const versions = (versionsResult.results ?? []).map((row: any) => ({
    id: row.id as string,
    version: Number(row.version),
    sourceAssetId: row.squarespace_asset_id ?? null,
    sourceUrl: resolveDeliveryUrl(row.squarespace_url ?? null),
    width: row.width ?? null,
    height: row.height ?? null,
    cloudinaryPublicId: row.cloudinary_public_id ?? null,
    cloudinaryVersion: row.cloudinary_version ?? null,
    sha256: row.sha256 ?? null,
    byteSize: row.byte_size != null ? Number(row.byte_size) : null,
    mimeType: row.mime_type ?? null,
    createdAt: row.created_at as string,
  }));

  const aliases = (aliasesResult.results ?? []).map((row: any) => ({
    id: row.id as string,
    aliasType: row.alias_type as MediaAliasType,
    aliasValue: row.alias_value as string,
    createdAt: row.created_at as string,
  }));

  const placements = (placementsResult.results ?? []).map((row: any) => ({
    id: row.id as string,
    targetTable: row.target_table as string,
    targetId: row.target_id as string,
    placementType: row.placement_type as MediaPlacementType,
    altTextOverride: row.alt_text_override ?? null,
    captionOverride: row.caption_override ?? null,
    descriptionOverride: row.description_override ?? null,
    displayOrder: Number(row.display_order),
    excluded: Boolean(row.excluded),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }));

  const revisions = (revisionsResult.results ?? []).map((row: any) => ({
    id: row.id as string,
    action: row.action as MediaAction,
    fromVersionId: row.from_version_id ?? null,
    toVersionId: row.to_version_id ?? null,
    targetTable: row.target_table ?? null,
    targetId: row.target_id ?? null,
    actor: row.actor ?? null,
    note: row.note ?? null,
    metadataJson: row.metadata_json ?? null,
    createdAt: row.created_at as string,
  }));

  return json({ item, versions, aliases, placements, revisions }, 200, "no-store");
}

/** Register a new logical media asset against its existing source URL. */
export async function createAdminMedia(
  ctx: MediaAdminCtx,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }
  const parsed = createMediaSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400, "no-store");
  }
  const input = parsed.data;

  let effectiveLocationId = input.locationId !== undefined
    ? input.locationId?.trim() || null
    : undefined;
  if (authorization.authorizedProperties !== "all") {
    if (input.locationId === null) {
      return json({
        error: "property_scope_required",
        message: "Restricted administrators cannot create tenant-wide assets",
      }, 403, "no-store");
    }
    if (!effectiveLocationId) {
      if (Array.isArray(authorization.authorizedProperties) && authorization.authorizedProperties.length === 1) {
        effectiveLocationId = authorization.authorizedProperties[0];
      } else {
        return json({
          error: "property_scope_required",
          message: "Restricted administrators must specify property locationId",
        }, 400, "no-store");
      }
    }
  }
  const finalLocationId = effectiveLocationId ?? null;
  if (finalLocationId) {
    const propertyDenial = await verifyLocationAuthorized(authorization, finalLocationId, db);
    if (propertyDenial) return propertyDenial;
  }

  const mdTable = await resolveMetadataTable(db);
  const checkDuplicate = input.checkDuplicate && !input.allowDuplicate;
  if (checkDuplicate) {
    const duplicate = await findDuplicateMedia(
      db, scope, mdTable,
      input.file.sha256?.trim() || null,
      input.file.sourceUrl.trim(),
      input.originalFilename?.trim() || null,
      finalLocationId,
    );
    if (duplicate) return duplicateResponse(db, authorization, duplicate);
  }

  const mediaId = input.mediaId?.trim() || `media-${crypto.randomUUID()}`;
  const versionId = `${mediaId}:v1`;
  try {
    const result = await createMediaAsset(db, {
      tenantId: scope,
      locationId: finalLocationId,
      kind: input.kind,
      mediaId,
      versionId,
      version: 1,
      originalFilename: input.originalFilename,
      width: input.width,
      height: input.height,
      altText: input.altText,
      file: input.file,
      checkDuplicate,
      metadata: input.metadata,
      revisionId: input.revisionId,
      actor: authorization.email,
      note: input.note || "Registered initial Webflow source URL",
    });
    return json({
      success: true,
      mediaAssetId: result.mediaAssetId,
      versionId: result.versionId,
      version: 1,
    }, 201, "no-store");
  } catch (error) {
    if (error instanceof MediaConflictError && checkDuplicate) {
      const duplicate = await findDuplicateMedia(
        db, scope, mdTable,
        input.file.sha256?.trim() || null,
        input.file.sourceUrl.trim(),
        input.originalFilename?.trim() || null,
        finalLocationId,
      );
      if (duplicate) return duplicateResponse(db, authorization, duplicate);
    }
    return mutationFailure("create", error);
  }
}

/** Register a replacement source URL while preserving mediaId and placements. */
export async function replaceAdminMediaVersion(
  ctx: MediaAdminCtx,
  mediaId: string,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }
  const parsed = replaceVersionSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400, "no-store");
  }
  const input = parsed.data;

  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first() as { id: string; location_id: string | null } | null;
  if (!asset) return json({ error: "media_asset_not_found" }, 404, "no-store");
  const assetDenial = await verifyAssetAccess(authorization, asset.location_id, db, false);
  if (assetDenial) return assetDenial;

  const latestRow = await db.prepare(
    "SELECT MAX(version) AS latest FROM media_versions WHERE media_asset_id = ?1",
  ).bind(mediaId).first() as { latest: number | null } | null;
  const currentLatest = latestRow?.latest ?? 0;
  const nextVersion = input.version != null ? input.version : currentLatest + 1;
  if (nextVersion <= currentLatest) {
    return json({
      error: "version_conflict",
      message: `replacement version (${nextVersion}) must be greater than latest version (${currentLatest})`,
    }, 409, "no-store");
  }

  const versionId = `${mediaId}:v${nextVersion}`;
  try {
    const result = await replaceMediaVersion(db, {
      tenantId: scope,
      mediaId,
      versionId,
      version: nextVersion,
      width: input.width,
      height: input.height,
      file: input.file,
      revisionId: input.revisionId,
      actor: authorization.email,
      note: input.note || `Registered source URL version ${nextVersion}`,
    });
    return json({
      success: true,
      mediaAssetId: result.mediaAssetId,
      versionId: result.versionId,
      version: nextVersion,
    }, 200, "no-store");
  } catch (error) {
    return mutationFailure("replace", error);
  }
}

/** Set or update a media placement with overrides and display order. */
export async function setAdminMediaPlacement(
  ctx: MediaAdminCtx,
  mediaId: string,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }
  const parsed = placementSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400, "no-store");
  }
  const input = parsed.data;
  const mdTable = await resolveMetadataTable(db);
  const asset = await db.prepare(`
    SELECT a.id, a.location_id, COALESCE(md.status, 'active') AS status
      FROM media_assets a
      LEFT JOIN ${mdTable} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
     WHERE a.id = ?1 AND a.tenant_id = ?2
  `).bind(mediaId, scope).first() as
    | { id: string; location_id: string | null; status: string }
    | null;
  if (!asset) return json({ error: "media_asset_not_found" }, 404, "no-store");
  if (asset.status === "retired") {
    return json({ error: "media_asset_retired", message: "Retired assets cannot be placed on new or updated targets" }, 409, "no-store");
  }

  const assetDenial = await verifyAssetAccess(authorization, asset.location_id, db, true);
  if (assetDenial) return assetDenial;

  const target = await resolveTargetLocation(db, scope, input.targetTable, input.targetId);
  if (!target.exists) {
    return json({ error: "target_not_found", message: "Target entity does not exist in this tenant" }, 404, "no-store");
  }
  if (target.locationId) {
    const targetDenial = await verifyLocationAuthorized(authorization, target.locationId, db);
    if (targetDenial) return targetDenial;
  } else if (authorization.authorizedProperties !== "all") {
    return json({ error: "target_forbidden", message: "Restricted administrators cannot modify tenant-wide targets" }, 403, "no-store");
  }

  if (asset.location_id && target.locationId && asset.location_id !== target.locationId) {
    return json({
      error: "property_mismatch",
      message: `Cannot place asset scoped to '${asset.location_id}' onto target belonging to '${target.locationId}'`,
    }, 400, "no-store");
  }
  if (asset.location_id && !target.locationId) {
    return json({
      error: "property_mismatch",
      message: `Cannot place property-scoped asset '${asset.location_id}' onto tenant-wide target`,
    }, 400, "no-store");
  }

  let placementId = input.id?.trim();
  if (!placementId) {
    const existing = await db.prepare(`
      SELECT id FROM media_placements
       WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3
         AND placement_type = ?4 AND media_asset_id = ?5
    `).bind(scope, input.targetTable, input.targetId, input.placementType, mediaId).first() as
      | { id: string }
      | null;
    placementId = existing?.id || await stablePlacementId(
      scope, mediaId, input.targetTable, input.targetId, input.placementType,
    );
  }

  try {
    await setMediaPlacement(db, {
      id: placementId,
      tenantId: scope,
      mediaId,
      targetTable: input.targetTable,
      targetId: input.targetId,
      placementType: input.placementType,
      displayOrder: input.displayOrder,
      altTextOverride: input.altTextOverride,
      captionOverride: input.captionOverride,
      descriptionOverride: input.descriptionOverride,
      revisionId: input.revisionId,
      actor: authorization.email,
      note: input.note,
    });
    const saved = await db.prepare(
      `SELECT id, display_order FROM media_placements
        WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3
          AND placement_type = ?4 AND media_asset_id = ?5`,
    ).bind(scope, input.targetTable, input.targetId, input.placementType, mediaId).first() as
      | { id: string; display_order: number }
      | null;
    return json({
      success: true,
      placementId: saved?.id ?? placementId,
      displayOrder: Number(saved?.display_order ?? 0),
    }, 200, "no-store");
  } catch (error) {
    return mutationFailure("placement", error);
  }
}

/** Retire a media asset without deleting it. */
export async function retireAdminMedia(
  ctx: MediaAdminCtx,
  mediaId: string,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  // Verify asset ownership and property authorization
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first();
  if (!asset) return json({ error: "media_asset_not_found" }, 404);

  const assetDenial = await verifyAssetAccess(authorization, asset.location_id as string | null, db, false);
  if (assetDenial) return assetDenial;

  const actor = authorization.email;
  let body: z.infer<typeof retireMediaSchema> = {};
  try {
    const rawBody = await ctx.request.text();
    if (rawBody.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        return json({ error: "invalid_json_body" }, 400, "no-store");
      }
      const validated = retireMediaSchema.safeParse(parsed);
      if (!validated.success) {
        return json({ error: "invalid_input", details: validated.error.issues }, 400, "no-store");
      }
      body = validated.data;
    }
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }

  try {
    await retireMediaAsset(db, {
      tenantId: scope,
      mediaId,
      actor,
      note: body.note || "Retired media asset",
      revisionId: body.revisionId,
    });
    return json({ success: true, mediaAssetId: mediaId, status: "retired" }, 200);
  } catch (error) {
    return mutationFailure("retire", error);
  }
}

/** Link an alias to an existing media asset. */
export async function linkAdminMediaAlias(
  ctx: MediaAdminCtx,
  mediaId: string,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  // Verify asset ownership and property authorization
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first();
  if (!asset) return json({ error: "media_asset_not_found" }, 404);

  const assetDenial = await verifyAssetAccess(authorization, asset.location_id as string | null, db, false);
  if (assetDenial) return assetDenial;

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const parsed = aliasSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;
  const aliasId = input.id?.trim() || await stableAliasId(scope, mediaId, input.aliasType, input.aliasValue);
  const actor = authorization.email;

  try {
    await linkExistingMedia(db, {
      tenantId: scope,
      mediaId,
      aliasType: input.aliasType,
      aliasValue: input.aliasValue,
      aliasId,
      revisionId: input.revisionId,
      actor,
      note: input.note || `Linked alias ${input.aliasType}:${input.aliasValue}`,
    });

    return json({ success: true, mediaAssetId: mediaId, aliasId }, 200);
  } catch (error) {
    return mutationFailure("alias", error);
  }
}
