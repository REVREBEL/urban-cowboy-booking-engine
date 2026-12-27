/**
 * COW-186 Admin image upload endpoint: Admin Portal -> Squarespace product
 * image -> D1 media registry.
 *
 * POST /api/admin/media/upload (multipart/form-data)
 *
 * The server resolves the Squarespace SERVICE product for a room type through
 * the D1 mapping (squarespace_room_products, keyed by the Mews room category
 * UUID/SKU). A client-supplied productId is never trusted. Uploads are
 * asynchronous on the provider (202 Accepted), so the request polls the image
 * processing status within a bounded per-request budget (default ~5s) and
 * returns `processing` plus the provider image id when the budget runs out; the
 * client retries the same file with `pendingImageId`, which skips the upload
 * and resumes at poll+register. No server-side pending state exists.
 *
 * Identity rules (COW-33 / COW-147): a new upload creates a new logical media
 * asset (sha256-deduplicated); `replaceMediaId` appends a new media_versions
 * row to the existing asset so placements, aliases, hotspot mappings, amenity
 * associations and exclusions keep working. Uploads never write placements:
 * gallery inclusion stays behind the existing COW-38 draft -> publish gate, and
 * only published D1 gallery data is ever read by the guest experience.
 */

import { json, type Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  verifyLocationAuthorized,
  type Principal,
} from "./auth.ts";
import { getDb } from "./d1.ts";
import {
  createMediaAsset,
  replaceMediaVersion,
  linkExistingMedia,
  MediaConflictError,
} from "./media-registry.ts";
import {
  findDuplicateMedia,
  duplicateAssetPayload,
  stableAliasId,
} from "./media-admin.ts";
import {
  createSquarespaceClient,
  SquarespaceError,
  type SquarespaceClient,
  type SquarespaceProductImage,
} from "./squarespace-products.ts";

