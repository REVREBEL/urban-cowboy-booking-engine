// COW-33 media registry actions.
//
// A logical media asset keeps media_assets.id for its whole life. Replacing its
// source URL adds a media_versions row with a new version_id, so aliases, placements and
// global metadata keep pointing at the same media_id. Every action writes a
// media_revisions audit row. All validation happens before writes, and each
// action is a single D1 batch so a later failure rolls back earlier statements.

import {
  mediaAssetViewRowSchema,
  type MediaAction,
  type MediaAliasType,
  type MediaAssetView,
  type MediaPlacementType,
} from "../src/types/d1-contracts.ts";

export interface MediaFileInput {
  /** Existing source URL, retained verbatim until permanent storage is selected. */
  sourceUrl: string;
  sourceAssetId?: string | null;
  sha256?: string | null;
  byteSize?: number | null;
  mimeType?: string | null;
}

export interface MediaMetadataInput {
  description?: string | null;
  caption?: string | null;
  tags?: string[];
  attribution?: string | null;
}

interface ActionInput {
  /** Caller tag for the audit row. The row ID itself is always generated. */
  revisionId?: string;
  actor?: string | null;
  note?: string | null;
  metadataJson?: string | null;
}

export interface CreateMediaInput extends ActionInput {
  tenantId: string;
  locationId?: string | null;
  kind: "image" | "video" | "document";
  mediaId: string;
  versionId: string;
  originalFilename?: string | null;
  version: number;
  width?: number | null;
  height?: number | null;
  altText?: string | null;
  file: MediaFileInput;
  checkDuplicate?: boolean;
  metadata?: MediaMetadataInput;
}

export interface LinkExistingInput extends ActionInput {
  tenantId: string;
  mediaId: string;
  aliasType?: MediaAliasType;
  aliasValue?: string;
  aliasId?: string;
  placement?: PlacementInput;
}

export interface PlacementInput extends ActionInput {
  id: string;
  revisionId?: string;
  tenantId: string;
  mediaId: string;
  targetTable: string;
  targetId: string;
  placementType: MediaPlacementType;
  displayOrder?: number;
  altTextOverride?: string | null;
  captionOverride?: string | null;
  descriptionOverride?: string | null;
}

export interface ReplaceVersionInput extends ActionInput {
  tenantId: string;
  mediaId: string;
  versionId: string;
  version: number;
  width?: number | null;
  height?: number | null;
  file?: MediaFileInput;
}

export interface RetireInput extends ActionInput {
  tenantId: string;
  mediaId: string;
}

export class MediaConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaConflictError";
  }
}

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

function versionIdentity(mediaId: string, version: number, versionId: string): string {
  required(mediaId, "mediaId");
  required(versionId, "versionId");
  if (!Number.isInteger(version) || version < 1) throw new Error("version must be a positive integer");
  const expected = `${mediaId}:v${version}`;
  if (versionId !== expected) throw new Error("versionId must match the media_id and version");
  return versionId;
}

function tagsJson(tags: string[] | undefined): string | null {
  return tags ? JSON.stringify(tags) : null;
}

/** Preserve the supplied source URL exactly; the legacy column name is not its provider. */
function legacyAssetIdentity(file: MediaFileInput, fallback: string): {
  squarespaceAssetId: string;
  squarespaceUrl: string;
} {
  const sourceUrl = file.sourceUrl?.trim();
  if (!sourceUrl) throw new Error("sourceUrl is required");
  let parsed: URL;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    throw new Error("sourceUrl must be a valid HTTP(S) URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("sourceUrl must be a valid HTTP(S) URL");
  }
  return {
    squarespaceAssetId: file.sourceAssetId?.trim() || fallback,
    squarespaceUrl: sourceUrl,
  };
}

async function resolveMetadataTable(db: D1Database): Promise<string> {
  const row = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = 'media_assets_metadata'",
  ).first();
  return row ? "media_assets_metadata" : "media_asset_metadata";
}

