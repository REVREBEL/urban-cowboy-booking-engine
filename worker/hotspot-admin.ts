// COW-84: admin surface for durable photo hotspots. All mutations are
// admin-authorized and tenant scoped through the verified principal, and every
// geometry change writes a COW-34 revision snapshot. Guest reads are unchanged.
import { json, type Env } from "./mews/_lib.ts";
import { authorizePortfolioRequest, isPropertyAuthorized, type Principal } from "./auth.ts";
import { getDb } from "./d1.ts";
import {
  photoHotspotMappingRowSchema,
  photoHotspotMappingSnapshotSchema,
  type PhotoHotspotMappingRow,
} from "../src/types/d1-contracts.ts";
import {
  applyReplacement,
  planReplacement,
  rollbackMappings,
  type Fingerprint,
} from "./hotspot-mappings.ts";
import { hammingDistance, type CropRect } from "../src/lib/hotspotGeometry.ts";
import { z } from "zod";

export interface HotspotAdminCtx {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

export type HotspotAdminAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

// Dimension and EXIF facts are read from the immutable version/fingerprint
// rows, never accepted from the caller: geometry is only meaningful in the
// coordinate space those facts describe.
const createSchema = z.object({
  mediaAssetId: z.string().min(1),
  placementId: z.string().min(1),
  amenityId: z.string().min(1),
  sourceX: z.number().min(0).max(1),
  sourceY: z.number().min(0).max(1),
  sourceVersionId: z.string().min(1),
  displayOrder: z.number().int().min(0).optional(),
  reviewState: z.enum(["none", "pending"]).optional(),
  reviewReason: z.string().max(500).nullable().optional(),
}).strict();

/** The revision an editor read; null means "no revision existed yet". */
const expectedRevision = z.string().min(1).nullable();

const updateSchema = z.object({
  sourceX: z.number().min(0).max(1).optional(),
  sourceY: z.number().min(0).max(1).optional(),
  amenityId: z.string().min(1).optional(),
  displayOrder: z.number().int().min(0).optional(),
  reviewState: z.enum(["none", "pending", "approved"]).optional(),
  reviewReason: z.string().max(500).nullable().optional(),
  // Optional only so a pre-deployment dashboard tab gets a clear reload
  // response instead of a generic validation error; every current client
  // sends it.
  expectedRevisionId: expectedRevision.optional(),
}).strict();

const deleteSchema = z.object({
  expectedRevisionId: expectedRevision.optional(),
}).strict();

const publishSchema = z.object({
  mediaAssetId: z.string().min(1),
  placementId: z.string().min(1),
}).strict();

const rollbackSchema = z.object({
  mediaAssetId: z.string().min(1),
  placementId: z.string().min(1),
  toVersionId: z.string().min(1),
}).strict();

const cropSchema = z.object({
  left: z.number().min(0).max(1),
  top: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
}).strict();

// Fingerprint and duplicate facts are NEVER accepted from the caller: they
// decide auto-publish eligibility and must come from tenant-scoped D1 rows.
const replacementSchema = z.object({
  mediaAssetId: z.string().min(1),
  placementId: z.string().min(1),
  fromVersionId: z.string().min(1),
  toVersionId: z.string().min(1),
  urlOnly: z.boolean().optional(),
  cropBefore: cropSchema.nullable().optional(),
  cropAfter: cropSchema.nullable().optional(),
  approveReview: z.boolean().optional(),
}).strict();

async function principalFor(
  ctx: HotspotAdminCtx,
  authorize: HotspotAdminAuthorize,
  role: "viewer" | "admin",
): Promise<Principal | Response> {
  const principal = await authorize(ctx.request, ctx.env, role);
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId?.trim();
  if (!tenant) return json({ error: "tenant_scope_not_configured" }, 503, "no-store");
  if (role === "admin" && !principal.roles.includes("admin")) {
    return json({ error: "forbidden" }, 403, "no-store");
  }
  return principal;
}

async function readJson<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<z.output<T> | Response> {
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: "invalid_json" }, 400); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: "invalid_input" }, 400);
  return parsed.data;
}

/**
 * DELETE bodies are optional: a tab loaded before the concurrency contract
 * deployed sends none. An empty body parses as `{}` so the handler can answer
 * with an explicit reload response instead of a JSON syntax error.
 */
async function readOptionalJson<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<z.output<T> | Response> {
  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: "invalid_input" }, 400);
  return parsed.data;
}

async function ownedRoom(
  db: D1Database,
  principal: Principal,
  roomId: string,
): Promise<{ ok: true; locationId: string } | { ok: false; status: 403 | 404; error: string }> {
  const row = await db.prepare(
    "SELECT id, location_id FROM room_types WHERE id = ?1 AND tenant_id = ?2 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=room_types.location_id AND l.tenant_id=room_types.tenant_id))",
  ).bind(roomId, principal.tenantId).first() as { id: string; location_id: string } | null;
  if (!row) {
    return { ok: false, status: 404, error: "room_not_found" };
  }
  if (!isPropertyAuthorized(principal, row.location_id)) {
    return { ok: false, status: 403, error: "forbidden" };
  }
  return { ok: true, locationId: row.location_id };
}

/** A shared media asset must be bound to this room's placement for the operation. */
async function placementInRoom(
  db: D1Database,
  tenant: string,
  roomId: string,
  placementId: string,
  mediaAssetId: string,
): Promise<boolean> {
  return Boolean(await db.prepare(
    `SELECT p.id FROM media_placements p
       JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id
       JOIN room_types rt ON rt.id = p.target_id AND rt.tenant_id = p.tenant_id
      WHERE p.id = ?1 AND p.tenant_id = ?2 AND p.target_table = 'room_types'
        AND p.target_id = ?3 AND p.media_asset_id = ?4`,
  ).bind(placementId, tenant, roomId, mediaAssetId).first());
}

