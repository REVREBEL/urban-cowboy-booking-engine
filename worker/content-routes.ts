/** D1 snapshot HTTP handlers: reads, refresh/rollback and stored parity reports. */

import type { Env } from "./mews/_lib.ts";
import {
  authorizePortfolioRequest,
  authorizeScopedRequest,
  requestedProperty,
  verifyLocationAuthorized,
} from "./auth.ts";
import {
  CONTENT_COLLECTIONS,
  buildSnapshot,
  dbForContent,
  isContentCollection,
  sha256Hex,
  type ContentCollection,
  type PublishedRecord,
  loadPublishedCollection,
} from "./content-provider.ts";
import {
  amenitySnapshotRevision,
  saveAmenitySnapshotBatch,
  getSnapshot,
  getSnapshotPointer,
  rollbackSnapshot,
  saveSnapshot,
  latestParityReport,
} from "./published-snapshots.ts";
import { contentSource, jsonResponse, NO_STORE_HEADERS, snapshotHeaders } from "./content-source.ts";
import type { TenantScope } from "./d1.ts";

export type ContentCtx = {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
};

function scopeFor(request: Request, env: Env, authorizedTenantId?: string): TenantScope {
  const requestedLocation = requestedProperty(request);
  return {
    tenantId: authorizedTenantId?.trim() || env.TENANT_ID?.trim() || "urban-cowboy",
    locationId: requestedLocation instanceof Response ? undefined : requestedLocation ?? undefined,
  };
}

function error(status: number, code: string): Response {
  return jsonResponse({ error: code }, status, NO_STORE_HEADERS);
}

async function collectionFromBody(request: Request): Promise<string | undefined | Response> {
  const raw = await request.text();
  if (!raw.trim()) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return error(400, "invalid_body");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return error(400, "invalid_body");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => key !== "collection")) return error(400, "invalid_body");
  if (
    body.collection !== undefined &&
    (typeof body.collection !== "string" || !body.collection.trim() || body.collection !== body.collection.trim())
  ) return error(400, "invalid_body");
  return body.collection as string | undefined;
}

async function loadAll(
  db: D1Database,
  env: Env,
  scope: TenantScope,
  collections: readonly ContentCollection[],
): Promise<Record<string, PublishedRecord[]>> {
  const out: Record<string, PublishedRecord[]> = {};
  for (const collection of collections) {
    out[collection] = await loadPublishedCollection(db, scope, collection);
  }
  return out;
}

/** GET a pinned or current D1 snapshot. */
export async function snapshotGet(
  ctx: ContentCtx,
  collectionName: string,
): Promise<Response> {
  if (!isContentCollection(collectionName)) return error(404, "unknown_collection");
  const source = contentSource(ctx.env);
  const location = requestedProperty(ctx.request);
  if (location instanceof Response) return location;
  const scope = { ...scopeFor(ctx.request, ctx.env), locationId: location ?? undefined };
  const pinned = new URL(ctx.request.url).searchParams.get("version");

  // Historical pins are an admin/audit capability. Property-scoped admins may
  // only read pins for locations explicitly granted to their principal.
  if (pinned) {
    const principal = await authorizeScopedRequest(ctx.request, ctx.env, "admin");
    if (principal instanceof Response) return error(403, "pinned_read_forbidden");
    if (location === null) {
      if (principal.authorizedProperties !== "all") return error(403, "pinned_read_forbidden");
    } else {
      if (!ctx.env.DB) return error(503, "snapshot_unavailable");
      const denied = await verifyLocationAuthorized(principal, location, ctx.env.DB);
      if (denied) return error(403, "pinned_read_forbidden");
    }
  }

  const headersFor = (version: string): Record<string, string> => ({
    ...snapshotHeaders(version, source),
  });

  try {
    const db = dbForContent(ctx.env);
    const snapshot = await getSnapshot(db, scope, collectionName, pinned);
    if (!snapshot) {
      // An invalid pinned version keeps its 404: never silently substitute a
      // different version for an explicit pin. A missing *current* snapshot is
      if (pinned) return error(404, "version_not_found");
      return error(503, "snapshot_unavailable");
    }
    return jsonResponse(JSON.parse(snapshot.payloadJson), 200, {
      ...headersFor(snapshot.version),
      ...(pinned ? { "X-Snapshot-Pinned": "true" } : {}),
    });
  } catch (err) {
    console.error("[snapshotGet] D1 read failed", err);
    return error(503, "snapshot_unavailable");
  }
}