async function assertOwned(db: D1Database, tenantId: string, mediaId: string): Promise<void> {
  required(tenantId, "tenantId");
  required(mediaId, "mediaId");
  const row = await db.prepare(
    "SELECT id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, tenantId).first();
  if (!row) throw new Error("media asset not found in tenant");
}

function auditMetadata(input: ActionInput): string | null {
  let base: Record<string, unknown> = {};
  if (input.metadataJson) {
    try {
      const parsed: unknown = JSON.parse(input.metadataJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = parsed as Record<string, unknown>;
      }
    } catch {
      base = { metadataJson: input.metadataJson };
    }
  }
  const merged = input.revisionId ? { ...base, clientRevisionId: input.revisionId } : base;
  return Object.keys(merged).length ? JSON.stringify(merged) : null;
}

function auditStatement(
  db: D1Database,
  input: ActionInput,
  action: MediaAction,
  tenantId: string,
  mediaId: string,
  fromVersionId: string | null,
  toVersionId: string | null,
  targetTable: string | null = null,
  targetId: string | null = null,
  requiredVersionId: string | null = null,
): D1PreparedStatement {
  // Audit writes are conditional on the owning asset and, for version actions,
  // the version being committed in this same D1 batch.
  return db.prepare(
    `INSERT INTO media_revisions
       (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
        target_table, target_id, actor, note, metadata_json)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
      WHERE EXISTS (SELECT 1 FROM media_assets WHERE id = ?3 AND tenant_id = ?2)
        AND (?12 IS NULL OR EXISTS (
          SELECT 1 FROM media_versions WHERE id = ?12 AND media_asset_id = ?3
        ))`,
  ).bind(
    crypto.randomUUID(), tenantId, mediaId, action,
    fromVersionId, toVersionId, targetTable, targetId,
    input.actor ?? null, input.note ?? null, auditMetadata(input), requiredVersionId,
  );
}

function versionStatements(
  db: D1Database,
  tenantId: string,
  mediaId: string,
  version: number,
  versionId: string,
  width: number | null,
  height: number | null,
  file: MediaFileInput,
  guard: "asset" | "newer",
): D1PreparedStatement[] {
  const legacy = legacyAssetIdentity(file, versionId);
  const versionSql = guard === "asset"
    ? `INSERT INTO media_versions
         (id, media_asset_id, version, squarespace_asset_id, squarespace_url, width, height)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE EXISTS (SELECT 1 FROM media_assets WHERE id = ?2 AND tenant_id = ?8)`
    : `INSERT INTO media_versions
         (id, media_asset_id, version, squarespace_asset_id, squarespace_url, width, height)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE (SELECT COALESCE(MAX(version), 0) FROM media_versions WHERE media_asset_id = ?2) < ?3`;
  const versionStatement = guard === "asset"
    ? db.prepare(versionSql).bind(
        versionId, mediaId, version, legacy.squarespaceAssetId,
        legacy.squarespaceUrl, width, height, tenantId,
      )
    : db.prepare(versionSql).bind(
        versionId, mediaId, version, legacy.squarespaceAssetId,
        legacy.squarespaceUrl, width, height,
      );
  return [
    versionStatement,
    db.prepare(
      `INSERT INTO media_version_files
         (version_id, tenant_id, media_asset_id, cloudinary_public_id, cloudinary_version,
          sha256, byte_size, mime_type)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
        WHERE EXISTS (SELECT 1 FROM media_versions WHERE id = ?1 AND media_asset_id = ?3)`,
    ).bind(
      versionId, tenantId, mediaId,
      null,
      null,
      file.sha256 ?? null,
      file.byteSize ?? null,
      file.mimeType ?? null,
    ),
  ];
}

function validatePlacement(input: PlacementInput): void {
  required(input.id, "placement id");
  required(input.tenantId, "tenantId");
  required(input.mediaId, "mediaId");
  required(input.targetTable, "targetTable");
  required(input.targetId, "targetId");
  required(input.placementType, "placementType");
  if (input.displayOrder != null && !Number.isInteger(input.displayOrder)) {
    throw new Error("displayOrder must be an integer");
  }
}

function placementStatements(
  db: D1Database,
  input: PlacementInput,
): D1PreparedStatement[] {
  validatePlacement(input);
  return [
    db.prepare(
      `INSERT INTO media_placements
         (id, tenant_id, media_asset_id, target_table, target_id, placement_type,
          alt_text_override, caption_override, description_override, display_order)
       VALUES (
         ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
         COALESCE(?10, (
           SELECT COALESCE(MAX(display_order), -1) + 1
             FROM media_placements
            WHERE tenant_id = ?2 AND target_table = ?4 AND target_id = ?5
              AND placement_type = ?6 AND id <> ?1
         ))
       )
       ON CONFLICT (tenant_id, target_table, target_id, placement_type, media_asset_id)
       DO UPDATE SET
         alt_text_override = excluded.alt_text_override,
         caption_override = excluded.caption_override,
         description_override = excluded.description_override,
         display_order = excluded.display_order,
         updated_at = datetime('now')`,
    ).bind(
      input.id, input.tenantId, input.mediaId,
      input.targetTable, input.targetId, input.placementType,
      input.altTextOverride ?? null, input.captionOverride ?? null,
      input.descriptionOverride ?? null, input.displayOrder ?? null,
    ),
    db.prepare(
      `INSERT INTO media_revisions
         (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
          target_table, target_id, actor, note, metadata_json)
       SELECT ?1, p.tenant_id, p.media_asset_id, 'set_placement', NULL, NULL,
              p.target_table, p.target_id, ?2, ?3,
              json_object(
                'clientRevisionId', ?4,
                'placementType', p.placement_type,
                'displayOrder', p.display_order,
                'altTextOverride', p.alt_text_override,
                'captionOverride', p.caption_override,
                'descriptionOverride', p.description_override
              )
         FROM media_placements p
        WHERE p.tenant_id = ?5 AND p.target_table = ?6 AND p.target_id = ?7
          AND p.placement_type = ?8 AND p.media_asset_id = ?9`,
    ).bind(
      crypto.randomUUID(), input.actor ?? null, input.note ?? null,
      input.revisionId ?? null, input.tenantId, input.targetTable,
      input.targetId, input.placementType, input.mediaId,
    ),
  ];
}

/** Creates a new logical media asset from an existing source URL. */
export async function createMediaAsset(
  db: D1Database,
  input: CreateMediaInput,
): Promise<{ mediaAssetId: string; versionId: string }> {
  const tenantId = required(input.tenantId, "tenantId");
  const mediaId = required(input.mediaId, "mediaId");
  const versionId = versionIdentity(mediaId, input.version, input.versionId);
  const file = input.file;
  const legacy = legacyAssetIdentity(file, versionId);
  const mdTable = await resolveMetadataTable(db);
  const sourceUrl = file.sourceUrl.trim();
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO media_assets
         (id, tenant_id, location_id, kind, original_filename, squarespace_asset_id, squarespace_url, width, height, alt_text)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
        WHERE ?11 = 0 OR NOT EXISTS (
          SELECT 1
            FROM media_assets existing
           WHERE existing.tenant_id = ?2
             AND (
               (?12 IS NOT NULL AND EXISTS (
                 SELECT 1
                   FROM media_versions dv
                   JOIN media_version_files df ON df.version_id = dv.id
                  WHERE dv.media_asset_id = existing.id
                    AND df.tenant_id = existing.tenant_id
                    AND df.sha256 = ?12
               ))
               OR (?13 IS NOT NULL AND (
                 existing.squarespace_url = ?13
                 OR EXISTS (
                   SELECT 1 FROM media_versions dv
                    WHERE dv.media_asset_id = existing.id AND dv.squarespace_url = ?13
                 )
               ))
               OR (?5 IS NOT NULL AND existing.original_filename = ?5
                   AND (?3 IS NULL OR existing.location_id = ?3))
             )
        )`,
    ).bind(
      mediaId, tenantId, input.locationId ?? null,
      input.kind, input.originalFilename ?? null,
      legacy.squarespaceAssetId, sourceUrl,
      input.width ?? null, input.height ?? null,
      input.altText ?? null,
      input.checkDuplicate === false ? 0 : 1,
      file.sha256?.trim() || null,
      sourceUrl,
    ),
    ...versionStatements(
      db, tenantId, mediaId, input.version, versionId,
      input.width ?? null, input.height ?? null, file, "asset",
    ),
    db.prepare(
      `INSERT INTO ${mdTable}
         (media_asset_id, tenant_id, description, caption, tags, attribution, current_version_id, status)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'active'
        WHERE EXISTS (SELECT 1 FROM media_assets WHERE id = ?1 AND tenant_id = ?2)
       ON CONFLICT (media_asset_id) DO UPDATE SET
         description = excluded.description,
         caption = excluded.caption,
         tags = excluded.tags,
         attribution = excluded.attribution,
         current_version_id = excluded.current_version_id,
         status = 'active',
         updated_at = datetime('now')`,
    ).bind(
      mediaId, tenantId,
      input.metadata?.description ?? null,
      input.metadata?.caption ?? null,
      tagsJson(input.metadata?.tags),
      input.metadata?.attribution ?? null,
      versionId,
    ),
    auditStatement(
      db, input, "create_new", tenantId, mediaId, null, versionId,
      null, null, versionId,
    ),
  ];
  await db.batch(statements);
  const created = await db.prepare(
    "SELECT id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(mediaId, tenantId).first();
  if (!created) throw new MediaConflictError("duplicate media source already exists");
  return { mediaAssetId: mediaId, versionId };
}

/** Links a legacy ID or placement to an existing media_id without copying metadata. */
export async function linkExistingMedia(
  db: D1Database,
  input: LinkExistingInput,
): Promise<string> {
  const tenantId = required(input.tenantId, "tenantId");
  const mediaId = required(input.mediaId, "mediaId");
  if (Boolean(input.aliasType) !== Boolean(input.aliasValue)) {
    throw new Error("aliasType and aliasValue must be supplied together");
  }
  if (input.placement) {
    validatePlacement(input.placement);
    if (input.placement.tenantId !== tenantId || input.placement.mediaId !== mediaId) {
      throw new Error("placement must target this tenant and media asset");
    }
  }
  await assertOwned(db, tenantId, mediaId);

  const statements: D1PreparedStatement[] = [];
  if (input.aliasType && input.aliasValue) {
    statements.push(db.prepare(
      `INSERT INTO media_aliases (id, tenant_id, media_asset_id, alias_type, alias_value)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO NOTHING`,
    ).bind(
      input.aliasId ?? `${mediaId}:${input.aliasType}`,
      tenantId, mediaId, input.aliasType, input.aliasValue,
    ));
  }
  statements.push(auditStatement(db, input, "link_existing", tenantId, mediaId, null, null));
  if (input.placement) statements.push(...placementStatements(db, input.placement));
  await db.batch(statements);
  return mediaId;
}

/** Registers a new source URL version without changing logical media identity. */
export async function replaceMediaVersion(
  db: D1Database,
  input: ReplaceVersionInput,
): Promise<{ mediaAssetId: string; versionId: string }> {
  const tenantId = required(input.tenantId, "tenantId");
  const mediaId = required(input.mediaId, "mediaId");
  const versionId = versionIdentity(mediaId, input.version, input.versionId);
  await assertOwned(db, tenantId, mediaId);

  const mdTable = await resolveMetadataTable(db);
  const current = await db.prepare(
    `SELECT MAX(v.version) AS latest, mmd.current_version_id AS current_version_id
       FROM media_versions v
       JOIN media_assets m ON m.id = v.media_asset_id
       LEFT JOIN ${mdTable} mmd
         ON mmd.media_asset_id = v.media_asset_id AND mmd.tenant_id = m.tenant_id
      WHERE v.media_asset_id = ?1 AND m.tenant_id = ?2`,
  ).bind(mediaId, tenantId).first() as { latest: number | null; current_version_id: string | null } | null;
  if (!current || current.latest == null) {
    throw new Error("media asset has no current version");
  }
  if (input.version <= current.latest) {
    throw new MediaConflictError("replacement version must be greater than the latest version");
  }
  const file = input.file;
  if (!file) throw new Error("sourceUrl is required");
  const legacy = legacyAssetIdentity(file, versionId);

  await db.batch([
    ...versionStatements(
      db, tenantId, mediaId, input.version, versionId,
      input.width ?? null, input.height ?? null, file, "newer",
    ),
    db.prepare(
      `INSERT INTO ${mdTable}
         (media_asset_id, tenant_id, current_version_id, status, created_at, updated_at)
       SELECT ?1, ?2, ?3, 'active', datetime('now'), datetime('now')
        WHERE EXISTS (
          SELECT 1 FROM media_versions WHERE id = ?3 AND media_asset_id = ?1
        )
       ON CONFLICT (media_asset_id) DO UPDATE SET
         current_version_id = excluded.current_version_id,
         status = 'active',
         updated_at = datetime('now')`,
    ).bind(mediaId, tenantId, versionId),
    auditStatement(
      db, input, "replace", tenantId, mediaId, current.current_version_id, versionId,
      null, null, versionId,
    ),
  ]);

  const currentAfter = await db.prepare(
    `SELECT md.current_version_id, v.squarespace_url
       FROM ${mdTable} md
       JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = md.media_asset_id
      WHERE md.media_asset_id = ?1 AND md.tenant_id = ?2`,
  ).bind(mediaId, tenantId).first() as { current_version_id: string; squarespace_url: string } | null;
  if (
    currentAfter?.current_version_id !== versionId ||
    currentAfter?.squarespace_url !== legacy.squarespaceUrl
  ) {
    throw new MediaConflictError("replacement version lost a concurrent version race");
  }
  return { mediaAssetId: mediaId, versionId };
}

/** Adds or updates one placement. Global metadata stays on the media asset. */
export async function setMediaPlacement(
  db: D1Database,
  input: PlacementInput,
): Promise<string> {
  validatePlacement(input);
  await assertOwned(db, input.tenantId, input.mediaId);
  try {
    await db.batch(placementStatements(db, input));
  } catch (error) {
    if (/UNIQUE constraint failed: media_placements/i.test(error instanceof Error ? error.message : String(error))) {
      throw new MediaConflictError("displayOrder is already used by another placement");
    }
    throw error;
  }
  return input.id;
}

/** Retires a media_id without deleting it, so historical links stay resolvable. */
export async function retireMediaAsset(
  db: D1Database,
  input: RetireInput,
): Promise<void> {
  const tenantId = required(input.tenantId, "tenantId");
  const mediaId = required(input.mediaId, "mediaId");
  await assertOwned(db, tenantId, mediaId);
  const mdTable = await resolveMetadataTable(db);
  await db.batch([
    db.prepare(
      `INSERT INTO ${mdTable} (media_asset_id, tenant_id, status, created_at, updated_at)
       VALUES (?1, ?2, 'retired', datetime('now'), datetime('now'))
       ON CONFLICT (media_asset_id) DO UPDATE SET
         status = 'retired',
         updated_at = datetime('now')`,
    ).bind(mediaId, tenantId),
    auditStatement(db, input, "retire", tenantId, mediaId, null, null),
  ]);
}

/** Returns the current version and global metadata for one media_id. */
export async function getMediaAsset(
  db: D1Database,
  tenantId: string,
  mediaId: string,
): Promise<MediaAssetView | null> {
  const mdTable = await resolveMetadataTable(db);
  const row = await db.prepare(
    `SELECT m.id AS media_id, m.tenant_id, m.location_id, m.kind, m.original_filename,
            md.description, md.caption, md.tags, md.attribution, md.status,
            md.current_version_id, v.version, vf.cloudinary_public_id,
            vf.cloudinary_version, vf.sha256, vf.byte_size, vf.mime_type
       FROM media_assets m
       LEFT JOIN ${mdTable} md ON md.media_asset_id = m.id AND md.tenant_id = m.tenant_id
       LEFT JOIN media_versions v ON v.id = md.current_version_id
       LEFT JOIN media_version_files vf ON vf.version_id = v.id AND vf.tenant_id = m.tenant_id
      WHERE m.id = ?1 AND m.tenant_id = ?2`,
  ).bind(mediaId, tenantId).first();
  return row ? mediaAssetViewRowSchema.parse(row) : null;
}