function parseRows(results: unknown[]): PhotoHotspotMappingRow[] {
  return results.flatMap((row) => {
    const parsed = photoHotspotMappingRowSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Unpublished edits to published pins are stored as snapshots, never on the guest row. */
async function loadDrafts(
  db: D1Database,
  tenant: string,
  mediaAssetId: string,
): Promise<Map<string, PhotoHotspotMappingRow>> {
  const result = await db.prepare(
    "SELECT snapshot_json FROM photo_hotspot_drafts WHERE tenant_id = ?1 AND media_asset_id = ?2",
  ).bind(tenant, mediaAssetId).all();
  const drafts = new Map<string, PhotoHotspotMappingRow>();
  for (const row of result.results ?? []) {
    try {
      const parsed = photoHotspotMappingSnapshotSchema.parse(JSON.parse((row as any).snapshot_json));
      drafts.set(parsed.id, parsed as PhotoHotspotMappingRow);
    } catch { /* an unreadable draft is ignored, never applied */ }
  }
  return drafts;
}

async function loadDeletions(
  db: D1Database,
  tenant: string,
  mediaAssetId: string,
): Promise<Map<string, PhotoHotspotMappingRow>> {
  const result = await db.prepare(
    "SELECT snapshot_json FROM photo_hotspot_deletions WHERE tenant_id = ?1 AND media_asset_id = ?2",
  ).bind(tenant, mediaAssetId).all();
  const deletions = new Map<string, PhotoHotspotMappingRow>();
  for (const row of result.results ?? []) {
    try {
      const parsed = photoHotspotMappingSnapshotSchema.parse(JSON.parse((row as any).snapshot_json));
      deletions.set(parsed.id, parsed as PhotoHotspotMappingRow);
    } catch { /* an unreadable pending deletion is ignored, never applied */ }
  }
  return deletions;
}

/** The admin sees the draft geometry; the published row keeps serving guests. */
function mergeDrafts(
  rows: PhotoHotspotMappingRow[],
  drafts: Map<string, PhotoHotspotMappingRow>,
  deletions: Map<string, PhotoHotspotMappingRow> = new Map(),
): Array<PhotoHotspotMappingRow & { hasDraft: boolean; pendingDelete: boolean }> {
  return rows.map((row) => {
    const draft = drafts.get(row.id);
    return {
      ...(draft ? { ...draft, status: row.status } : row),
      hasDraft: Boolean(draft),
      pendingDelete: deletions.has(row.id),
    };
  });
}

const MAPPING_COLUMNS = `id, tenant_id, media_asset_id, placement_id, target_table, target_id,
  amenity_id, source_x, source_y, source_version_id, source_width, source_height,
  exif_orientation, crop_left, crop_top, crop_width, crop_height, display_order,
  status, review_state, review_reason, derived_from, duplicate_of, created_at, updated_at`;

/**
 * The newest revision for a mapping is the greatest rowid (insertion order),
 * never a wall-clock timestamp: `created_at` is second-resolution and can be
 * out of order after an import or clock step. `revisionTokenGuard` uses the
 * same rule, so the token the list hands out is the token CAS accepts.
 */
const LATEST_REVISION_SQL = `(SELECT r.id FROM photo_hotspot_mapping_revisions r
  WHERE r.tenant_id = m.tenant_id AND r.mapping_id = m.id
    AND r.rowid = (SELECT MAX(r2.rowid) FROM photo_hotspot_mapping_revisions r2
                    WHERE r2.tenant_id = r.tenant_id AND r2.mapping_id = r.mapping_id))`;

function insertMapping(
  db: D1Database, mapping: PhotoHotspotMappingRow, guard?: SqlGuard,
): D1PreparedStatement {
  const source = guard
    ? `SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25
        WHERE ${guard.sql}`
    : `VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25)`;
  return db.prepare(
    `INSERT INTO photo_hotspot_mappings (${MAPPING_COLUMNS}) ${source}
     ON CONFLICT(id) DO UPDATE SET
       source_x=excluded.source_x, source_y=excluded.source_y,
       amenity_id=excluded.amenity_id, source_version_id=excluded.source_version_id,
       source_width=excluded.source_width, source_height=excluded.source_height,
       exif_orientation=excluded.exif_orientation, display_order=excluded.display_order,
       status=excluded.status, review_state=excluded.review_state,
       review_reason=excluded.review_reason, updated_at=excluded.updated_at`,
  ).bind(
    mapping.id, mapping.tenantId, mapping.mediaAssetId, mapping.placementId,
    mapping.targetTable, mapping.targetId, mapping.amenityId,
    mapping.sourceX, mapping.sourceY, mapping.sourceVersionId,
    mapping.sourceWidth, mapping.sourceHeight, mapping.exifOrientation,
    mapping.cropLeft, mapping.cropTop, mapping.cropWidth, mapping.cropHeight,
    mapping.displayOrder, mapping.status, mapping.reviewState, mapping.reviewReason,
    mapping.derivedFrom, mapping.duplicateOf, mapping.createdAt, mapping.updatedAt,
    ...(guard?.params ?? []),
  );
}

interface BatchChange { meta: { changes: number } }
interface SqlGuard { sql: string; params: unknown[] }

/**
 * Optimistic-concurrency token for one pin: the newest revision is the state
 * an editor actually read. Every create/edit/review/publish/replacement and
 * rollback appends a revision, so a write guarded by this token rejects a
 * stale overwrite instead of silently losing the other editor's change.
 */
function revisionTokenGuard(tenant: string, mappingId: string, expected: string | null): SqlGuard {
  return expected === null
    ? {
        sql: `NOT EXISTS (SELECT 1 FROM photo_hotspot_mapping_revisions r
                WHERE r.tenant_id = ? AND r.mapping_id = ?)`,
        params: [tenant, mappingId],
      }
    : {
        // Same ordering as the list endpoint (newest rowid), so the token an
        // editor received is exactly the token this guard compares.
        sql: `(SELECT r.id FROM photo_hotspot_mapping_revisions r
                WHERE r.tenant_id = ? AND r.mapping_id = ?
                  AND r.rowid = (SELECT MAX(r2.rowid) FROM photo_hotspot_mapping_revisions r2
                                  WHERE r2.tenant_id = r.tenant_id AND r2.mapping_id = r.mapping_id)) = ?`,
        params: [tenant, mappingId, expected],
      };
}

/** Second half of the CAS: apply only once the guarded revision exists. */
function committedRevisionGuard(revisionId: string): SqlGuard {
  return {
    sql: `EXISTS (SELECT 1 FROM photo_hotspot_mapping_revisions r WHERE r.id = ?)`,
    params: [revisionId],
  };
}

/** Guard that re-asserts, at write time, the publish preconditions: no pin in
 * the placement has pending review, no editor changed a pin after the
 * preflight read, and the asset's current-version pointer did not advance.
 * Every statement in the publish batch carries it so a concurrent create/edit
 * or registry replacement cannot slip in between preflight and mutation
 * (TOCTOU). D1 batches are transactional; the test D1 adapter evaluates each
 * guarded statement against current state too. Revisions written by the
 * publish itself have action 'publish' and are excluded from the row check.
 */
async function publishGuard(
  db: D1Database,
  tenant: string,
  mediaAssetId: string,
  placementId: string,
  maxRevisionRowid: number,
  expectedCurrentVersion: string | null,
): Promise<SqlGuard> {
  const metadata = await metadataTableName(db);
  return combineGuards({
    sql: `NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings pg
            WHERE pg.tenant_id = ? AND pg.media_asset_id = ? AND pg.placement_id = ?
              AND (pg.review_reason IS NULL OR pg.review_reason != 'deleted')
              AND pg.review_state = 'pending')`,
    params: [tenant, mediaAssetId, placementId],
  }, {
    sql: `NOT EXISTS (SELECT 1 FROM photo_hotspot_drafts pd
            WHERE pd.tenant_id = ? AND pd.media_asset_id = ?
              AND json_extract(pd.snapshot_json, '$.placementId') = ?
              AND json_extract(pd.snapshot_json, '$.reviewState') = 'pending')`,
    params: [tenant, mediaAssetId, placementId],
  }, {
    sql: `NOT EXISTS (SELECT 1 FROM photo_hotspot_mapping_revisions cr
            JOIN photo_hotspot_mappings cm
              ON cm.id = cr.mapping_id AND cm.tenant_id = cr.tenant_id
            WHERE cr.tenant_id = ? AND cm.media_asset_id = ? AND cm.placement_id = ?
              AND cr.rowid > ? AND cr.action != 'publish')`,
    params: [tenant, mediaAssetId, placementId, maxRevisionRowid],
  }, currentVersionGuard(metadata, tenant, mediaAssetId, expectedCurrentVersion));
}

/** Count of pending-review pins/drafts in one placement, read at diagnosis time. */
async function pendingReviewCount(
  db: D1Database, tenant: string, mediaAssetId: string, placementId: string,
): Promise<number> {
  const row = await db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM photo_hotspot_mappings pg
         WHERE pg.tenant_id = ?1 AND pg.media_asset_id = ?2 AND pg.placement_id = ?3
           AND (pg.review_reason IS NULL OR pg.review_reason != 'deleted')
           AND pg.review_state = 'pending')
     + (SELECT COUNT(*) FROM photo_hotspot_drafts pd
         WHERE pd.tenant_id = ?1 AND pd.media_asset_id = ?2
           AND json_extract(pd.snapshot_json, '$.placementId') = ?3
           AND json_extract(pd.snapshot_json, '$.reviewState') = 'pending') AS pending`,
  ).bind(tenant, mediaAssetId, placementId).first() as { pending: number } | null;
  return row?.pending ?? 0;
}

/** Newest revision rowid in a placement, the publish concurrency watermark. */
async function placementRevisionWatermark(
  db: D1Database, tenant: string, mediaAssetId: string, placementId: string,
): Promise<number> {
  const row = await db.prepare(
    `SELECT COALESCE(MAX(r.rowid), -1) AS watermark
       FROM photo_hotspot_mapping_revisions r
       JOIN photo_hotspot_mappings m ON m.id = r.mapping_id AND m.tenant_id = r.tenant_id
      WHERE r.tenant_id = ?1 AND m.media_asset_id = ?2 AND m.placement_id = ?3`,
  ).bind(tenant, mediaAssetId, placementId).first() as { watermark: number } | null;
  return row?.watermark ?? -1;
}

/** Revision insert guarded by publish or concurrency preconditions. */
function guardedRevision(
  db: D1Database,
  mapping: PhotoHotspotMappingRow,
  actor: string,
  guard: SqlGuard,
  options: {
    revisionId?: string;
    action?: "create" | "review" | "publish";
    before?: PhotoHotspotMappingRow | null;
    note?: string;
  } = {},
): D1PreparedStatement {
  const revisionId = options.revisionId ?? crypto.randomUUID();
  const action = options.action ?? "publish";
  const before = options.before ?? mapping;
  const note = options.note ?? action;
  return db.prepare(
    `INSERT INTO photo_hotspot_mapping_revisions
      (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
       action, snapshot_json, actor, note, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now')
      WHERE ${guard.sql}`,
  ).bind(
    revisionId, mapping.tenantId, mapping.id, mapping.mediaAssetId,
    before?.sourceVersionId ?? null, mapping.sourceVersionId, action,
    JSON.stringify(mapping), actor, note, ...guard.params,
  );
}

export async function listRoomHotspots(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "viewer");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");

  const [mappings, amenities] = await Promise.all([
    db.prepare(
      // The token is a correlated subquery of the same statement, so the
      // returned geometry and its revision always come from one snapshot.
      `SELECT ${MAPPING_COLUMNS}, ${LATEST_REVISION_SQL} AS latest_revision_id
         FROM photo_hotspot_mappings m
        WHERE m.tenant_id = ?1 AND m.target_table = 'room_types' AND m.target_id = ?2
        ORDER BY m.media_asset_id, m.display_order, m.id`,
    ).bind(tenant, roomId).all(),
    db.prepare(
      `SELECT a.id, a.name FROM amenities_features a
        JOIN room_type_amenities rta ON rta.amenity_id = a.id
        JOIN room_types rt ON rt.id = rta.room_type_id AND rt.tenant_id = ?2
       WHERE rta.room_type_id = ?1 AND a.tenant_id = ?2 AND rta.excluded = 0
        AND (a.is_global=1 OR EXISTS (SELECT 1 FROM amenity_feature_locations afl WHERE afl.tenant_id=a.tenant_id AND afl.amenities_features_id=a.id AND afl.location_id=rt.location_id AND afl.enabled=1))
       ORDER BY rta.display_order, a.name`,
    ).bind(roomId, tenant).all(),
  ]);
  const rows = (mappings.results ?? []).flatMap((raw) => {
    const parsed = photoHotspotMappingRowSchema.safeParse(raw);
    return parsed.success
      ? [{
          mapping: parsed.data,
          latestRevisionId: (raw as { latest_revision_id?: string | null }).latest_revision_id ?? null,
        }]
      : [];
  });
  const revisionByMapping = new Map(rows.map((row) => [row.mapping.id, row.latestRevisionId]));
  const drafts = new Map<string, PhotoHotspotMappingRow>();
  const deletions = new Map<string, PhotoHotspotMappingRow>();
  for (const mediaAssetId of new Set(rows.map((row) => row.mapping.mediaAssetId))) {
    for (const [id, draft] of await loadDrafts(db, tenant, mediaAssetId)) drafts.set(id, draft);
    for (const [id, snapshot] of await loadDeletions(db, tenant, mediaAssetId)) deletions.set(id, snapshot);
  }
  return json({
    roomId,
    items: mergeDrafts(rows.map((row) => row.mapping), drafts, deletions)
      .filter((item) => item.reviewReason !== "deleted")
      .map((item) => ({ ...item, latestRevisionId: revisionByMapping.get(item.id) ?? null })),
    amenities: amenities.results ?? [],
  }, 200, "no-store");
}

export async function createRoomHotspot(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "admin");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const input = await readJson(ctx.request, createSchema);
  if (input instanceof Response) return input;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");

  // The placement, its media asset, the version and the room must all belong
  // to the same tenant and to each other; unrelated/cross-tenant ids are rejected.
  const placement = await db.prepare(
    `SELECT p.id FROM media_placements p
       JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
       JOIN room_types rt ON rt.id = p.target_id AND rt.tenant_id = p.tenant_id
      WHERE p.id = ?1 AND p.tenant_id = ?2 AND p.target_table = 'room_types'
        AND p.target_id = ?3 AND p.media_asset_id = ?4`,
  ).bind(input.placementId, tenant, roomId, input.mediaAssetId).first();
  if (!placement) return json({ error: "placement_asset_mismatch" }, 400, "no-store");
  const version = await db.prepare(
    `SELECT v.id, v.width, v.height, f.exif_orientation FROM media_versions v
       JOIN media_assets a ON a.id = v.media_asset_id AND a.tenant_id = ?3 AND a.kind = 'image'
       LEFT JOIN media_version_fingerprints f
         ON f.version_id = v.id AND f.tenant_id = a.tenant_id
      WHERE v.id = ?1 AND v.media_asset_id = ?2`,
  ).bind(input.sourceVersionId, input.mediaAssetId, tenant).first() as
    { id: string; width: number | null; height: number | null; exif_orientation: number | null } | null;
  if (!version) return json({ error: "version_not_found" }, 404, "no-store");
  // Geometry is authored in the immutable version's coordinate space. A pin
  // created against a superseded version would be drawn in another image's
  // space, so require the asset's current version.
  const currentPointer = await currentVersionPointer(db, tenant, input.mediaAssetId);
  if (!await sourceVersionIsCurrent(db, tenant, input.mediaAssetId, version.id, currentPointer)) {
    return json({
      error: "stale_source_version",
      message: "This photo has a newer source version. Run a replacement to carry the pins first.",
    }, 409, "no-store");
  }
  const eligible = await db.prepare(
    `SELECT 1 FROM room_type_amenities rta
       JOIN amenities_features a ON a.id = rta.amenity_id AND a.tenant_id = ?3
       JOIN room_types rt ON rt.id = rta.room_type_id AND rt.tenant_id = ?3
      WHERE rta.room_type_id = ?1 AND rta.amenity_id = ?2 AND rta.excluded = 0
        AND (a.is_global=1 OR EXISTS (SELECT 1 FROM amenity_feature_locations afl WHERE afl.tenant_id=a.tenant_id AND afl.amenities_features_id=a.id AND afl.location_id=rt.location_id AND afl.enabled=1))`,
  ).bind(roomId, input.amenityId, tenant).first();
  if (!eligible) return json({ error: "amenity_not_eligible" }, 400, "no-store");

  const now = new Date().toISOString();
  const mapping: PhotoHotspotMappingRow = {
    id: crypto.randomUUID(),
    tenantId: tenant,
    mediaAssetId: input.mediaAssetId,
    placementId: input.placementId,
    targetTable: "room_types",
    targetId: roomId,
    amenityId: input.amenityId,
    sourceX: input.sourceX,
    sourceY: input.sourceY,
    sourceVersionId: input.sourceVersionId,
    sourceWidth: version.width,
    sourceHeight: version.height,
    exifOrientation: version.exif_orientation ?? 1,
    cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null,
    displayOrder: input.displayOrder ?? 0,
    status: "draft",
    reviewState: input.reviewState ?? "none",
    reviewReason: input.reviewReason ?? null,
    derivedFrom: null, duplicateOf: null,
    createdAt: now, updatedAt: now,
  };
  const actor = principal.email || principal.sub || "unknown";
  // The insert and its revision are one batch. The insert carries the
  // current-version guard (a registry advance after the check above cannot
  // save geometry for the old version) and the revision only runs when the
  // insert actually landed.
  const pointerGuard = currentVersionGuard(
    await metadataTableName(db), tenant, input.mediaAssetId, currentPointer,
  );
  const revisionId = crypto.randomUUID();
  const committedMapping: SqlGuard = {
    sql: `EXISTS (SELECT 1 FROM photo_hotspot_mappings
                    WHERE id = ? AND tenant_id = ? AND updated_at = ?)`,
    params: [mapping.id, tenant, mapping.updatedAt],
  };
  const results = await db.batch([
    insertMapping(db, mapping, pointerGuard),
    guardedRevision(db, mapping, actor, committedMapping, { revisionId, action: "create" }),
  ]);
  if ((results[0] as BatchChange).meta.changes !== 1) {
    return json({
      error: "stale_source_version",
      message: "This photo has a newer source version. Run a replacement to carry the pins first.",
    }, 409, "no-store");
  }
  return json({ ok: true, roomId, mapping, latestRevisionId: revisionId }, 201, "no-store");
}

export async function updateRoomHotspot(
  ctx: HotspotAdminCtx,
  roomId: string,
  mappingId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "admin");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const input = await readJson(ctx.request, updateSchema);
  if (input instanceof Response) return input;
  if (input.expectedRevisionId === undefined) {
    return json({
      error: "reload_required",
      message: "This dashboard is out of date. Reload the page, then retry.",
    }, 428, "no-store");
  }
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");

  const row = await db.prepare(
    `SELECT ${MAPPING_COLUMNS} FROM photo_hotspot_mappings
      WHERE id = ?1 AND tenant_id = ?2 AND target_table = 'room_types' AND target_id = ?3`,
  ).bind(mappingId, tenant, roomId).first();
  const beforeList = parseRows(row ? [row] : []);
  const before = beforeList[0];
  if (!before) return json({ error: "mapping_not_found" }, 404, "no-store");
  // Soft-deleted pins are retained for audit only and must never be revived by
  // a stale card that still holds their last token.
  if (before.reviewReason === "deleted") {
    return json({
      error: "mapping_deleted",
      message: "This pin was removed. Reload the room.",
    }, 409, "no-store");
  }

  // When a published pin has a pending edit, subsequent updates (for example
  // approving its review) must build on the draft, not reset it to the
  // published geometry.
  const existingDraft = before.status === "published"
    ? (await loadDrafts(db, tenant, before.mediaAssetId)).get(mappingId) ?? null
    : null;
  const base = existingDraft ?? before;

  // Immutable source version: stored coordinates are only meaningful in the
  // coordinate space of the version they were authored on. Editing against a
  // superseded version would mix spaces, so the replacement workflow must
  // carry the pin first.
  const currentPointer = await currentVersionPointer(db, tenant, base.mediaAssetId);
  if (!await sourceVersionIsCurrent(db, tenant, base.mediaAssetId, base.sourceVersionId, currentPointer)) {
    return json({
      error: "stale_source_version",
      message: "This pin was authored on an older photo version. Run a replacement to carry it first.",
    }, 409, "no-store");
  }

  // A staged removal is an explicit intent. Editing the pin now would write a
  // draft that publish deliberately discards, so require a rollback first.
  const pendingDeletion = await db.prepare(
    "SELECT 1 FROM photo_hotspot_deletions WHERE mapping_id = ?1 AND tenant_id = ?2",
  ).bind(mappingId, tenant).first();
  if (pendingDeletion) {
    return json({
      error: "deletion_pending",
      message: "This pin has a staged removal. Roll back the removal before editing it.",
    }, 409, "no-store");
  }

  if (input.amenityId && input.amenityId !== base.amenityId) {
    const eligible = await db.prepare(
      `SELECT 1 FROM room_type_amenities rta
         JOIN amenities_features a ON a.id = rta.amenity_id AND a.tenant_id = ?3
         JOIN room_types rt ON rt.id = rta.room_type_id AND rt.tenant_id = ?3
        WHERE rta.room_type_id = ?1 AND rta.amenity_id = ?2 AND rta.excluded = 0
        AND (a.is_global=1 OR EXISTS (SELECT 1 FROM amenity_feature_locations afl WHERE afl.tenant_id=a.tenant_id AND afl.amenities_features_id=a.id AND afl.location_id=rt.location_id AND afl.enabled=1))`,
    ).bind(roomId, input.amenityId, tenant).first();
    if (!eligible) return json({ error: "amenity_not_eligible" }, 400, "no-store");
  }

  const updated: PhotoHotspotMappingRow = {
    ...base,
    sourceX: input.sourceX ?? base.sourceX,
    sourceY: input.sourceY ?? base.sourceY,
    amenityId: input.amenityId ?? base.amenityId,
    displayOrder: input.displayOrder ?? base.displayOrder,
    reviewState: input.reviewState ?? base.reviewState,
    reviewReason: input.reviewReason !== undefined ? input.reviewReason : base.reviewReason,
    updatedAt: new Date().toISOString(),
  };
  const actor = principal.email || principal.sub || "unknown";

  // Compare-and-swap on the revision the editor read. The guarded revision is
  // written first; every mutation below only runs once that revision exists,
  // so a stale card changes nothing (the batch is one D1 transaction).
  const revisionId = crypto.randomUUID();
  const guard = combineGuards(
    revisionTokenGuard(tenant, mappingId, input.expectedRevisionId),
    // The preflight check above is repeated transactionally: a registry
    // advance between check and batch must not save old-version geometry.
    currentVersionGuard(await metadataTableName(db), tenant, base.mediaAssetId, currentPointer),
  );
  const committed = committedRevisionGuard(revisionId);
  if (before.status === "published") {
    // Guest reads use the published row. Park the edit in a draft snapshot so
    // it cannot change a published pin until an explicit publish.
    const results = await db.batch([
      guardedRevision(db, updated, actor, guard, { revisionId, action: "review", before }),
      db.prepare(
        `INSERT INTO photo_hotspot_drafts (mapping_id, tenant_id, media_asset_id, snapshot_json, updated_at)
         SELECT ?1, ?2, ?3, ?4, datetime('now') WHERE ${committed.sql}
         ON CONFLICT(mapping_id) DO UPDATE SET snapshot_json = excluded.snapshot_json,
           updated_at = datetime('now')`,
      ).bind(mappingId, tenant, updated.mediaAssetId, JSON.stringify(updated), ...committed.params),
    ]);
    if ((results[0] as BatchChange).meta.changes !== 1) {
      return staleWriteResponse(db, tenant, updated.mediaAssetId, currentPointer);
    }
    return json({ ok: true, roomId, mapping: updated, draftOnly: true, latestRevisionId: revisionId }, 200, "no-store");
  }

  const sets = [
    "source_x = ?1", "source_y = ?2", "amenity_id = ?3", "display_order = ?4",
    "review_state = ?5", "review_reason = ?6", "updated_at = ?7",
  ];
  const results = await db.batch([
    guardedRevision(db, updated, actor, guard, { revisionId, action: "review", before }),
    db.prepare(
      `DELETE FROM photo_hotspot_drafts WHERE mapping_id = ?1 AND tenant_id = ?2 AND ${committed.sql}`,
    ).bind(mappingId, tenant, ...committed.params),
    db.prepare(
      `UPDATE photo_hotspot_mappings SET ${sets.join(", ")}
        WHERE id = ?8 AND tenant_id = ?9 AND target_table = 'room_types' AND target_id = ?10
          AND ${committed.sql}`,
    ).bind(
      updated.sourceX, updated.sourceY, updated.amenityId, updated.displayOrder,
      updated.reviewState, updated.reviewReason, updated.updatedAt,
      mappingId, tenant, roomId, ...committed.params,
    ),
  ]);
  if ((results[0] as BatchChange).meta.changes !== 1) {
    return staleWriteResponse(db, tenant, updated.mediaAssetId, currentPointer);
  }
  return json({ ok: true, roomId, mapping: updated, latestRevisionId: revisionId }, 200, "no-store");
}

export async function publishRoomHotspots(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "admin");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const input = await readJson(ctx.request, publishSchema);
  if (input instanceof Response) return input;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");
  if (!await placementInRoom(db, tenant, roomId, input.placementId, input.mediaAssetId)) {
    return json({ error: "placement_asset_mismatch" }, 400, "no-store");
  }
  const actor = principal.email || principal.sub || "unknown";
  const { mediaAssetId, placementId } = input;

  // Capture the concurrency watermark and version pointer BEFORE reading the
  // state to publish. A read-to-watermark race would otherwise launder a
  // concurrent edit into the baseline: the guard would compare against a
  // watermark that already includes it while the plan came from older reads.
  const watermark = await placementRevisionWatermark(db, tenant, mediaAssetId, placementId);
  const currentPointer = await currentVersionPointer(db, tenant, mediaAssetId);

  const [drafts, deletions, baseRows] = await Promise.all([
    loadDrafts(db, tenant, mediaAssetId),
    loadDeletions(db, tenant, mediaAssetId),
    db.prepare(
      `SELECT ${MAPPING_COLUMNS} FROM photo_hotspot_mappings
        WHERE tenant_id = ?1 AND media_asset_id = ?2 AND placement_id = ?3
        ORDER BY display_order, id`,
    ).bind(tenant, mediaAssetId, placementId).all()
      .then((r) => parseRows(r.results ?? [])),
  ]);
  const scoped = [...drafts.values()].filter((draft) => draft.placementId === placementId);
  const removed = [...deletions.values()].filter((snapshot) => snapshot.placementId === placementId);
  const removedIds = new Set(removed.map((snapshot) => snapshot.id));

  // Geometry can only be published in the coordinate space of the version it
  // was authored on. Check every active pin in the placement - staged drafts,
  // base rows about to be published, and already-published pins that no draft
  // is carrying, since guests keep seeing those against the superseding photo.
  const rowsToMutate = [
    ...scoped.filter((draft) => !removedIds.has(draft.id)),
    ...baseRows.filter((row) =>
      !removedIds.has(row.id) && row.reviewReason !== "deleted"
      && !scoped.some((draft) => draft.id === row.id)),
  ];
  for (const row of rowsToMutate) {
    if (!await sourceVersionIsCurrent(db, tenant, row.mediaAssetId, row.sourceVersionId, currentPointer)) {
      return json({
        ok: false, error: "stale_source_version", mappingId: row.id,
        message: "A pin in this photo was authored on an older source version. Run a replacement first.",
      }, 409, "no-store");
    }
  }

  // Early response for clarity. The authoritative check is the guarded batch
  // below, which also rejects a concurrent pending pin or edit added after this.
  const pendingBase = baseRows.filter((row) =>
    row.reviewReason !== "deleted" && row.reviewState === "pending").length;
  const pendingDraft = scoped.filter((draft) => draft.reviewState === "pending").length;
  if (pendingBase || pendingDraft) {
    return json({ ok: false, error: "review_pending", pending: pendingBase + pendingDraft }, 409, "no-store");
  }

  // The guard re-checks the pending state, that no revision landed since the
  // preflight watermark, and that the asset's current-version pointer is still
  // the one the stale check above used.
  const guard = await publishGuard(
    db, tenant, mediaAssetId, placementId, watermark, currentPointer,
  );

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  // Sentinel: proves the no-pending precondition still holds when the batch
  // actually runs. A zero-change sentinel means a concurrent pending pin won
  // the race, and the whole transactional batch applies nothing.
  statements.push(db.prepare(
    `UPDATE room_types SET name = name WHERE id = ?1 AND tenant_id = ?2 AND ${guard.sql}`,
  ).bind(roomId, tenant, ...guard.params));

  for (const draft of scoped) {
    if (removedIds.has(draft.id)) continue;
    statements.push(db.prepare(
      `UPDATE photo_hotspot_mappings
          SET source_x = ?1, source_y = ?2, amenity_id = ?3, display_order = ?4,
              source_version_id = ?5, review_state = 'approved', review_reason = NULL,
              status = 'published', updated_at = ?6
        WHERE id = ?7 AND tenant_id = ?8 AND ${guard.sql}`,
    ).bind(
      draft.sourceX, draft.sourceY, draft.amenityId, draft.displayOrder,
      draft.sourceVersionId, now, draft.id, tenant, ...guard.params,
    ));
    statements.push(db.prepare(
      `DELETE FROM photo_hotspot_drafts WHERE mapping_id = ?1 AND tenant_id = ?2 AND ${guard.sql}`,
    ).bind(draft.id, tenant, ...guard.params));
    const publishedDraft: PhotoHotspotMappingRow = {
      ...draft, status: "published", reviewState: "approved", reviewReason: null, updatedAt: now,
    };
    statements.push(guardedRevision(db, publishedDraft, actor, guard));
  }

  for (const snapshot of removed) {
    statements.push(db.prepare(
      `UPDATE photo_hotspot_mappings
          SET status = 'draft', review_reason = 'deleted', updated_at = ?1
        WHERE id = ?2 AND tenant_id = ?3 AND ${guard.sql}`,
    ).bind(now, snapshot.id, tenant, ...guard.params));
    statements.push(db.prepare(
      `DELETE FROM photo_hotspot_deletions WHERE mapping_id = ?1 AND tenant_id = ?2 AND ${guard.sql}`,
    ).bind(snapshot.id, tenant, ...guard.params));
    // The removal is itself a revisioned change: the token held by the card
    // that staged it must not stay valid after the deletion is published.
    statements.push(guardedRevision(db, {
      ...snapshot, status: "draft", reviewReason: "deleted", updatedAt: now,
    }, actor, guard));
  }

  // Publish remaining active base rows (the shared publisher's behavior),
  // inlined here so there is no second read/check after the mutations.
  for (const row of baseRows) {
    if (removedIds.has(row.id) || scoped.some((draft) => draft.id === row.id)) continue;
    if (row.reviewReason === "deleted") continue;
    if (row.status === "published" && row.reviewState === "approved") continue;
    const published: PhotoHotspotMappingRow = {
      ...row, status: "published", reviewState: "approved", updatedAt: now,
    };
    statements.push(db.prepare(
      `UPDATE photo_hotspot_mappings
          SET status = 'published', review_state = 'approved', updated_at = ?1
        WHERE id = ?2 AND tenant_id = ?3 AND ${guard.sql}`,
    ).bind(now, row.id, tenant, ...guard.params));
    statements.push(guardedRevision(db, published, actor, guard));
  }

  const results = await db.batch(statements);
  if ((results[0] as BatchChange).meta.changes !== 1) {
    // The sentinel can fail for different reasons; report the actual one so a
    // concurrent edit is not mistaken for a review block.
    if (await currentVersionPointer(db, tenant, mediaAssetId) !== currentPointer) {
      return json({
        ok: false, error: "stale_source_version",
        message: "The photo's source version changed during publish. Reload and retry.",
      }, 409, "no-store");
    }
    const pending = await pendingReviewCount(db, tenant, mediaAssetId, placementId);
    if (pending) {
      return json({ ok: false, error: "review_pending", pending }, 409, "no-store");
    }
    return json({
      ok: false, error: "stale_publish",
      message: "Another editor changed this photo. Reload and retry.",
    }, 409, "no-store");
  }
  const published = baseRows.filter((row) =>
    !removedIds.has(row.id) && row.reviewReason !== "deleted").length + scoped.filter(
    (draft) => !removedIds.has(draft.id)).length;
  return json({
    ok: true,
    published,
    deletionsApplied: removed.length,
  }, 200, "no-store");
}

export async function rollbackRoomHotspots(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "admin");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const input = await readJson(ctx.request, rollbackSchema);
  if (input instanceof Response) return input;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");
  if (!await placementInRoom(db, tenant, roomId, input.placementId, input.mediaAssetId)) {
    return json({ error: "placement_asset_mismatch" }, 400, "no-store");
  }
  const actor = principal.email || principal.sub || "unknown";
  // Rollback restores geometry in the coordinate space of `toVersionId`, so it
  // is only safe when that version is the photo's current one; otherwise the
  // restored pins would immediately be stale.
  const currentPointer = await currentVersionPointer(db, tenant, input.mediaAssetId);
  if (currentPointer !== null && currentPointer !== input.toVersionId) {
    return json({
      error: "stale_source_version",
      message: "Rollback target is not the photo's current version. Reload the room.",
    }, 409, "no-store");
  }
  // Cleanup is committed in the same transaction as the restore: an
  // interrupted rollback must never leave a staged deletion that a later
  // publish would apply to the pins this rollback just restored.
  const pointerGuard = currentVersionGuard(
    await metadataTableName(db), tenant, input.mediaAssetId, currentPointer,
  );
  // Concurrency watermark: an edit or staged deletion committed after this
  // read makes the rollback plan stale, so the batch must refuse instead of
  // overwriting it. This batch's own rollback revisions are marked and
  // excluded from the check.
  const watermark = await placementRevisionWatermark(db, tenant, input.mediaAssetId, input.placementId);
  const batchId = crypto.randomUUID();
  const notePrefix = `rollback:${batchId}:`;
  const watermarkGuard: SqlGuard = {
    sql: `NOT EXISTS (SELECT 1 FROM photo_hotspot_mapping_revisions r
            JOIN photo_hotspot_mappings m
              ON m.id = r.mapping_id AND m.tenant_id = r.tenant_id
            WHERE r.tenant_id = ? AND m.media_asset_id = ? AND m.placement_id = ?
              AND r.rowid > ? AND (r.note IS NULL OR r.note NOT LIKE ?))`,
    params: [tenant, input.mediaAssetId, input.placementId, watermark, `${notePrefix}%`],
  };
  const guard = combineGuards(pointerGuard, watermarkGuard);
  const drafts = await loadDrafts(db, tenant, input.mediaAssetId);
  const deletions = await loadDeletions(db, tenant, input.mediaAssetId);
  const cleanup: D1PreparedStatement[] = [
    ...[...drafts.values()]
      .filter((draft) => draft.placementId === input.placementId)
      .map((draft) => db.prepare(
        `DELETE FROM photo_hotspot_drafts WHERE mapping_id = ?1 AND tenant_id = ?2 AND ${guard.sql}`,
      ).bind(draft.id, tenant, ...guard.params)),
    // A rollback cancels pending removals on this placement.
    ...[...deletions.values()]
      .filter((snapshot) => snapshot.placementId === input.placementId)
      .map((snapshot) => db.prepare(
        `DELETE FROM photo_hotspot_deletions WHERE mapping_id = ?1 AND tenant_id = ?2 AND ${guard.sql}`,
      ).bind(snapshot.id, tenant, ...guard.params)),
  ];
  const result = await rollbackMappings(
    db, tenant, input.mediaAssetId, input.toVersionId, actor, input.placementId,
    { extraStatements: cleanup, guard, notePrefix },
  );
  if (!result.ok && result.error === "concurrent_change") {
    if (await currentVersionPointer(db, tenant, input.mediaAssetId) !== currentPointer) {
      return json({
        error: "stale_source_version",
        message: "The photo's source version changed during rollback. Reload the room.",
      }, 409, "no-store");
    }
    return json({
      error: "concurrent_change",
      message: "Another editor changed this photo during rollback. Reload the room.",
    }, 409, "no-store");
  }
  return json(result, result.ok ? 200 : 409, "no-store");
}

interface DuplicateFacts {
  sameHashOnOtherMedia: boolean;
  duplicateOfMediaId: string | null;
  phashDistance: number | null;
}

/** Authoritative per-version facts from the tenant-scoped media registry. */
async function loadVersionFacts(
  db: D1Database, tenant: string, mediaAssetId: string, versionId: string,
): Promise<Fingerprint | null> {
  const row = await db.prepare(
    `SELECT sha256, phash, width, height, exif_orientation
       FROM media_version_fingerprints
      WHERE tenant_id = ?1 AND media_asset_id = ?2 AND version_id = ?3`,
  ).bind(tenant, mediaAssetId, versionId).first() as {
    sha256: string | null; phash: string | null; width: number | null;
    height: number | null; exif_orientation: number;
  } | null;
  if (!row) return null;
  return {
    sha256: row.sha256, phash: row.phash, width: row.width, height: row.height,
    exifOrientation: row.exif_orientation as Fingerprint["exifOrientation"],
  };
}

/** Duplicate classification is derived from stored fingerprints, never the request. */
async function deriveDuplicateFacts(
  db: D1Database, tenant: string, mediaAssetId: string, to: Fingerprint | null,
): Promise<DuplicateFacts> {
  const none: DuplicateFacts = { sameHashOnOtherMedia: false, duplicateOfMediaId: null, phashDistance: null };
  if (!to) return none;
  if (to.sha256) {
    const exact = await db.prepare(
      `SELECT media_asset_id FROM media_version_fingerprints
        WHERE tenant_id = ?1 AND sha256 = ?2 AND media_asset_id != ?3 LIMIT 1`,
    ).bind(tenant, to.sha256, mediaAssetId).first() as { media_asset_id: string } | null;
    if (exact) {
      return { sameHashOnOtherMedia: true, duplicateOfMediaId: exact.media_asset_id, phashDistance: null };
    }
  }
  if (to.phash) {
    const rows = await db.prepare(
      `SELECT media_asset_id, phash FROM media_version_fingerprints
        WHERE tenant_id = ?1 AND media_asset_id != ?2 AND phash IS NOT NULL`,
    ).bind(tenant, mediaAssetId).all();
    let best: number | null = null;
    let bestId: string | null = null;
    for (const row of (rows.results ?? []) as Array<{ media_asset_id: string; phash: string }>) {
      const distance = hammingDistance(to.phash, row.phash);
      if (distance != null && (best === null || distance < best)) {
        best = distance;
        bestId = row.media_asset_id;
      }
    }
    if (best !== null) return { sameHashOnOtherMedia: false, duplicateOfMediaId: bestId, phashDistance: best };
  }
  return none;
}

/** Every pin in a placement must be authored on the selected source version. */
async function sourceVersionMatches(
  db: D1Database, tenant: string, mediaAssetId: string, placementId: string, fromVersionId: string,
): Promise<boolean> {
  const rows = await db.prepare(
    `SELECT DISTINCT source_version_id FROM photo_hotspot_mappings
      WHERE tenant_id = ?1 AND media_asset_id = ?2 AND placement_id = ?3
        AND (review_reason IS NULL OR review_reason != 'deleted')`,
  ).bind(tenant, mediaAssetId, placementId).all();
  return (rows.results ?? []).every((row: any) => row.source_version_id === fromVersionId);
}

/**
 * The immutable source version is the coordinate space of a pin's geometry.
 * A version that no longer belongs to the asset, or is no longer the asset's
 * current version, makes those coordinates stale: the pin must be carried by
 * the replacement workflow instead of edited in place.
 *
 * `currentPointer` lets a caller reuse one read for both the preflight check
 * and the transactional guard, so the two can never disagree.
 */
async function sourceVersionIsCurrent(
  db: D1Database,
  tenant: string,
  mediaAssetId: string,
  sourceVersionId: string,
  currentPointer?: string | null,
): Promise<boolean> {
  if (!await versionBelongsToAsset(db, tenant, mediaAssetId, sourceVersionId)) return false;
  const current = currentPointer === undefined
    ? await currentVersionPointer(db, tenant, mediaAssetId)
    : currentPointer;
  // No registry pointer means there is nothing to prove stale against.
  return current === null || current === sourceVersionId;
}

/** The asset's current version, or null when the registry has no pointer. */
async function currentVersionPointer(
  db: D1Database, tenant: string, mediaAssetId: string,
): Promise<string | null> {
  const metadata = await metadataTableName(db);
  const row = await db.prepare(
    `SELECT current_version_id FROM ${metadata}
      WHERE tenant_id = ?1 AND media_asset_id = ?2`,
  ).bind(tenant, mediaAssetId).first() as { current_version_id: string | null } | null;
  return row?.current_version_id ?? null;
}

/**
 * Transactional half of the current-version check: the pointer must still be
 * the value the preflight validated against. A registry advance between
 * preflight and the write batch makes this guard fail, so old-version geometry
 * can never be saved or published in that window.
 */
function currentVersionGuard(
  metadataTable: string, tenant: string, mediaAssetId: string, expected: string | null,
): SqlGuard {
  return {
    sql: `(SELECT md.current_version_id FROM ${metadataTable} md
             WHERE md.tenant_id = ? AND md.media_asset_id = ?) IS ?`,
    params: [tenant, mediaAssetId, expected],
  };
}

/** AND several guards, keeping their `?` placeholders in bind order. */
function combineGuards(...guards: SqlGuard[]): SqlGuard {
  return {
    sql: guards.map((guard) => `(${guard.sql})`).join(" AND "),
    params: guards.flatMap((guard) => guard.params),
  };
}

/** Report why a CAS batch applied nothing: a moved version pointer or a newer pin. */
async function staleWriteResponse(
  db: D1Database, tenant: string, mediaAssetId: string, preflightPointer: string | null,
): Promise<Response> {
  if (await currentVersionPointer(db, tenant, mediaAssetId) !== preflightPointer) {
    return json({
      ok: false, error: "stale_source_version",
      message: "The photo's source version changed. Reload and retry.",
    }, 409, "no-store");
  }
  return json({
    ok: false, error: "stale_mapping",
    message: "This pin changed since it was loaded. Reload the room and retry.",
  }, 409, "no-store");
}

/** Canonical and legacy registries name the asset metadata table differently. */
let metadataTableCache: string | null = null;
async function metadataTableName(db: D1Database): Promise<string> {
  if (metadataTableCache) return metadataTableCache;
  const row = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = 'media_assets_metadata'",
  ).first();
  // The schema is fixed for a deployment/isolate, so one lookup is enough.
  metadataTableCache = row ? "media_assets_metadata" : "media_asset_metadata";
  return metadataTableCache;
}

/** Admin crop entry is normalized 0..1; COW-34 geometry works in source pixels. */
function toPixelCrop(
  crop: { left: number; top: number; width: number; height: number } | null | undefined,
  size: { width: number; height: number } | null,
): CropRect | null {
  if (!crop || !size) return null;
  return {
    left: crop.left * size.width,
    top: crop.top * size.height,
    width: crop.width * size.width,
    height: crop.height * size.height,
  };
}

async function versionBelongsToAsset(
  db: D1Database, tenant: string, mediaAssetId: string, versionId: string,
): Promise<boolean> {
  return Boolean(await db.prepare(
    `SELECT v.id FROM media_versions v
       JOIN media_assets a ON a.id = v.media_asset_id AND a.tenant_id = ?3 AND a.kind = 'image'
      WHERE v.id = ?1 AND v.media_asset_id = ?2`,
  ).bind(versionId, mediaAssetId, tenant).first());
}

/** Plan is computed server-side on every call; callers never submit mapping rows. */
async function runReplacement(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize,
  commit: boolean,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "admin");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const input = await readJson(ctx.request, replacementSchema);
  if (input instanceof Response) return input;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");
  if (!await placementInRoom(db, tenant, roomId, input.placementId, input.mediaAssetId)) {
    return json({ error: "placement_asset_mismatch" }, 400, "no-store");
  }
  // A replacement changes versions of the same canonical asset, never the
  // asset identity itself.
  if (!await versionBelongsToAsset(db, tenant, input.mediaAssetId, input.fromVersionId)
    || !await versionBelongsToAsset(db, tenant, input.mediaAssetId, input.toVersionId)) {
    return json({ error: "version_asset_mismatch" }, 400, "no-store");
  }

  // Crop rectangles are normalized 0..1 of their OWN version's dimensions:
  // cropBefore belongs to the source coordinate space, cropAfter to the
  // target. Scaling both with one version corrupts geometry when they differ.
  const sourceVersion = await db.prepare(
    "SELECT width, height FROM media_versions WHERE id = ?1 AND media_asset_id = ?2",
  ).bind(input.fromVersionId, input.mediaAssetId).first() as { width: number | null; height: number | null } | null;
  const targetVersion = await db.prepare(
    "SELECT width, height FROM media_versions WHERE id = ?1 AND media_asset_id = ?2",
  ).bind(input.toVersionId, input.mediaAssetId).first() as { width: number | null; height: number | null } | null;
  const sourceCropSize = sourceVersion?.width && sourceVersion?.height
    ? { width: sourceVersion.width, height: sourceVersion.height }
    : null;
  const targetCropSize = targetVersion?.width && targetVersion?.height
    ? { width: targetVersion.width, height: targetVersion.height }
    : null;

  // Concurrency watermark for the write batch: any revision after this point
  // (other than this batch's own, marked below) makes the plan stale.
  const watermark = commit
    ? await placementRevisionWatermark(db, tenant, input.mediaAssetId, input.placementId)
    : -1;

  // A plan applies one source coordinate system to every pin in the placement.
  // Reject a stale or mixed source version instead of remapping bad geometry.
  if (!await sourceVersionMatches(
    db, tenant, input.mediaAssetId, input.placementId, input.fromVersionId,
  )) {
    return json({ error: "source_version_mismatch" }, 409, "no-store");
  }

  const [fromFacts, toFacts] = await Promise.all([
    loadVersionFacts(db, tenant, input.mediaAssetId, input.fromVersionId),
    loadVersionFacts(db, tenant, input.mediaAssetId, input.toVersionId),
  ]);
  const duplicates = await deriveDuplicateFacts(db, tenant, input.mediaAssetId, toFacts);

  const planInput = {
    tenantId: tenant,
    mediaAssetId: input.mediaAssetId,
    placementId: input.placementId,
    fromVersionId: input.fromVersionId,
    toVersionId: input.toVersionId,
    urlOnly: input.urlOnly,
    cropBefore: toPixelCrop(input.cropBefore, sourceCropSize),
    cropAfter: toPixelCrop(input.cropAfter, targetCropSize),
    fromFingerprint: fromFacts,
    toFingerprint: toFacts,
    sameHashOnOtherMedia: duplicates.sameHashOnOtherMedia,
    duplicateOfMediaId: duplicates.duplicateOfMediaId,
    phashDistance: duplicates.phashDistance,
    approveReview: input.approveReview,
  };
  const plan = await planReplacement(db, planInput);
  // A single pin can be flagged pending even when the overall decision is
  // auto-publishable (for example a pin outside a new crop rectangle).
  const reviewRequired = plan.reviewRequired
    || plan.mappings.some((mapping) => mapping.reviewState === "pending");

  // URL-only changes never alter geometry: stay a strict no-op.
  if (plan.decision === "url_only") {
    return json({ written: 0, stagedPublished: 0, decision: plan.decision, reviewRequired }, 200, "no-store");
  }

  if (!commit) return json({ ...plan, reviewRequired }, 200, "no-store");

  // The target version is the one the photo currently displays; carrying pins
  // onto any other version would stage geometry that cannot be published.
  const currentPointer = await currentVersionPointer(db, tenant, input.mediaAssetId);
  if (currentPointer !== null && currentPointer !== input.toVersionId) {
    return json({
      error: "stale_source_version",
      message: "Replacement target is not the photo's current version. Reload the room.",
    }, 409, "no-store");
  }

  const previousRows = await db.prepare(
    `SELECT ${MAPPING_COLUMNS} FROM photo_hotspot_mappings
      WHERE tenant_id = ?1 AND media_asset_id = ?2 AND placement_id = ?3
      ORDER BY display_order, id`,
  ).bind(tenant, input.mediaAssetId, input.placementId).all();
  const previous = parseRows(previousRows.results ?? []);
  const byId = new Map(previous.map((row) => [row.id, row]));
  const actor = principal.email || principal.sub || "unknown";

  // One transactional batch carries the sentinel, the staged drafts of
  // published pins and the applied plan. Every write is guarded by the
  // placement watermark captured before planning, so a concurrent edit or
  // publish aborts the whole replacement instead of being overwritten. This
  // batch's own revisions are marked and excluded from the watermark check.
  const batchId = crypto.randomUUID();
  const notePrefix = `replacement:${batchId}:`;
  const guard = combineGuards({
    sql: `NOT EXISTS (SELECT 1 FROM photo_hotspot_mapping_revisions r
            JOIN photo_hotspot_mappings m
              ON m.id = r.mapping_id AND m.tenant_id = r.tenant_id
            WHERE r.tenant_id = ? AND m.media_asset_id = ? AND m.placement_id = ?
              AND r.rowid > ? AND (r.note IS NULL OR r.note NOT LIKE ?))`,
    params: [tenant, input.mediaAssetId, input.placementId, watermark, `${notePrefix}%`],
  }, currentVersionGuard(
    await metadataTableName(db), tenant, input.mediaAssetId, currentPointer,
  ));
  const draftMappings = plan.mappings.filter((mapping) => byId.get(mapping.id)?.status !== "published");
  const leadingStatements: D1PreparedStatement[] = [
    // Sentinel: a zero-change result means the plan is stale.
    db.prepare(
      `UPDATE room_types SET name = name WHERE id = ?1 AND tenant_id = ?2 AND ${guard.sql}`,
    ).bind(roomId, tenant, ...guard.params),
  ];
  // Published pins keep serving guests until an explicit publish. Their
  // proposed replacement is staged in the draft overlay exactly like an edit.
  for (const mapping of plan.mappings) {
    if (byId.get(mapping.id)?.status !== "published") continue;
    leadingStatements.push(db.prepare(
      `INSERT INTO photo_hotspot_drafts (mapping_id, tenant_id, media_asset_id, snapshot_json, updated_at)
       SELECT ?1, ?2, ?3, ?4, datetime('now') WHERE ${guard.sql}
       ON CONFLICT(mapping_id) DO UPDATE SET snapshot_json = excluded.snapshot_json,
         updated_at = datetime('now')`,
    ).bind(mapping.id, tenant, input.mediaAssetId, JSON.stringify(mapping), ...guard.params));
    leadingStatements.push(guardedRevision(db, mapping, actor, guard, {
      action: "review", before: byId.get(mapping.id) ?? null, note: `${notePrefix}review`,
    }));
  }

  const result = await applyReplacement(
    db,
    { ...plan, mappings: draftMappings },
    previous.filter((row) => draftMappings.some((mapping) => mapping.id === row.id)),
    { fromVersionId: input.fromVersionId, actor, guard, leadingStatements, notePrefix },
  );
  if (!result.applied) {
    if (await currentVersionPointer(db, tenant, input.mediaAssetId) !== currentPointer) {
      return json({
        error: "stale_source_version",
        message: "The photo's source version changed during replacement. Reload and retry.",
      }, 409, "no-store");
    }
    return json({
      error: "concurrent_change",
      message: "Another editor changed this photo while the replacement was applied. Reload and retry.",
    }, 409, "no-store");
  }
  return json({
    written: result.written + (plan.mappings.length - draftMappings.length),
    decision: plan.decision,
    reviewRequired,
    stagedPublished: plan.mappings.length - draftMappings.length,
  }, 200, "no-store");
}

export function planHotspotReplacement(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  return runReplacement(ctx, roomId, authorize, false);
}

export function applyHotspotReplacement(
  ctx: HotspotAdminCtx,
  roomId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  return runReplacement(ctx, roomId, authorize, true);
}

/** Removal is staged and revisioned; the mapping row stays for audit/FK integrity. */
export async function deleteRoomHotspot(
  ctx: HotspotAdminCtx,
  roomId: string,
  mappingId: string,
  authorize: HotspotAdminAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize, "admin");
  if (principal instanceof Response) return principal;
  const tenant = principal.tenantId;
  const input = await readOptionalJson(ctx.request, deleteSchema);
  if (input instanceof Response) return input;
  if (input.expectedRevisionId === undefined) {
    return json({
      error: "reload_required",
      message: "This dashboard is out of date. Reload the page, then retry.",
    }, 428, "no-store");
  }
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const roomCheck = await ownedRoom(db, principal, roomId);
  if (!roomCheck.ok) return json({ error: roomCheck.error }, roomCheck.status, "no-store");

  const row = await db.prepare(
    `SELECT ${MAPPING_COLUMNS} FROM photo_hotspot_mappings
      WHERE id = ?1 AND tenant_id = ?2 AND target_table = 'room_types' AND target_id = ?3`,
  ).bind(mappingId, tenant, roomId).first();
  const mapping = parseRows(row ? [row] : [])[0];
  if (!mapping) return json({ error: "mapping_not_found" }, 404, "no-store");
  const actor = principal.email || principal.sub || "unknown";

  // Same CAS as an edit: a deletion staged from a stale card could remove a
  // pin another editor just moved or approved.
  const revisionId = crypto.randomUUID();
  const guard = revisionTokenGuard(tenant, mappingId, input.expectedRevisionId);
  const committed = committedRevisionGuard(revisionId);
  const results = await db.batch([
    guardedRevision(db, mapping, actor, guard, { revisionId, action: "review" }),
    db.prepare(
      `INSERT INTO photo_hotspot_deletions (mapping_id, tenant_id, media_asset_id, snapshot_json, note)
       SELECT ?1, ?2, ?3, ?4, 'editor removal' WHERE ${committed.sql}
       ON CONFLICT(mapping_id) DO UPDATE SET snapshot_json = excluded.snapshot_json,
         note = excluded.note, created_at = datetime('now')`,
    ).bind(mappingId, tenant, mapping.mediaAssetId, JSON.stringify(mapping), ...committed.params),
    db.prepare(
      `DELETE FROM photo_hotspot_drafts WHERE mapping_id = ?1 AND tenant_id = ?2 AND ${committed.sql}`,
    ).bind(mappingId, tenant, ...committed.params),
  ]);
  if ((results[0] as BatchChange).meta.changes !== 1) {
    return json({
      ok: false, error: "stale_mapping",
      message: "This pin changed since it was loaded. Reload the room and retry.",
    }, 409, "no-store");
  }
  return json({ ok: true, roomId, mappingId, pendingDelete: true, latestRevisionId: revisionId }, 200, "no-store");
}
