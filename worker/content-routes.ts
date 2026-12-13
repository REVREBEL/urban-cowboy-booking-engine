/** COW-32 HTTP handlers: snapshots, refresh/rollback, shadow parity. */

import type { Env } from "./mews/_lib.ts";
import {
  authorizePortfolioRequest,
  authorizePortfolioFilteredRequest,
  requestedProperty,
  requireAdmin,
} from "./auth.ts";
import {
  CONTENT_COLLECTIONS,
  buildSnapshot,
  dbForContent,
  isContentCollection,
  loadPublishedCollection,
  sha256Hex,
  type ContentCollection,
  type PublishedRecord,
} from "./content-provider.ts";
import {
  amenitySnapshotRevision,
  saveAmenitySnapshotBatch,
  getSnapshot,
  getSnapshotPointer,
  rollbackSnapshot,
  saveSnapshot,
} from "./published-snapshots.ts";
import { shadowCompareCollection, webflowParityItems, type WebflowLoader } from "./shadow-read.ts";
import { contentSource, jsonResponse, NO_STORE_HEADERS, snapshotHeaders } from "./content-source.ts";
import type { TenantScope } from "./d1.ts";

export type ContentCtx = {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
};

function scopeFor(request: Request, env: Env): TenantScope {
  return {
    tenantId: env.TENANT_ID?.trim() || "urban-cowboy",
    locationId: new URL(request.url).searchParams.get("location") || undefined,
  };
}