/** POST refresh: rebuild snapshots from current published D1 rows and repoint. */
export async function snapshotsRefresh(ctx: ContentCtx): Promise<Response> {
  const principal = await authorizePortfolioRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  const requested = await collectionFromBody(ctx.request);
  if (requested instanceof Response) return requested;
  const collections = requested
    ? isContentCollection(requested) ? [requested] : []
    : CONTENT_COLLECTIONS;
  if (!collections.length) return error(400, "unknown_collection");

  if (!ctx.env.DB) return error(503, "d1_not_configured");
  try {
  const db = dbForContent(ctx.env);
  const scope = scopeFor(ctx.request, ctx.env, principal.tenantId);
  const amenityCollections = ["amenities", "roomAmenities"] as const;
  const hasAmenities = collections.some(collection => amenityCollections.some(name => name === collection));
  const refreshCollections = hasAmenities ? [...new Set([...collections, ...amenityCollections])] : collections;
  const revision = hasAmenities ? await amenitySnapshotRevision(db) : null;
  // Observe pointers BEFORE loading source so a concurrent archive/publish
  // cannot be overwritten by this refresh's stale payload (CAS conflict -> 409).
  const expected = new Map<ContentCollection, string | null>();
  for (const collection of refreshCollections) {
    expected.set(collection, (await getSnapshotPointer(db, scope, collection))?.currentVersion ?? null);
  }
  const records = await loadAll(db, ctx.env, scope, refreshCollections);
  const versions: Record<string, string> = {};
  if (revision !== null) {
    const entries = await Promise.all(amenityCollections.map(async collection => ({collection, built: await buildSnapshot(collection, records[collection])})));
    try { await saveAmenitySnapshotBatch(db, scope, revision, entries, expected); }
    catch (cause) { console.error("[snapshotsRefresh] amenity batch rejected", cause); return error(409, "amenity_snapshot_refresh_conflict"); }
    for (const {collection, built} of entries) versions[collection] = built.version;
  }
  for (const collection of refreshCollections) {
    if (amenityCollections.some(name => name === collection)) continue;
    const built = await buildSnapshot(collection, records[collection]);
    try {
      await saveSnapshot(db, scope, collection, built, expected.get(collection) ?? null);
    } catch (cause) {
      console.error("[snapshotsRefresh] snapshot save rejected", cause);
      return error(409, "snapshot_refresh_conflict");
    }
    versions[collection] = built.version;
  }
  return jsonResponse({ source: contentSource(ctx.env), versions }, 200, NO_STORE_HEADERS);
  } catch (cause) {
    console.error("[snapshotsRefresh] D1 operation failed", cause);
    return error(503, "snapshot_refresh_failed");
  }
}

/** POST rollback: repoint every requested collection to its previous version. */
export async function snapshotsRollback(ctx: ContentCtx): Promise<Response> {
  const principal = await authorizePortfolioRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  const requested = await collectionFromBody(ctx.request);
  if (requested instanceof Response) return requested;
  const collections = requested
    ? isContentCollection(requested) ? [requested] : []
    : CONTENT_COLLECTIONS;
  if (!collections.length) return error(400, "unknown_collection");

  if (!ctx.env.DB) return error(503, "d1_not_configured");
  try {
  const db = dbForContent(ctx.env);
  const scope = scopeFor(ctx.request, ctx.env, principal.tenantId);
  const pointers: Record<string, string> = {};
  const skipped: string[] = [];
  for (const collection of collections) {
    const after = await rollbackSnapshot(db, scope, collection);
    if (after) pointers[collection] = after.currentVersion;
    else skipped.push(collection);
  }
  return jsonResponse({ pointers, skipped }, 200, NO_STORE_HEADERS);
  } catch (cause) {
    console.error("[snapshotsRollback] D1 operation failed", cause);
    return error(503, "snapshot_rollback_failed");
  }
}

/** GET stored parity reports; no upstream provider is contacted. */
export async function parityGet(ctx: ContentCtx): Promise<Response> {
  const principal = await authorizePortfolioRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  if (!ctx.env.DB) return error(503, "d1_not_configured");
  try {
  const db = dbForContent(ctx.env);
  const scope = scopeFor(ctx.request, ctx.env, principal.tenantId);
  const requested = new URL(ctx.request.url).searchParams.get("collection");
  const collections: readonly ContentCollection[] = requested
    ? isContentCollection(requested) ? [requested] : []
    : CONTENT_COLLECTIONS;
  if (!collections.length) return error(400, "unknown_collection");

  const reports = [];
  const pointerStatus: Record<string, string | null> = {};
  for (const collection of collections) {
    const report = await latestParityReport(db, scope, collection);
    const pointer = await getSnapshotPointer(db, scope, collection);
    if (report) reports.push(report.summary);
    pointerStatus[collection] = pointer?.currentVersion ?? null;
  }
  return jsonResponse({ source: contentSource(ctx.env), reports, pointers: pointerStatus }, 200, NO_STORE_HEADERS);
  } catch (cause) {
    console.error("[parityGet] D1 operation failed", cause);
    return error(503, "d1_read_failed");
  }
}

/** Helper for pinning proof in tests and admin diagnostics. */
export async function sha256For(value: string): Promise<string> {
  return sha256Hex(value);
}