export interface MediaUploadCtx {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

export type MediaUploadAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

export interface MediaUploadDeps {
  /** Injectable for tests; defaults to the production v2 adapter. */
  createClient?: (env: Env) => SquarespaceClient;
  /** Injectable sleep for tests; milliseconds. */
  sleep?: (ms: number) => Promise<void>;
}

function failClosedTenant(authorization: Principal | Response): string | Response {
  if (authorization instanceof Response) return authorization;
  const tenant = authorization.tenantId?.trim();
  if (!tenant) return json({ error: "tenant_scope_not_configured" }, 503, "no-store");
  return tenant;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES_PER_REQUEST = 10;
const POLL_INTERVAL_MS = 1_200;
const DEFAULT_POLL_BUDGET_MS = 5_000;
const MIN_POLL_BUDGET_MS = 500;
const MAX_POLL_BUDGET_MS = 25_000;
/** Headroom within the request for the upload POST and the final product read. */
const PHASE_OVERHEAD_MS = 2_500;
const PENDING_IMAGE_ID_MAX = 100;

/** Imported/parked gallery placements live at or above this offset (COW-67). */
const PLACEMENT_PARK_OFFSET = 1_000_000;

type AllowedMime = "image/jpeg" | "image/png" | "image/webp";

/** Magic-byte sniffing; the declared content type is checked first, then bytes. */
function sniffImageMime(bytes: Uint8Array, declared: string): AllowedMime | null {
  const normalized = declared.split(";")[0].trim().toLowerCase();
  const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const isWebp =
    bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (normalized === "image/jpeg" || normalized === "image/jpg") return isJpeg ? "image/jpeg" : null;
  if (normalized === "image/png") return isPng ? "image/png" : null;
  if (normalized === "image/webp") return isWebp ? "image/webp" : null;
  // A mislabeled declaration is not trusted, but the bytes still identify the
  // format; only allowlisted formats pass.
  if (isJpeg) return "image/jpeg";
  if (isPng) return "image/png";
  if (isWebp) return "image/webp";
  return null;
}

function parsePollBudget(env: Env): number {
  const raw = Number(env.SQUARESPACE_UPLOAD_POLL_BUDGET_MS?.trim());
  if (!Number.isFinite(raw)) return DEFAULT_POLL_BUDGET_MS;
  return Math.min(Math.max(Math.round(raw), MIN_POLL_BUDGET_MS), MAX_POLL_BUDGET_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ResolvedTarget {
  roomTypeId: string;
  locationId: string | null;
  squarespaceProductId: string;
  mewsSku: string | null;
  replaceMediaId: string | null;
  assetLocationId: string | null;
}

interface RoomProductRow {
  squarespace_product_id: string;
  location_id: string | null;
  mews_sku: string | null;
}

async function resolveCreateTarget(
  db: D1Database,
  authorization: Principal,
  tenantId: string,
  roomTypeId: string,
): Promise<ResolvedTarget | Response> {
  const room = await db.prepare(`
    SELECT sp.squarespace_product_id, rt.location_id, rt.mews_room_category_id AS mews_sku
      FROM room_types rt
      JOIN squarespace_room_products sp
        ON sp.tenant_id = rt.tenant_id AND sp.room_type_id = rt.id
     WHERE rt.tenant_id = ?1 AND rt.id = ?2
  `).bind(tenantId, roomTypeId).first() as RoomProductRow | null;
  if (!room) {
    const exists = await db.prepare(
      "SELECT id FROM room_types WHERE tenant_id = ?1 AND id = ?2",
    ).bind(tenantId, roomTypeId).first();
    if (!exists) {
      return json({ error: "room_type_not_found", message: "Room type does not exist in this tenant" }, 404, "no-store");
    }
    return json({
      error: "room_product_mapping_not_found",
      message: "No Squarespace product is mapped to this room type yet. Run scripts/sync-squarespace-products.mjs and review its SQL before uploading.",
    }, 400, "no-store");
  }
  if (room.location_id) {
    const denial = await verifyLocationAuthorized(authorization, room.location_id, db);
    if (denial) return denial;
  } else if (authorization.authorizedProperties !== "all") {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }
  return {
    roomTypeId,
    locationId: room.location_id,
    squarespaceProductId: room.squarespace_product_id,
    mewsSku: room.mews_sku,
    replaceMediaId: null,
    assetLocationId: null,
  };
}

async function resolveReplaceTarget(
  db: D1Database,
  authorization: Principal,
  tenantId: string,
  replaceMediaId: string,
  explicitRoomTypeId: string | null,
): Promise<ResolvedTarget | Response> {
  const asset = await db.prepare(
    "SELECT id, location_id FROM media_assets WHERE id = ?1 AND tenant_id = ?2",
  ).bind(replaceMediaId, tenantId).first() as { id: string; location_id: string | null } | null;
  if (!asset) return json({ error: "media_asset_not_found" }, 404, "no-store");

  if (!asset.location_id) {
    if (authorization.authorizedProperties !== "all") {
      return json(
        { error: "global_asset_forbidden", message: "Only portfolio administrators may replace tenant-wide assets" },
        403, "no-store",
      );
    }
  } else {
    const denial = await verifyLocationAuthorized(authorization, asset.location_id, db);
    if (denial) return denial;
  }

  // Resolve the room type from the asset's own room placements (active or
  // parked): the replacement must host its binary on the same room's product.
  const placements = await db.prepare(`
    SELECT DISTINCT target_id AS room_type_id
      FROM media_placements
     WHERE tenant_id = ?1 AND media_asset_id = ?2
       AND target_table = 'room_types'
       AND placement_type IN ('room_gallery','gallery')
  `).bind(tenantId, replaceMediaId).all();
  const roomTypeIds = (placements.results ?? []).map((row: any) => String(row.room_type_id));

  let roomTypeId: string;
  if (explicitRoomTypeId) {
    if (roomTypeIds.length > 0 && !roomTypeIds.includes(explicitRoomTypeId)) {
      return json({
        error: "room_type_not_placed",
        message: "replaceMediaId is not placed on the supplied room type; replacement must target one of the asset's rooms",
      }, 400, "no-store");
    }
    roomTypeId = explicitRoomTypeId;
  } else if (roomTypeIds.length === 1) {
    roomTypeId = roomTypeIds[0];
  } else {
    return json({
      error: "room_type_required",
      message: roomTypeIds.length === 0
        ? "The asset has no room placement; supply roomTypeId to choose the product that hosts the replacement"
        : "The asset is placed on multiple rooms; supply roomTypeId to choose the product that hosts the replacement",
    }, 400, "no-store");
  }

  const product = await db.prepare(`
    SELECT sp.squarespace_product_id, rt.location_id, rt.mews_room_category_id AS mews_sku
      FROM room_types rt
      JOIN squarespace_room_products sp
        ON sp.tenant_id = rt.tenant_id AND sp.room_type_id = rt.id
     WHERE rt.tenant_id = ?1 AND rt.id = ?2
  `).bind(tenantId, roomTypeId).first() as RoomProductRow | null;
  if (!product) {
    return json({
      error: "room_product_mapping_not_found",
      message: "No Squarespace product is mapped to this room type yet. Run scripts/sync-squarespace-products.mjs and review its SQL before uploading.",
    }, 400, "no-store");
  }
  if (product.location_id && product.location_id !== asset.location_id) {
    const denial = await verifyLocationAuthorized(authorization, product.location_id, db);
    if (denial) return denial;
  }
  return {
    roomTypeId,
    locationId: asset.location_id ?? product.location_id,
    squarespaceProductId: product.squarespace_product_id,
    mewsSku: product.mews_sku,
    replaceMediaId,
    assetLocationId: asset.location_id,
  };
}

async function linkProviderAliases(
  db: D1Database,
  input: {
    tenantId: string;
    mediaId: string;
    imageId: string;
    sourceUrl: string;
    actor: string;
    note: string;
  },
): Promise<void> {
  const aliasTypes: Array<{ type: "squarespace_asset_id" | "squarespace_url"; value: string }> = [
    { type: "squarespace_asset_id", value: input.imageId },
    { type: "squarespace_url", value: input.sourceUrl },
  ];
  for (const alias of aliasTypes) {
    await linkExistingMedia(db, {
      tenantId: input.tenantId,
      mediaId: input.mediaId,
      aliasType: alias.type,
      aliasValue: alias.value,
      aliasId: await stableAliasId(input.tenantId, input.mediaId, alias.type, alias.value),
      actor: input.actor,
      note: input.note,
    });
  }
}

function auditMetadataJson(
  productId: string,
  imageId: string,
  outcome: "uploaded" | "replaced",
  mewsSku: string | null,
): string {
  return JSON.stringify({
    squarespaceProductId: productId,
    squarespaceImageId: imageId,
    mewsSku: mewsSku ?? undefined,
    outcome,
  });
}

function squarespaceFailure(error: SquarespaceError): Record<string, unknown> {
  const result: Record<string, unknown> = {
    status: "failed",
    error: `squarespace_${error.code}`,
    message: error.message,
  };
  if (error.retryAfterMs != null) result.retryAfterMs = error.retryAfterMs;
  if (error.providerMessage) result.providerMessage = error.providerMessage;
  return result;
}

/** Poll until READY/ERROR or the shared request budget is spent. */
async function pollUntilSettled(
  client: SquarespaceClient,
  productId: string,
  imageId: string,
  deadlineAt: number,
  doSleep: (ms: number) => Promise<void>,
  signal: AbortSignal,
): Promise<{ state: "ready" } | { state: "error"; message: string } | { state: "budget" }> {
  for (;;) {
    const status = await client.fetchImageStatus(productId, imageId, signal);
    if (status === "READY") return { state: "ready" };
    if (status === "ERROR") {
      return {
        state: "error",
        message: "Squarespace could not process the uploaded image. Retry with the same file; nothing was registered.",
      };
    }
    const remaining = deadlineAt - Date.now();
    if (remaining <= 0) return { state: "budget" };
    await doSleep(Math.min(POLL_INTERVAL_MS, remaining));
  }
}

export async function uploadAdminMedia(
  ctx: MediaUploadCtx,
  authorize: MediaUploadAuthorize = authorizeScopedRequest,
  deps: MediaUploadDeps = {},
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  if (authorization instanceof Response) return authorization;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const contentType = (ctx.request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("multipart/form-data")) {
    return json({
      error: "multipart_required",
      message: "Uploads must be sent as multipart/form-data with one or more `file` parts",
    }, 400, "no-store");
  }

  let form: FormData;
  try {
    form = await ctx.request.formData();
  } catch {
    return json({ error: "invalid_multipart_form" }, 400, "no-store");
  }

  const files = [...form.getAll("files"), ...form.getAll("file")].filter(
    (entry): entry is File => typeof entry === "object" && entry !== null && typeof (entry as File).arrayBuffer === "function",
  );
  if (!files.length) return json({ error: "file_required" }, 400, "no-store");
  if (files.length > MAX_FILES_PER_REQUEST) {
    return json({
      error: "too_many_files",
      message: `At most ${MAX_FILES_PER_REQUEST} files may be uploaded per request`,
    }, 400, "no-store");
  }

  const field = (name: string): string | null => {
    const value = form.get(name);
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const roomTypeId = field("roomTypeId");
  const replaceMediaId = field("replaceMediaId");
  const altText = field("altText");
  const caption = field("caption");
  const note = field("note");
  const revisionId = field("revisionId");
  const allowDuplicate = ["1", "true", "yes"].includes((field("allowDuplicate") || "").toLowerCase());
  const pendingImageId = field("pendingImageId");
  if (pendingImageId && (pendingImageId.length > PENDING_IMAGE_ID_MAX || /[\s/]/.test(pendingImageId))) {
    return json({ error: "invalid_pending_image_id" }, 400, "no-store");
  }
  if (!roomTypeId && !replaceMediaId) {
    return json({
      error: "target_required",
      message: "Supply roomTypeId for a new asset, or replaceMediaId to append a version to an existing asset",
    }, 400, "no-store");
  }

  // Resolve the Squarespace product entirely server-side: a client-supplied
  // productId is never read, so a pendingImageId can only ever be polled
  // against a product the authorized tenant/room maps to.
  const target = replaceMediaId
    ? await resolveReplaceTarget(db, authorization, scope, replaceMediaId, roomTypeId)
    : await resolveCreateTarget(db, authorization, scope, roomTypeId as string);
  if (target instanceof Response) return target;

  // COW-207: Resolve the tenant's storage_provider from app_settings before
  // any Squarespace API call. Reject unconfigured/unsupported providers
  // without contacting Squarespace.
  const storageProviderRow = await db.prepare(
    "SELECT value FROM app_settings WHERE tenant_id = ?1 AND setting_key = 'images.storage_provider'",
  ).bind(scope).first() as { value: string | null } | null;
  const storageProvider = storageProviderRow?.value
    ? storageProviderRow.value.trim()
    : null;

  const VALID_STORAGE_PROVIDERS = new Set(["squarespace", "cloudinary", "r2", "none"]);
  if (storageProvider !== null && !VALID_STORAGE_PROVIDERS.has(storageProvider)) {
    return json({
      error: "unsupported_storage_provider",
      message: `Tenant storage provider "${storageProvider}" is not supported.`,
    }, 400, "no-store");
  }

  // If the tenant has explicitly set storage_provider to "none", reject the upload
  // without making a Squarespace API call.
  if (storageProvider === "none") {
    return json({
      error: "storage_provider_none",
      message: "This tenant's image storage provider is set to \"none\". Uploads to Squarespace are not permitted. Configure images.storage_provider to \"squarespace\" or another supported provider.",
    }, 400, "no-store");
  }

  let client: SquarespaceClient;
  try {
    client = (deps.createClient ?? ((env: Env) => createSquarespaceClient(env)))(ctx.env);
  } catch (error) {
    if (error instanceof SquarespaceError && error.code === "not_configured") {
      return json({
        error: "squarespace_not_configured",
        message: "SQUARESPACE_API_KEY is not configured for this Worker. See docs/application/squarespace-image-uploads.md",
      }, 503, "no-store");
    }
    return json({ error: "squarespace_client_failed", message: error instanceof Error ? error.message : String(error) }, 500, "no-store");
  }

  const doSleep = deps.sleep ?? sleep;
  const pollBudgetMs = parsePollBudget(ctx.env);
  const phaseStart = Date.now();
  const pollDeadlineAt = phaseStart + pollBudgetMs;
  // One abort scope for the whole Squarespace phase (upload POST, polls,
  // product read) so the request cannot outlive its budget by much even when a
  // provider call stalls.
  const phaseController = new AbortController();
  const phaseTimer = setTimeout(
    () => phaseController.abort(),
    pollBudgetMs + PHASE_OVERHEAD_MS,
  );

  const results: Array<Record<string, unknown>> = [];
  const actor = authorization.email;
  const outcomeBase = {
    roomTypeId: target.roomTypeId,
    squarespaceProductId: target.squarespaceProductId,
  };

  try {
    for (const file of files) {
      const filename = file.name || `upload-${crypto.randomUUID()}`;
      const result: Record<string, unknown> = { filename, ...outcomeBase };
      let imageId: string | null = pendingImageId;
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        if (bytes.byteLength > MAX_FILE_BYTES) {
          results.push({ ...result, status: "failed", error: "file_size_exceeds_limit", message: `File exceeds the ${MAX_FILE_BYTES / 1024 / 1024}MB per-file limit` });
          continue;
        }
        const sniffedMime = sniffImageMime(bytes, file.type || "");
        if (!sniffedMime) {
          results.push({ ...result, status: "failed", error: "invalid_file_type", message: "Only JPEG, PNG and WebP images may be uploaded" });
          continue;
        }
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
        // If retrying with a pendingImageId, validate it against the stored binding
        // to ensure the same file content (sha256) is being registered.
        if (pendingImageId) {
          const binding = await db.prepare(
            "SELECT sha256, squarespace_product_id FROM squarespace_pending_images WHERE tenant_id = ?1 AND pending_image_id = ?2 AND datetime(expires_at) > datetime('now')"
          ).bind(scope, pendingImageId).first() as { sha256: string; squarespace_product_id: string } | null;
          if (!binding) {
            results.push({ ...result, status: "failed", error: "pending_image_expired", message: "Pending image ID expired or not found. Please re-upload the file." });
            continue;
          }
          if (binding.sha256 !== sha256) {
            results.push({ ...result, status: "failed", error: "pending_image_mismatch", message: "Pending image ID does not match the uploaded file content. Please re-upload the file." });
            continue;
          }
          if (binding.squarespace_product_id !== target.squarespaceProductId) {
            results.push({ ...result, status: "failed", error: "pending_image_product_mismatch", message: "Pending image ID belongs to a different product. Please re-upload the file." });
            continue;
          }
          // Binding valid; proceed to poll/register without re-upload
        }
        // sha256 dedupe runs before any provider call (and again on a
        // pendingImageId retry): a create-path hit returns the existing asset
        // and no Squarespace upload or duplicate registration happens. The
        // replace path skips dedupe: replacing an asset with content that also
        // exists on another asset is legitimate (shared binaries).
        if (!replaceMediaId && !allowDuplicate) {
          const metadataTable = await db.prepare(
            "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = 'media_assets_metadata'",
          ).first();
          const mdTable = metadataTable ? "media_assets_metadata" : "media_asset_metadata";
          const duplicate = await findDuplicateMedia(db, scope, mdTable, sha256, null, filename, target.locationId);
          if (duplicate) {
            if (duplicate.location_id) {
              const denial = await verifyLocationAuthorized(authorization, duplicate.location_id, db);
              if (denial) {
                results.push({ ...result, status: "failed", error: "duplicate_detected", message: "A matching media asset already exists in this tenant." });
                continue;
              }
            }
            results.push({
              ...result,
              status: "duplicate",
              message: "An identical image is already registered; select the existing asset or retry with allowDuplicate.",
              existingAsset: duplicateAssetPayload(duplicate),
            });
            continue;
          }
        }
        if (!imageId) {
          const uploaded = await client.uploadProductImage(
            target.squarespaceProductId,
            { bytes, filename, mimeType: sniffedMime },
            phaseController.signal,
          );
          imageId = uploaded.imageId;
        }
        // Persist the pending image binding immediately after receiving the
        // provider image ID. This ensures the binding exists before any
        // subsequent operation (polling, product read, registration) that might
        // fail transiently. If a transient error occurs, the retry will use the
        // existing binding instead of uploading a second binary.
        // Store expires_at in SQLite-native format: datetime('now', '+1 day')
        await db.prepare(
          "INSERT OR REPLACE INTO squarespace_pending_images (tenant_id, pending_image_id, sha256, squarespace_product_id, expires_at) VALUES (?1, ?2, ?3, ?4, datetime('now', '+1 day'))"
        ).bind(scope, imageId, sha256, target.squarespaceProductId).run();

        result.squarespaceImageId = imageId;

        const settled = await pollUntilSettled(
          client, target.squarespaceProductId, imageId, pollDeadlineAt, doSleep, phaseController.signal,
        );
        if (settled.state === "budget") {
          // Binding already persisted immediately after upload POST above.
          results.push({
            ...result,
            status: "processing",
            pendingImageId: imageId,
            message: "Squarespace is still processing the image. Retry the same file with this pendingImageId to finish registration; the upload itself is not repeated.",
          });
          continue;
        }
        if (settled.state === "error") {
          results.push({ ...result, status: "failed", error: "squarespace_image_error", message: settled.message });
          continue;
        }

        const image: SquarespaceProductImage = await client.fetchProductImage(
          target.squarespaceProductId, imageId, phaseController.signal,
        );

        const providerAudit = auditMetadataJson(
          target.squarespaceProductId, imageId, replaceMediaId ? "replaced" : "uploaded", target.mewsSku,
        );
        const aliasNote = `Squarespace image ${imageId} on product ${target.squarespaceProductId}`;

        if (replaceMediaId) {
          const latestRow = await db.prepare(
            "SELECT MAX(version) AS latest FROM media_versions WHERE media_asset_id = ?1",
          ).bind(replaceMediaId).first() as { latest: number | null } | null;
          const nextVersion = (latestRow?.latest ?? 0) + 1;
          const versionId = `${replaceMediaId}:v${nextVersion}`;
          await replaceMediaVersion(db, {
            tenantId: scope,
            mediaId: replaceMediaId,
            versionId,
            version: nextVersion,
            width: image.width,
            height: image.height,
            file: {
              sourceUrl: image.url,
              sourceAssetId: imageId,
              sha256,
              byteSize: bytes.byteLength,
              mimeType: sniffedMime,
            },
            revisionId: revisionId ?? undefined,
            actor,
            note: note || `Uploaded replacement image to Squarespace (${filename})`,
            metadataJson: providerAudit,
          });
          await linkProviderAliases(db, {
            tenantId: scope,
            mediaId: replaceMediaId,
            imageId,
            sourceUrl: image.url,
            actor,
            note: aliasNote,
          });
          results.push({
            ...result,
            status: "registered",
            mode: "replace",
            mediaAssetId: replaceMediaId,
            versionId,
            version: nextVersion,
            sourceUrl: image.url,
            width: image.width,
            height: image.height,
          });
        } else {
          const mediaId = `sqsp-${imageId}`;
          try {
            await createMediaAsset(db, {
              tenantId: scope,
              locationId: target.locationId,
              kind: "image",
              mediaId,
              versionId: `${mediaId}:v1`,
              version: 1,
              originalFilename: filename,
              width: image.width,
              height: image.height,
              altText,
              file: {
                sourceUrl: image.url,
                sourceAssetId: imageId,
                sha256,
                byteSize: bytes.byteLength,
                mimeType: sniffedMime,
              },
              checkDuplicate: !allowDuplicate,
              metadata: caption ? { caption } : undefined,
              revisionId: revisionId ?? undefined,
              actor,
              note: note || `Uploaded to Squarespace product ${target.squarespaceProductId}`,
              metadataJson: providerAudit,
            });
          } catch (error) {
            if (error instanceof MediaConflictError) {
              // Idempotent retry: the same provider image (or content) was
              // already registered. Surface the existing asset instead of a
              // second registration.
              const metadataTable = await db.prepare(
                "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = 'media_assets_metadata'",
              ).first();
              const mdTable = metadataTable ? "media_assets_metadata" : "media_asset_metadata";
              const duplicate = await findDuplicateMedia(db, scope, mdTable, sha256, image.url, null, null);
              results.push({
                ...result,
                status: "duplicate",
                message: "This image is already registered; returning the existing asset.",
                existingAsset: duplicate ? duplicateAssetPayload(duplicate) : null,
              });
              continue;
            }
            throw error;
          }
          await linkProviderAliases(db, {
            tenantId: scope,
            mediaId,
            imageId,
            sourceUrl: image.url,
            actor,
            note: aliasNote,
          });
          results.push({
            ...result,
            status: "registered",
            mode: "create",
            mediaAssetId: mediaId,
            versionId: `${mediaId}:v1`,
            version: 1,
            sourceUrl: image.url,
            width: image.width,
            height: image.height,
          });
        }
      } catch (error) {
        // Any failure after a provider image ID was accepted must return that ID
        // so the client resumes by polling rather than POSTing a second binary.
        // Pre-accept failures have imageId == null and carry no pendingImageId.
        const resume = imageId ? { pendingImageId: imageId } : {};
        if (error instanceof SquarespaceError) {
          results.push({ ...result, ...squarespaceFailure(error), status: "failed", ...resume });
          continue;
        }
        const message = error instanceof Error ? error.message : String(error);
        results.push({ ...result, status: "failed", error: "upload_failed", message, ...resume });
      }
    }
  } finally {
    clearTimeout(phaseTimer);
  }

  const summary = results.reduce<{ total: number; registered: number; duplicates: number; processing: number; failed: number }>(
    (acc, result) => {
      const status = String(result.status);
      if (status === "registered") acc.registered += 1;
      else if (status === "duplicate") acc.duplicates += 1;
      else if (status === "processing") acc.processing += 1;
      else acc.failed += 1;
      return acc;
    },
    { total: results.length, registered: 0, duplicates: 0, processing: 0, failed: 0 },
  );
  return json({ results, summary }, 200, "no-store");
}