function error(status: number, code: string): Response {
  return jsonResponse({ error: code }, status, NO_STORE_HEADERS);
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

/** GET a pinned or current snapshot. Public only in d1 mode; otherwise admin. */
export async function snapshotGet(
  ctx: ContentCtx,
  collectionName: string,
  fallbackLoader: WebflowLoader = webflowParityItems,
): Promise<Response> {
  if (!isContentCollection(collectionName)) return error(404, "unknown_collection");
  const source = contentSource(ctx.env);
  if (source !== "d1") {
    const principal = await authorizePortfolioFilteredRequest(ctx.request, ctx.env, "viewer");
    if (principal instanceof Response) return principal;
  }
  const location = requestedProperty(ctx.request);
  if (location instanceof Response) return location;
  const scope = { ...scopeFor(ctx.request, ctx.env), locationId: location ?? undefined };
  const pinned = new URL(ctx.request.url).searchParams.get("version");

  // Historical pins are an admin/audit capability. In d1 mode the endpoint is
  // public, so a guest must never pin an older version: archived content stays
  // in the immutable historical snapshots, and a previously shared pin URL
  // would otherwise keep serving pre-archive content. Unpinned guest reads are
  // unaffected and always use the current pointer. Outside d1 mode the reader
  // is already authenticated above, so pins remain available there.
  if (source === "d1" && pinned && (await requireAdmin(ctx.request, ctx.env)) !== null) {
    return error(403, "pinned_read_forbidden");
  }

  // Authenticated reads (anything outside d1 mode) must never be publicly
  // cacheable: a shared edge cache could serve them without rechecking Access.
  const headersFor = (version: string): Record<string, string> => ({
    ...(source === "d1"
      ? snapshotHeaders(version, source)
      : { ...NO_STORE_HEADERS, ETag: `"${version}"`, "X-Content-Source": source }),
  });

  const fallback = async (): Promise<Response> => {
    try {
      const webflow = await fallbackLoader(ctx.env, collectionName);
      if (!webflow) return error(503, "snapshot_unavailable");
      const records: PublishedRecord[] = webflow.map((item) => ({
        id: item.id,
        collection: collectionName,
        payload: { slug: item.slug, name: item.name, published: item.published },
      }));
      const built = await buildSnapshot(collectionName, records);
      return jsonResponse(JSON.parse(built.payloadJson), 200, {
        ...headersFor(built.version),
        "X-Content-Fallback": "webflow",
      });
    } catch (err) {
      console.error("[snapshotGet] Webflow fallback failed", err);
      return error(503, "snapshot_unavailable");
    }
  };

  try {
    const db = dbForContent(ctx.env);
    const snapshot = await getSnapshot(db, scope, collectionName, pinned);
    if (!snapshot) {
      // An invalid pinned version keeps its 404: never silently substitute a
      // different version for an explicit pin. A missing *current* snapshot is
      // an eligible fallback (e.g. d1 flag enabled before the first refresh).
      if (pinned) return error(404, "version_not_found");
      return fallback();
    }
    return jsonResponse(JSON.parse(snapshot.payloadJson), 200, {
      ...headersFor(snapshot.version),
      ...(pinned ? { "X-Snapshot-Pinned": "true" } : {}),
    });
  } catch (err) {
    // Never break the guest flow on a snapshot read failure, but keep the
    // underlying error visible for diagnosis.
    console.error("[snapshotGet] D1 read failed, falling back to Webflow", err);
    return fallback();
  }
}

/** POST refresh: rebuild snapshots from current published D1 rows and repoint. */
export async function snapshotsRefresh(ctx: ContentCtx): Promise<Response> {
  const denied = await requireAdmin(ctx.request, ctx.env);
  if (denied) return denied;
  const principal = await authorizePortfolioRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  let requested: string | undefined;
  try {
    const body = await ctx.request.json() as { collection?: string };
    requested = body.collection;
  } catch { /* optional body */ }
  const collections = requested
    ? isContentCollection(requested) ? [requested] : []
    : CONTENT_COLLECTIONS;
  if (!collections.length) return error(400, "unknown_collection");

  const db = dbForContent(ctx.env);
  const scope = scopeFor(ctx.request, ctx.env);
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
  if (contentSource(ctx.env) === "shadow") {
    ctx.waitUntil(
      (async () => {
        for (const collection of refreshCollections) {
          await shadowCompareCollection(db, ctx.env, scope, collection, records[collection]);
        }
      })(),
    );
  }
  return jsonResponse({ source: contentSource(ctx.env), versions }, 200, NO_STORE_HEADERS);
}

/** POST rollback: repoint every requested collection to its previous version. */
export async function snapshotsRollback(ctx: ContentCtx): Promise<Response> {
  const denied = await requireAdmin(ctx.request, ctx.env);
  if (denied) return denied;
  const principal = await authorizePortfolioRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  let requested: string | undefined;
  try {
    const body = await ctx.request.json() as { collection?: string };
    requested = body.collection;
  } catch { /* optional body */ }
  const collections = requested
    ? isContentCollection(requested) ? [requested] : []
    : CONTENT_COLLECTIONS;
  if (!collections.length) return error(400, "unknown_collection");

  const db = dbForContent(ctx.env);
  const scope = scopeFor(ctx.request, ctx.env);
  const pointers: Record<string, string> = {};
  const skipped: string[] = [];
  for (const collection of collections) {
    const after = await rollbackSnapshot(db, scope, collection);
    if (after) pointers[collection] = after.currentVersion;
    else skipped.push(collection);
  }
  return jsonResponse({ pointers, skipped }, 200, NO_STORE_HEADERS);
}

/** GET shadow parity: Webflow ↔ D1 differences per collection (admin/no-store). */
export async function parityGet(ctx: ContentCtx): Promise<Response> {
  const denied = await requireAdmin(ctx.request, ctx.env);
  if (denied) return denied;
  const principal = await authorizePortfolioRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  const db = dbForContent(ctx.env);
  const scope = scopeFor(ctx.request, ctx.env);
  const requested = new URL(ctx.request.url).searchParams.get("collection");
  const collections: readonly ContentCollection[] = requested
    ? isContentCollection(requested) ? [requested] : []
    : CONTENT_COLLECTIONS;
  if (!collections.length) return error(400, "unknown_collection");

  const reports = [];
  for (const collection of collections) {
    const records = await loadPublishedCollection(db, scope, collection);
    const summary = await shadowCompareCollection(db, ctx.env, scope, collection, records);
    if (summary) reports.push(summary);
  }
  const pointerStatus: Record<string, string | null> = {};
  for (const report of reports) {
    const pointer = await getSnapshotPointer(db, scope, report.collection as ContentCollection);
    pointerStatus[report.collection] = pointer?.currentVersion ?? null;
  }
  return jsonResponse({ source: contentSource(ctx.env), reports, pointers: pointerStatus }, 200, NO_STORE_HEADERS);
}

/** Helper for pinning proof in tests and admin diagnostics. */
export async function sha256For(value: string): Promise<string> {
  return sha256Hex(value);
}
