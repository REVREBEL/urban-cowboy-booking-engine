// COW-147 Media Library Admin API endpoints.
//
// Tenant scope comes from the verified Access principal (bound TENANT_ID),
// and property scope is verified against the principal's authorized properties.
// Logical media identity (media_assets.id) is stable for its whole life;
// reuploads/replacements add media_versions rows with a new version_id.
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
  getMediaAsset,
  linkExistingMedia,
  replaceMediaVersion,
  retireMediaAsset,
  setMediaPlacement,
  type CreateMediaInput,
  type MediaFileInput,
  type MediaMetadataInput,
  type PlacementInput,
  type ReplaceVersionInput,
} from "./media-registry.ts";
import {
  mediaActionSchema,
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

export function resolveDeliveryUrl(url: string | null, publicId: string | null): string | null {
  if (url) {
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    if (url.startsWith("cloudinary:")) {
      const clean = url.slice("cloudinary:".length).replace(/^\/+/, "");
      return `https://res.cloudinary.com/urban-cowboy/image/upload/${clean}`;
    }
    if (url.startsWith("urn:media:")) {
      const clean = url.slice("urn:media:".length).replace(/^\/+/, "");
      return `https://res.cloudinary.com/urban-cowboy/image/upload/${clean}`;
    }
  }
  if (publicId) {
    if (publicId.startsWith("http://") || publicId.startsWith("https://")) return publicId;
    const clean = publicId.replace(/^cloudinary:/, "").replace(/^\/+/, "");
    return `https://res.cloudinary.com/urban-cowboy/image/upload/${clean}`;
  }
  return url;
}

async function resolveTargetLocation(
  db: D1Database,
  tenantId: string,
  targetTable: string,
  targetId: string,
): Promise<{ exists: boolean; locationId: string | null }> {
  if (targetTable === "locations") {
    const row = await db.prepare(
      "SELECT id FROM locations WHERE id = ?1 AND tenant_id = ?2",
    ).bind(targetId, tenantId).first();
    return { exists: !!row, locationId: row ? targetId : null };
  }
  if (targetTable === "room_types") {
    const row = await db.prepare(
      "SELECT location_id FROM room_types WHERE id = ?1 AND tenant_id = ?2",
    ).bind(targetId, tenantId).first() as { location_id: string | null } | null;
    return { exists: !!row, locationId: row ? row.location_id : null };
  }
  if (targetTable === "buildings") {
    const row = await db.prepare(
      "SELECT location_id FROM buildings WHERE id = ?1 AND tenant_id = ?2",
    ).bind(targetId, tenantId).first() as { location_id: string | null } | null;
    return { exists: !!row, locationId: row ? row.location_id : null };
  }
  if (targetTable === "location_content_sections") {
    const row = await db.prepare(
      "SELECT location_id FROM location_content_sections WHERE id = ?1 AND tenant_id = ?2",
    ).bind(targetId, tenantId).first() as { location_id: string | null } | null;
    return { exists: !!row, locationId: row ? row.location_id : null };
  }
  try {
    const row = await db.prepare(
      `SELECT * FROM ${targetTable} WHERE id = ?1 AND tenant_id = ?2`,
    ).bind(targetId, tenantId).first() as Record<string, any> | null;
    if (!row) return { exists: false, locationId: null };
    return { exists: true, locationId: row.location_id ?? null };
  } catch {
    return { exists: false, locationId: null };
  }
}

const fileInputSchema = z.object({
  cloudinaryPublicId: z.string().nullable().optional(),
  cloudinaryVersion: z.string().nullable().optional(),
  sha256: z.string().nullable().optional(),
  byteSize: z.number().int().nonnegative().nullable().optional(),
  mimeType: z.string().nullable().optional(),
}).strict().optional();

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
  targetTable: z.string().min(1),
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

/** List media catalog with version details and property scope. */
export async function listAdminMedia(
  ctx: MediaAdminCtx,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const url = new URL(ctx.request.url);
  const propParam = url.searchParams.get("property")?.trim() || null;
  const reqProp = requestedProperty(ctx.request);
  if (reqProp instanceof Response) return reqProp;
  const locationId = reqProp ?? (propParam === "all" ? null : propParam);
  if (!(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(authorization, locationId, db);
    if (propertyDenial) return propertyDenial;
  }

  const kind = url.searchParams.get("kind")?.trim() || null;
  const status = url.searchParams.get("status")?.trim() || null;
  const sha256 = url.searchParams.get("sha256")?.trim() || null;
  const q = url.searchParams.get("q")?.trim() || url.searchParams.get("search")?.trim() || null;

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
       AND (a.location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id = a.location_id AND l.tenant_id = a.tenant_id))
       AND (?2 IS NULL OR a.location_id = ?2)
  `;
  const binds: (string | number | null)[] = [scope, locationId];

  if (kind && kind !== "all") {
    binds.push(kind);
    sql += ` AND a.kind = ?${binds.length}`;
  }
  if (status && status !== "all") {
    binds.push(status);
    sql += ` AND COALESCE(md.status, 'active') = ?${binds.length}`;
  }
  if (sha256) {
    binds.push(sha256);
    sql += ` AND vf.sha256 = ?${binds.length}`;
  }
  if (q) {
    binds.push(`%${q}%`);
    const pIndex = binds.length;
    sql += ` AND (a.original_filename LIKE ?${pIndex} OR a.alt_text LIKE ?${pIndex} OR md.caption LIKE ?${pIndex} OR md.description LIKE ?${pIndex})`;
  }

  sql += ` ORDER BY a.id`;

  const result = await db.prepare(sql).bind(...binds).all();
  const items = (result.results ?? []).map((row: any) => {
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
      sourceUrl: resolveDeliveryUrl(row.squarespace_url ?? null, row.cloudinary_public_id ?? null),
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

  return json({ items }, 200, "no-store");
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
    sourceUrl: resolveDeliveryUrl(
      (assetRow.squarespace_url as string | null) ?? null,
      (assetRow.cloudinary_public_id as string | null) ?? null,
    ),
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
    sourceUrl: resolveDeliveryUrl(row.squarespace_url ?? null, row.cloudinary_public_id ?? null),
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

/** Create a new media asset and initial version v1. Enforces duplicate check. */
export async function createAdminMedia(
  ctx: MediaAdminCtx,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const parsed = createMediaSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;

  // Determine effective property and verify authorization
  let effectiveLocationId = input.locationId !== undefined ? input.locationId?.trim() || null : undefined;
  if (!(authorization instanceof Response)) {
    if (authorization.authorizedProperties !== "all") {
      // Restricted administrators cannot create global / tenant-wide assets
      if (input.locationId === null) {
        return json(
          { error: "property_scope_required", message: "Restricted administrators cannot create tenant-wide assets" },
          403,
        );
      }
      if (!effectiveLocationId) {
        if (Array.isArray(authorization.authorizedProperties) && authorization.authorizedProperties.length === 1) {
          effectiveLocationId = authorization.authorizedProperties[0];
        } else {
          return json(
            { error: "property_scope_required", message: "Restricted administrators must specify property locationId" },
            400,
          );
        }
      }
      const propertyDenial = await verifyLocationAuthorized(authorization, effectiveLocationId, db);
      if (propertyDenial) return propertyDenial;
    } else if (effectiveLocationId) {
      const propertyDenial = await verifyLocationAuthorized(authorization, effectiveLocationId, db);
      if (propertyDenial) return propertyDenial;
    }
  }

  const finalLocationId = effectiveLocationId ?? null;

  // Duplicate detection by sha256 or exact filename
  if (input.checkDuplicate && !input.allowDuplicate) {
    const fileSha256 = input.file?.sha256?.trim();
    const filename = input.originalFilename?.trim();

    if (fileSha256 || filename) {
      const duplicateRow = await db.prepare(`
        SELECT a.id, a.original_filename, a.location_id, vf.sha256, vf.byte_size, v.version
          FROM media_assets a
          LEFT JOIN ${await resolveMetadataTable(db)} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
          LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
          LEFT JOIN media_version_files vf ON vf.version_id = v.id AND vf.tenant_id = a.tenant_id
         WHERE a.tenant_id = ?1
           AND (
             (?2 IS NOT NULL AND vf.sha256 = ?2)
             OR (?3 IS NOT NULL AND a.original_filename = ?3 AND (?4 IS NULL OR a.location_id = ?4))
           )
         LIMIT 1
      `).bind(scope, fileSha256 || null, filename || null, finalLocationId).first();

      if (duplicateRow) {
        let isAuthorizedForDuplicate = true;
        if (duplicateRow.location_id && !(authorization instanceof Response)) {
          const denial = await verifyLocationAuthorized(
            authorization,
            duplicateRow.location_id as string,
            db,
          );
          if (denial) isAuthorizedForDuplicate = false;
        }

        if (isAuthorizedForDuplicate) {
          return json(
            {
              error: "duplicate_detected",
              message: "A matching media asset already exists in this tenant.",
              existingAsset: {
                id: duplicateRow.id,
                mediaId: duplicateRow.id,
                originalFilename: duplicateRow.original_filename,
                sha256: duplicateRow.sha256,
                byteSize: duplicateRow.byte_size,
                version: duplicateRow.version,
                locationId: duplicateRow.location_id,
              },
            },
            409,
          );
        } else {
          return json(
            {
              error: "duplicate_detected",
              message: "A matching media asset already exists in this tenant.",
            },
            409,
          );
        }
      }
    }
  }

  const mediaId = input.mediaId?.trim() || `media-${crypto.randomUUID()}`;
  const version = 1;
  const versionId = `${mediaId}:v${version}`;
  const actor = !(authorization instanceof Response) ? authorization.email : null;

  try {
    const result = await createMediaAsset(db, {
      tenantId: scope,
      locationId: finalLocationId,
      kind: input.kind,
      mediaId,
      versionId,
      version,
      originalFilename: input.originalFilename,
      width: input.width,
      height: input.height,
      altText: input.altText,
      file: input.file,
      metadata: input.metadata,
      revisionId: input.revisionId,
      actor,
      note: input.note || "Created initial media asset upload",
    });

    return json(
      {
        success: true,
        mediaAssetId: result.mediaAssetId,
        versionId: result.versionId,
        version: 1,
      },
      201,
    );
  } catch (err: any) {
    return json({ error: "create_failed", message: err?.message || String(err) }, 400);
  }
}

/** Replace media version while keeping logical mediaId and placements stable. */
export async function replaceAdminMediaVersion(
  ctx: MediaAdminCtx,
  mediaId: string,
  authorize: MediaAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const parsed = replaceVersionSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;

  // Verify asset ownership and property authorization
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first();
  if (!asset) return json({ error: "media_asset_not_found" }, 404);

  if (asset.location_id && !(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(
      authorization,
      asset.location_id as string,
      db,
    );
    if (propertyDenial) return propertyDenial;
  }

  // Determine latest version
  const latestRow = await db.prepare(
    "SELECT MAX(version) AS latest FROM media_versions WHERE media_asset_id = ?1",
  ).bind(mediaId).first() as { latest: number | null } | null;
  const currentLatest = latestRow?.latest ?? 0;

  const nextVersion = input.version != null ? input.version : currentLatest + 1;
  if (nextVersion <= currentLatest) {
    return json(
      {
        error: "version_conflict",
        message: `replacement version (${nextVersion}) must be greater than latest version (${currentLatest})`,
      },
      400,
    );
  }

  const versionId = `${mediaId}:v${nextVersion}`;
  const actor = !(authorization instanceof Response) ? authorization.email : null;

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
      actor,
      note: input.note || `Replaced with version ${nextVersion}`,
    });

    return json(
      {
        success: true,
        mediaAssetId: result.mediaAssetId,
        versionId: result.versionId,
        version: nextVersion,
      },
      200,
    );
  } catch (err: any) {
    return json({ error: "replace_failed", message: err?.message || String(err) }, 400);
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
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: unknown;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const parsed = placementSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;

  // Verify asset ownership and property authorization
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first();
  if (!asset) return json({ error: "media_asset_not_found" }, 404);

  if (asset.location_id && !(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(
      authorization,
      asset.location_id as string,
      db,
    );
    if (propertyDenial) return propertyDenial;
  }

  // Resolve target entity and verify target location authorization
  const target = await resolveTargetLocation(db, scope, input.targetTable, input.targetId);
  if (!target.exists) {
    return json({ error: "target_not_found", message: "Target entity does not exist in this tenant" }, 404);
  }

  if (!(authorization instanceof Response)) {
    if (target.locationId) {
      const targetDenial = await verifyLocationAuthorized(authorization, target.locationId, db);
      if (targetDenial) return targetDenial;
    } else if (authorization.authorizedProperties !== "all") {
      return json({ error: "target_forbidden", message: "Restricted administrators cannot modify tenant-wide targets" }, 403);
    }
  }

  // Validate cross-property placement constraints
  if (asset.location_id && target.locationId && asset.location_id !== target.locationId) {
    return json(
      {
        error: "property_mismatch",
        message: `Cannot place asset scoped to '${asset.location_id}' onto target belonging to '${target.locationId}'`,
      },
      400,
    );
  }
  if (asset.location_id && !target.locationId) {
    return json(
      {
        error: "property_mismatch",
        message: `Cannot place property-scoped asset '${asset.location_id}' onto tenant-wide target`,
      },
      400,
    );
  }

  // Look up existing placement or generate id
  let placementId = input.id?.trim();
  if (!placementId) {
    const existing = await db.prepare(`
      SELECT id FROM media_placements
       WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3
         AND placement_type = ?4 AND media_asset_id = ?5
    `).bind(scope, input.targetTable, input.targetId, input.placementType, mediaId).first() as { id: string } | null;
    placementId = existing ? existing.id : `placement-${crypto.randomUUID()}`;
  }

  // Determine display order if not given
  let displayOrder = input.displayOrder;
  if (displayOrder == null) {
    const maxRow = await db.prepare(`
      SELECT COALESCE(MAX(display_order), -1) AS max_order
        FROM media_placements
       WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3
         AND placement_type = ?4 AND id != ?5
    `).bind(scope, input.targetTable, input.targetId, input.placementType, placementId).first() as { max_order: number } | null;
    displayOrder = (maxRow?.max_order ?? -1) + 1;
  }

  const actor = !(authorization instanceof Response) ? authorization.email : null;

  try {
    await setMediaPlacement(db, {
      id: placementId,
      tenantId: scope,
      mediaId,
      targetTable: input.targetTable,
      targetId: input.targetId,
      placementType: input.placementType,
      displayOrder,
      altTextOverride: input.altTextOverride,
      captionOverride: input.captionOverride,
      descriptionOverride: input.descriptionOverride,
      revisionId: input.revisionId,
      actor,
      note: input.note,
    });

    return json({ success: true, placementId, displayOrder }, 200);
  } catch (err: any) {
    return json({ error: "placement_failed", message: err?.message || String(err) }, 400);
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
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  // Verify asset ownership and property authorization
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first();
  if (!asset) return json({ error: "media_asset_not_found" }, 404);

  if (asset.location_id && !(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(
      authorization,
      asset.location_id as string,
      db,
    );
    if (propertyDenial) return propertyDenial;
  }

  const actor = !(authorization instanceof Response) ? authorization.email : null;
  let body: { note?: string; revisionId?: string } = {};
  try {
    body = await ctx.request.json();
  } catch {}

  try {
    await retireMediaAsset(db, {
      tenantId: scope,
      mediaId,
      actor,
      note: body.note || "Retired media asset",
      revisionId: body.revisionId,
    });
    return json({ success: true, mediaAssetId: mediaId, status: "retired" }, 200);
  } catch (err: any) {
    return json({ error: "retire_failed", message: err?.message || String(err) }, 400);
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
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  // Verify asset ownership and property authorization
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, scope).first();
  if (!asset) return json({ error: "media_asset_not_found" }, 404);

  if (asset.location_id && !(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(
      authorization,
      asset.location_id as string,
      db,
    );
    if (propertyDenial) return propertyDenial;
  }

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
  const aliasId = input.id || `${mediaId}:${input.aliasType}`;
  const actor = !(authorization instanceof Response) ? authorization.email : null;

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
  } catch (err: any) {
    return json({ error: "alias_failed", message: err?.message || String(err) }, 400);
  }
}
