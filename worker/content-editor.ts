/**
 * Editorial draft/publish API (COW-38).
 *
 * Saving a draft only writes a new content revision. Guest-facing published
 * snapshots change exclusively on publish/rollback, never on edit. Every
 * endpoint checks Cloudflare Access admin role and the configured tenant on
 * the server; the UI is not part of the authorization boundary.
 */
import type { Env } from "./mews/_lib.ts";
import { authorizeScopedRequest, requestedProperty, isPropertyAuthorized, verifyBuildingAuthorized, verifyLocationAuthorized, type Principal } from "./auth.ts";
import { buildSnapshot, loadPublishedCollection, type ContentCollection } from "./content-provider.ts";
import { getSnapshotPointer, saveSnapshot } from "./published-snapshots.ts";
import { parseSiteSettings, SITE_SETTINGS_KIND } from "../src/types/site-settings.ts";
import {
  AMENITY_CONTENT_KIND,
  ROOM_AMENITIES_KIND,
  ROOM_GALLERY_KIND,
  LOCATION_PROFILE_KIND,
  BUILDING_CONTENT_KIND,
  LOCATION_FEATURE_KIND,
  OUTLET_KIND,
  EVENT_KIND,
  locationFeaturePayloadSchema,
  locationProfilePayloadSchema,
  amenityContentPayloadSchema,
  archiveSchema,
  buildingContentPayloadSchema,
  createDraftSchema,
  contentItemMetadataSchema,
  discardSchema,
  editorialEntityLinkSchema,
  publishSchema,
  EDITOR_KIND_OWNER_COLUMN,
  rollbackSchema,
  roomAmenitiesPayloadSchema,
  roomGalleryPayloadSchema,
  saveDraftSchema,
  type EditorialEntityLinkInput,
} from "../src/types/editor-contracts.ts";
import {
  amenitySnapshotCollections,
  amenityWriteThrough,
  refreshAmenitySnapshots,
} from "./amenity-publication.ts";
import { gallerySnapshotCollections, galleryWriteThrough } from "./gallery-publication.ts";
import { assertOwnerInTenant, getEntityLink, linkContentItemToEntity, unlinkContentItemEntity } from "./d1.ts";
import { locationWriteThrough, locationSnapshotCollections, refreshLocationSnapshots } from "./location-publication.ts";
import { buildingWriteThrough, buildingSnapshotCollections, refreshBuildingSnapshots } from "./building-publication.ts";
import { outletWriteThrough } from "./outlet-publication.ts";
import { eventWriteThrough, eventSnapshotCollections, refreshEventSnapshots } from "./event-publication.ts";
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams, type ObservedGuardState } from "./editor-cas.ts";
import { locationFeatureSectionWriteThrough } from "./location-features.ts";
export type EditorCtx = { request: Request; env: Env; waitUntil: (promise: Promise<unknown>) => void };

/** Cloudflare D1 returns affected-row counts in `meta.changes`, not at top level. */
type BatchChange = { success: boolean; meta: { changes: number } };
export type Authorize = (request: Request, env: Env, role: "admin" | "viewer") => Promise<Principal | Response>;

const NO_STORE: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE });
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Zod strips __proto__ from record output, so check the raw JSON before parsing. */
function hasForbiddenKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenKeys);
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).some(
      ([key, child]) => FORBIDDEN_KEYS.has(key) || hasForbiddenKeys(child),
    );
  }
  return false;
}

/** COW-73/84: validate typed documents before they can be published. */
function typedPayloadError(kind: string, payload: unknown): string | null {
  try {
    if (kind === AMENITY_CONTENT_KIND) {
      return amenityContentPayloadSchema.safeParse(payload).success ? null : "invalid_amenity_content";
    }
    if (kind === ROOM_AMENITIES_KIND) {
      return roomAmenitiesPayloadSchema.safeParse(payload).success ? null : "invalid_room_amenities";
    }
    if (kind === ROOM_GALLERY_KIND) {
      return roomGalleryPayloadSchema.safeParse(payload).success ? null : "invalid_room_gallery";
    }
    if (kind === LOCATION_PROFILE_KIND) {
      return locationProfilePayloadSchema.safeParse(payload).success ? null : "invalid_location_profile";
    }
    if (kind === BUILDING_CONTENT_KIND) {
      return buildingContentPayloadSchema.safeParse(payload).success ? null : "invalid_building_content";
    }
    if (kind === LOCATION_FEATURE_KIND) {
      return locationFeaturePayloadSchema.safeParse(payload).success ? null : "invalid_location_feature";
    }
    return null;
  } catch {
    return "invalid_payload";
  }
}

/** Routes a typed document to its canonical write-through and snapshot sets.
 * COW-151: an optional success guard gates every write-through statement on the
 * publish/rollback commit point, so a lost compare-and-swap is a full no-op. */
function writeThroughFor(
  db: D1Database, tenantId: string, kind: string, targetId: string, payloadJson: string,
  guard?: ObservedGuardParams,
) {
  return kind === ROOM_GALLERY_KIND
    ? galleryWriteThrough(db, tenantId, targetId, payloadJson, guard)
    : kind === LOCATION_PROFILE_KIND
      ? locationWriteThrough(db, tenantId, targetId, payloadJson, guard)
      : kind === BUILDING_CONTENT_KIND
        ? buildingWriteThrough(db, tenantId, targetId, payloadJson, guard)
        : kind === LOCATION_FEATURE_KIND
          ? { statements: [] }
          : kind === OUTLET_KIND
            ? outletWriteThrough(db, tenantId, targetId, payloadJson, guard)
            : kind === EVENT_KIND
              ? eventWriteThrough(db, tenantId, targetId, payloadJson, guard)
              : amenityWriteThrough(db, tenantId, kind, targetId, payloadJson, guard);
}

/** Resolve the canonical write-through target id from the entity link, falling
 * back to the item slug when no link-based owner applies (e.g. kinds with no
 * canonical write-through). The entity-link owner column is the canonical id
 * used by the write-through helpers (amenity id, room type id). */
function writeThroughTargetId(kind: string, slug: string, link: EditorialEntityLinkInput | null): string {
  if (link) {
    const col = EDITOR_KIND_OWNER_COLUMN[kind];
    if (col && link[col as keyof EditorialEntityLinkInput]) {
      return link[col as keyof EditorialEntityLinkInput] as string;
    }
  }
  return slug;
}

/** Deactivation statements for canonical write-through data when an editor
 * item is archived, keyed by content kind. The canonical owner id comes from
 * the stored entity link (falling back to the slug).
 *
 * COW-151: every statement is gated on the item's COMMIT-TIME state — the
 * archived item exists, is already 'archived' (the batch's transition runs
 * first) and has a published pointer (current_revision_id is set only by
 * publish/rollback and survives archive). archiveEditorItem reads the item
 * before the batch runs, so a publish committing between the read and the
 * batch would otherwise activate canonical data that the read-time
 * `wasPublished` flag declared nonexistent — leaving an archived amenity
 * guest-visible. The gate is evaluated inside the batch, so that publish is
 * always deactivated. A never-published draft still cannot deactivate
 * canonical records owned by other content: its pointer stays NULL at gate
 * time. */
function archiveWriteThroughStatements(
  db: D1Database, kind: string, tenantId: string, canonicalId: string, itemId: string,
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  // ?1 canonical owner, ?2 tenant, ?3 the archived content item.
  const gate =
    "EXISTS (SELECT 1 FROM content_items ci WHERE ci.id = ?3 AND ci.tenant_id = ?2 " +
    "AND ci.status = 'archived' AND ci.current_revision_id IS NOT NULL)";
  if (kind === AMENITY_CONTENT_KIND) {
    // Deactivate the amenity so guest loaders (which filter active=1) exclude it.
    statements.push(
      db.prepare(
        "UPDATE amenities_features SET active = 0, updated_at = datetime('now') " +
        `WHERE id = ?1 AND tenant_id = ?2 AND ${gate}`,
      ).bind(canonicalId, tenantId, itemId),
    );
  } else if (kind === ROOM_AMENITIES_KIND) {
    // Exclude all amenity assignments for the archived room type.
    // room_type_amenities has no tenant column; the tenant check goes through
    // the owning room type (room_type_id is room_types' primary key).
    statements.push(
      db.prepare(
        "UPDATE room_type_amenities SET excluded = 1 " +
        "WHERE room_type_id = ?1 AND EXISTS (SELECT 1 FROM room_types rt " +
        "WHERE rt.id = room_type_id AND rt.tenant_id = ?2) AND " + gate,
      ).bind(canonicalId, tenantId, itemId),
    );
  } else if (kind === ROOM_GALLERY_KIND) {
    // Per-photo exclusion lives in media_placement_flags.excluded; media_placements
    // has no `excluded` column. The guest gallery query reads COALESCE(mf.excluded, 0),
    // so we upsert a flag row for every placement of the archived room type —
    // including placements that never had an explicit flag — to hide them all.
    statements.push(
      db.prepare(
        "INSERT INTO media_placement_flags (placement_id, tenant_id, excluded, updated_at) " +
        "SELECT p.id, p.tenant_id, 1, datetime('now') FROM media_placements p " +
        "WHERE p.tenant_id = ?2 AND p.target_table = 'room_types' AND p.target_id = ?1 " +
        "AND p.placement_type IN ('room_gallery','gallery') AND " + gate + " " +
        "ON CONFLICT (placement_id) DO UPDATE SET excluded = 1, updated_at = datetime('now')",
      ).bind(canonicalId, tenantId, itemId),
    );
  } else if (kind === LOCATION_PROFILE_KIND) {
    // Archive a location: upsert location_publications.status='archived' so
    // guest queries filter it out even if no sidecar row exists yet. The
    // canonical id is the location id.
    statements.push(
      db.prepare(
        "INSERT INTO location_publications (tenant_id, location_id, status, state_source, updated_at) " +
        "SELECT ?2, ?1, 'archived', 'editor', datetime('now') WHERE " + gate + " " +
        "ON CONFLICT (tenant_id, location_id) DO UPDATE SET status = 'archived', state_source = 'editor', updated_at = datetime('now')",
      ).bind(canonicalId, tenantId, itemId),
    );
  } else if (kind === BUILDING_CONTENT_KIND) {
    // Archive a building: set inline buildings.status='archived' so guest
    // queries filter it. The canonical id is the building id. (buildings has
    // no updated_at column.)
    statements.push(
      db.prepare(
        "UPDATE buildings SET status = 'archived' WHERE id = ?1 AND tenant_id = ?2 AND " + gate,
      ).bind(canonicalId, tenantId, itemId),
    );
  } else if (kind === OUTLET_KIND) {
    statements.push(
      db.prepare(
        "UPDATE outlets SET status = 'archived', updated_at = datetime('now') WHERE id = ?1 AND tenant_id = ?2 AND " + gate,
      ).bind(canonicalId, tenantId, itemId),
    );
  } else if (kind === EVENT_KIND) {
    statements.push(
      db.prepare(
        "UPDATE events SET status = 'archived', is_locked = CASE WHEN source IS NOT NULL THEN 1 ELSE is_locked END, updated_at = datetime('now') WHERE id = ?1 AND tenant_id = ?2 AND " + gate,
      ).bind(canonicalId, tenantId, itemId),
    );
  }
  return statements;
}

/** The full archive batch: the status transition (commit point — its change
 * count detects a concurrent archive), the audit insert, and the commit-time
 * gated canonical deactivation. Exported so the deterministic archive-race
 * regression can drive the exact production statements. */
export function archiveBatchStatements(
  db: D1Database,
  opts: {
    tenantId: string;
    itemId: string;
    kind: string;
    canonicalId: string;
    actor: string;
    auditMetadata: Record<string, unknown>;
  },
): D1PreparedStatement[] {
  return [
    db.prepare(
      "UPDATE content_items SET status = 'archived', updated_at = datetime('now') WHERE id = ?1 AND tenant_id = ?2 AND status != 'archived'",
    ).bind(opts.itemId, opts.tenantId),
    // This must immediately follow the status UPDATE: D1 batches execute
    // sequentially, so changes() identifies whether this request won the
    // transition. It permits a later archive after republishing while keeping
    // concurrent retries idempotent.
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) " +
      "SELECT ?1, ?2, ?3, 'content_archived', 'content_item', ?4, ?5 WHERE changes() = 1",
    ).bind(crypto.randomUUID(), opts.tenantId, opts.actor, opts.itemId, JSON.stringify(opts.auditMetadata)),
    ...archiveWriteThroughStatements(db, opts.kind, opts.tenantId, opts.canonicalId, opts.itemId),
  ];
}

function snapshotsFor(kind: string): ContentCollection[] {
  return [
    ...amenitySnapshotCollections(kind),
    ...gallerySnapshotCollections(kind),
    ...locationSnapshotCollections(kind),
    ...buildingSnapshotCollections(kind),
    ...eventSnapshotCollections(kind),
  ];
}

async function readBody<T>(request: Request, schema: { parse(value: unknown): T }): Promise<T | Response> {
  try {
    const raw = await request.json();
    if (hasForbiddenKeys(raw)) return json({ error: "invalid_input", detail: "forbidden payload key" }, 400);
    return schema.parse(raw);
  } catch (err) {
    return json({ error: "invalid_input", detail: err instanceof Error ? err.message : "invalid body" }, 400);
  }
}

/** Admin authentication without the portfolio-only restriction. Portfolio
 * admins (authorizedProperties "all") pass unchanged; restricted
 * (property-scoped) principals are admitted here and confined per item by
 * denyRestrictedKind + verifyEditorItemAuthorized. The COW-150 kinds
 * (location_profile, building_content) have proven property-level ownership,
 * so restricted principals may use the lifecycle for those kinds only —
 * every other kind remains portfolio-only. */
async function scopedAdmin(ctx: EditorCtx, authorize: Authorize): Promise<Principal | Response> {
  return authorize(ctx.request, ctx.env, "admin");
}

/** Restricted principals may only access COW-150 property-scoped kinds.
 * Returns a denial Response, or null when access may proceed to the
 * per-property grant check. */
function denyRestrictedKind(principal: Principal, kind: string): Response | null {
  if (principal.authorizedProperties === "all") return null;
  if (
    kind === LOCATION_PROFILE_KIND ||
    kind === BUILDING_CONTENT_KIND ||
    kind === LOCATION_FEATURE_KIND ||
    kind === OUTLET_KIND ||
    kind === EVENT_KIND
  ) return null;
  return json({ error: "forbidden" }, 403);
}

/** D1 rows stay snake_case internally; the editor API speaks camelCase. */
function toEditorItemSummary(row: any, workingRevisionId?: string | null) {
  return {
    id: row.id,
    kind: row.kind,
    slug: row.slug,
    groupName: row.group_name ?? null,
    portalName: row.portal_name ?? null,
    status: row.status,
    currentRevisionId: row.current_revision_id ?? null,
    workingRevisionId: workingRevisionId ?? null,
    updatedAt: row.updated_at,
  };
}

/** Working pointer for an item; legacy rows fall back to the published pointer. */
async function workingRevisionId(
  db: D1Database,
  tenantId: string,
  item: any,
): Promise<string | null> {
  const row = await db.prepare(
    "SELECT working_revision_id FROM content_item_pointers WHERE tenant_id = ?1 AND content_item_id = ?2",
  ).bind(tenantId, item.id).first() as { working_revision_id: string | null } | null;
  return row?.working_revision_id ?? item.current_revision_id ?? null;
}

async function ownedItem(db: D1Database, id: string, tenantId: string): Promise<any | null> {
  return await db.prepare(
    "SELECT id, tenant_id, location_id, kind, slug, group_name, portal_name, status, current_revision_id, created_at, updated_at FROM content_items WHERE id = ?1 AND tenant_id = ?2",
  ).bind(id, tenantId).first() ?? null;
}

/** Property authorization for one editor item. Building editor items may be
 * unscoped at the content_items level (location_id NULL) while their entity
 * link names the owning building, so those are authorized through the
 * building's location. An explicit item property scope, when present, is
 * still enforced in addition. */
async function verifyEditorItemAuthorized(
  principal: Principal,
  item: any,
  db: D1Database,
): Promise<Response | null> {
  const kindDenial = denyRestrictedKind(principal, item.kind);
  if (kindDenial) return kindDenial;

  if (item.kind === BUILDING_CONTENT_KIND) {
    const link = await getEntityLink(db, principal.tenantId, item.id);
    if (link?.buildingId) {
      const buildingDenial = await verifyBuildingAuthorized(principal, link.buildingId, db);
      if (buildingDenial) return buildingDenial;
      if (!item.location_id) return null;
    }
  }

  if (item.kind === LOCATION_PROFILE_KIND) {
    // The entity link names the owning location this item writes through to.
    // An item scope that disagrees with the link must never authorize the
    // write; with no explicit item scope, the link's location governs.
    const link = await getEntityLink(db, principal.tenantId, item.id);
    if (link?.locationId) {
      if (item.location_id && item.location_id !== link.locationId) {
        return json({ error: "forbidden" }, 403);
      }
      return verifyLocationAuthorized(principal, link.locationId, db);
    }
  }

  if (item.kind === OUTLET_KIND) {
    const link = await getEntityLink(db, principal.tenantId, item.id);
    if (link?.outletId) {
      const outlet = (await db.prepare(
        "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, link.outletId).first()) as { location_id: string | null } | null;
      if (outlet?.location_id) {
        if (item.location_id && item.location_id !== outlet.location_id) {
          return json({ error: "forbidden" }, 403);
        }
        return verifyLocationAuthorized(principal, outlet.location_id, db);
      }
    }
  }

  if (item.kind === EVENT_KIND) {
    const link = await getEntityLink(db, principal.tenantId, item.id);
    if (link?.eventId) {
      const event = (await db.prepare(
        "SELECT location_id FROM events WHERE tenant_id = ?1 AND id = ?2",
      ).bind(principal.tenantId, link.eventId).first()) as { location_id: string | null } | null;
      if (event?.location_id) {
        if (item.location_id && item.location_id !== event.location_id) {
          return json({ error: "forbidden" }, 403);
        }
        return verifyLocationAuthorized(principal, event.location_id, db);
      }
    }
  }

  return verifyLocationAuthorized(principal, item.location_id, db);
}

async function refreshPublishedSnapshot(
  db: D1Database,
  env: Env,
  tenantId: string,
  locationId: string | null,
): Promise<boolean> {
  try {
    const scopes = locationId
      ? [{ tenantId }, { tenantId, locationId }]
      : [{ tenantId }];
    for (const scope of scopes) {
      // A snapshot_pointer_conflict means a concurrent refresh won the CAS
      // after this build loaded its source. Rebuild against the latest source
      // and retry so the refresh ultimately installs current data (e.g. the
      // archived item stays out) instead of reporting success on a stale build.
      let installed = false;
      for (let attempt = 0; attempt < 3 && !installed; attempt += 1) {
        try {
          // Observe the pointer BEFORE loading source: if a concurrent
          // archive/publish commits first, the CAS fails and we rebuild
          // against the newest source instead of overwriting it.
          const expected = (await getSnapshotPointer(db, scope, "contentItems"))?.currentVersion ?? null;
          const records = await loadPublishedCollection(db, scope, "contentItems");
          await saveSnapshot(db, scope, "contentItems", await buildSnapshot("contentItems", records), expected);
          installed = true;
        } catch (err) {
          if (!(err instanceof Error) || err.message !== "snapshot_pointer_conflict") throw err;
        }
      }
      if (!installed) return false;
    }
    return true;
  } catch (err) {
    console.error("[contentEditor] published snapshot refresh failed", err);
    return false;
  }
}

export async function listEditorItems(
  ctx: EditorCtx,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(ctx.request.url);
  const locationParam = requestedProperty(ctx.request);
  if (locationParam instanceof Response) return locationParam;
  const propertyDenial = await verifyLocationAuthorized(principal, locationParam, db);
  if (propertyDenial) return propertyDenial;

  let query = "SELECT ci.id, ci.kind, ci.slug, ci.group_name, ci.portal_name, ci.status, ci.current_revision_id, ci.updated_at, p.working_revision_id FROM content_items ci LEFT JOIN content_item_pointers p ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id WHERE ci.tenant_id = ?1 AND (ci.location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=ci.location_id AND l.tenant_id=ci.tenant_id))";
  const params: unknown[] = [(principal as Principal).tenantId];
  if (locationParam && locationParam !== "all") {
    query += " AND ci.location_id = ?2";
    params.push(locationParam);
  }
  // Restricted property principals may only enumerate the kinds their
  // authorization covers; denyRestrictedKind is applied to create and
  // per-item handlers, so the list must apply the same boundary.
  if ((principal as Principal).authorizedProperties !== "all") {
    query += " AND ci.kind IN ('location_profile','building_content','location_feature')";
  }
  query += " ORDER BY ci.group_name COLLATE NOCASE, ci.portal_name COLLATE NOCASE, ci.updated_at DESC, ci.id";
  const result = await db.prepare(query).bind(...params).all();
  return json({ items: (result.results ?? []).map((row: any) => toEditorItemSummary(row, row.working_revision_id)) });
}

/** Update Wordsmith grouping/display metadata without creating a content revision. */
export async function updateEditorItemMetadata(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, contentItemMetadataSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const previous = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!previous) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, previous, db)) {
    return json({ error: "forbidden" }, 403);
  }
  await db.prepare(
    "UPDATE content_items SET group_name = ?1, portal_name = ?2, updated_at = datetime('now') WHERE id = ?3 AND tenant_id = ?4",
  ).bind(input.groupName, input.portalName, id, (principal as Principal).tenantId).run();
  const updated = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!updated) return json({ error: "not_found" }, 404);
  const workingId = await workingRevisionId(db, (principal as Principal).tenantId, updated);
  return json({ item: toEditorItemSummary(updated, workingId) });
}

export async function getEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, item, db)) {
    return json({ error: "forbidden" }, 403);
  }

  const revisions = await db.prepare(
    "SELECT id, revision, payload_json, published_at, created_by, created_at FROM content_revisions WHERE content_item_id = ?1 ORDER BY revision",
  ).bind(id).all();
  const working = await workingRevisionId(db, (principal as Principal).tenantId, item);
  const revisionsList = (revisions.results ?? []) as any[];
  const requested = new URL(ctx.request.url).searchParams.get("revisionId");
  let revision: any;
  if (requested) {
    revision = revisionsList.find((r) => r.id === requested);
    if (!revision) return json({ error: "revision_not_found" }, 404);
  } else {
    revision = revisionsList.find((r) => r.id === working);
  }
  return json({
    item: toEditorItemSummary(item, working),
    revisions: revisionsList.map((r) => ({
      id: r.id, revision: r.revision, publishedAt: r.published_at,
      createdBy: r.created_by, createdAt: r.created_at,
    })),
    // Preview: an explicit revision's payload, never implicitly published.
    preview: revision ? JSON.parse(revision.payload_json) : null,
  });
}

export async function createEditorDraft(
  ctx: EditorCtx,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, createDraftSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const createKindDenial = denyRestrictedKind(principal as Principal, input.kind);
  if (createKindDenial) return createKindDenial;

  // A caller-supplied location must belong to the authorized tenant: the FK
  // alone only proves the row exists somewhere.
  if (input.locationId) {
    if (!isPropertyAuthorized(principal, input.locationId)) {
      return json({ error: "forbidden" }, 403);
    }
    const location = await db.prepare(
      "SELECT id FROM locations WHERE id = ?1 AND tenant_id = ?2",
    ).bind(input.locationId, (principal as Principal).tenantId).first();
    if (!location) return json({ error: "invalid_location" }, 400);
  } else if (
    principal.authorizedProperties !== "all"
    && input.kind !== LOCATION_PROFILE_KIND
    && input.kind !== BUILDING_CONTENT_KIND
  ) {
    // Restricted property users cannot create global unassigned content items.
    // COW-150 scoped kinds derive their item scope from the entity link below
    // and are grant-checked there.
    return json({ error: "forbidden" }, 403);
  }

  // Pre-check for a readable conflict; the UNIQUE constraint remains the
  // final authority if two creates race.
  if (input.kind === SITE_SETTINGS_KIND && !parseSiteSettings(input.payload)) {
    return json({ error: "invalid_site_settings" }, 400);
  }
  const amenityError = typedPayloadError(input.kind, input.payload);
  if (amenityError) return json({ error: amenityError }, 400);
  // COW-150: the entity owner's location IS the item's property scope. It is
  // derived from the link when the caller omits locationId, and an explicit
  // locationId that disagrees with the owner is rejected — a draft can never
  // be listed under one property while writing through to another.
  let derivedLocationId: string | null = null;
  if (input.kind === LOCATION_FEATURE_KIND) {
    if (!input.locationId || await verifyLocationAuthorized(principal as Principal, input.locationId, db)) {
      return json({ error: "forbidden" }, 403);
    }
    derivedLocationId = input.locationId;
  }
  if (input.entityLink) {
    const ownerError = await assertOwnerInTenant(db, (principal as Principal).tenantId, input.entityLink);
    if (ownerError) return json({ error: ownerError }, 400);
    // The populated owner column must match the content kind's canonical owner.
    const expected = EDITOR_KIND_OWNER_COLUMN[input.kind];
    if (expected) {
      const populated = Object.entries(input.entityLink).find(([, v]) => v != null && v !== "");
      if (!populated || populated[0] !== expected) {
        return json({ error: "kind_owner_mismatch" }, 400);
      }
    }
    if (input.kind === LOCATION_PROFILE_KIND && input.entityLink.locationId) {
      if (input.locationId && input.locationId !== input.entityLink.locationId) {
        return json({ error: "location_scope_mismatch" }, 400);
      }
      if (await verifyLocationAuthorized(principal as Principal, input.entityLink.locationId, db)) {
        return json({ error: "forbidden" }, 403);
      }
      derivedLocationId = input.entityLink.locationId;
    }
    // Building editor items are property-scoped through their building: the
    // building must exist in this tenant and its location must be authorized.
    if (input.kind === BUILDING_CONTENT_KIND && input.entityLink.buildingId) {
      if (await verifyBuildingAuthorized(principal as Principal, input.entityLink.buildingId, db)) {
        return json({ error: "forbidden" }, 403);
      }
      const building = await db.prepare(
        "SELECT location_id FROM buildings WHERE id = ?1 AND tenant_id = ?2",
      ).bind(input.entityLink.buildingId, (principal as Principal).tenantId).first() as { location_id: string | null } | null;
      const buildingLocationId = building?.location_id ?? null;
      if (input.locationId && buildingLocationId !== input.locationId) {
        return json({ error: "location_scope_mismatch" }, 400);
      }
      derivedLocationId = buildingLocationId;
    }
  }
  const itemLocationId = derivedLocationId ?? input.locationId ?? null;
  const duplicate = await db.prepare(
    "SELECT id FROM content_items WHERE tenant_id = ?1 AND kind = ?2 AND slug = ?3 AND location_id IS ?4",
  ).bind((principal as Principal).tenantId, input.kind, input.slug, itemLocationId).first();
  if (duplicate) return json({ error: "slug_conflict" }, 409);

  const id = crypto.randomUUID();
  const revisionId = `${id}-r1`;
  const actor = (principal as Principal).email || (principal as Principal).sub || "unknown";
  const statements: D1PreparedStatement[] = [
    db.prepare(
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, group_name, portal_name, status, current_revision_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'draft', NULL)",
    ).bind(id, (principal as Principal).tenantId, itemLocationId, input.kind, input.slug, input.groupName ?? null, input.portalName ?? null),
    db.prepare(
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by) VALUES (?1, ?2, 1, ?3, ?4)",
    ).bind(revisionId, id, JSON.stringify(input.payload), actor),
    db.prepare(
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES (?1, ?2, ?3)",
    ).bind((principal as Principal).tenantId, id, revisionId),
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, 'draft_created', 'content_item', ?4, ?5)",
    ).bind(crypto.randomUUID(), (principal as Principal).tenantId, actor, id, JSON.stringify({ kind: input.kind, slug: input.slug, revisionId })),
  ];
  // COW-149: bind the draft to its concrete owning entity in the same batch so
  // an item never exists without its structured owner (or with a partial one).
  if (input.entityLink) {
    statements.push(
      db.prepare(
        `INSERT INTO editorial_entity_links
           (tenant_id, content_item_id, kind, group_location_id, location_id,
            building_id, room_type_id, room_type_group_id, amenity_id,
            policy_definition_id, rate_id, extra_id, outlet_id,
            event_id, upgrade_id, icon_id, rate_theme_id, setting_id, copy_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                 ?15, ?16, ?17, ?18, ?19)`,
      ).bind(
        (principal as Principal).tenantId, id, input.kind,
        input.entityLink.groupLocationId ?? null,
        input.entityLink.locationId ?? null,
        input.entityLink.buildingId ?? null,
        input.entityLink.roomTypeId ?? null,
        input.entityLink.roomTypeGroupId ?? null,
        input.entityLink.amenityId ?? null,
        input.entityLink.policyDefinitionId ?? null,
        input.entityLink.rateId ?? null,
        input.entityLink.extraId ?? null,
        input.entityLink.outletId ?? null,
        input.entityLink.eventId ?? null,
        input.entityLink.upgradeId ?? null,
        input.entityLink.iconId ?? null,
        input.entityLink.rateThemeId ?? null,
        input.entityLink.settingId ?? null,
        input.entityLink.copyId ?? null,
      ),
    );
  }
  try {
  await db.batch(statements);
  } catch (err) {
    if (/UNIQUE constraint failed/i.test(String(err))) return json({ error: "slug_conflict" }, 409);
    throw err;
  }
  return json({ id, revisionId, status: "draft" }, 201);
}

export async function saveEditorDraft(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, saveDraftSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, item, db)) {
    return json({ error: "forbidden" }, 403);
  }
  if (item.kind === SITE_SETTINGS_KIND && !parseSiteSettings(input.payload)) {
    return json({ error: "invalid_site_settings" }, 400);
  }
  const amenityError = typedPayloadError(item.kind, input.payload);
  if (amenityError) return json({ error: amenityError }, 400);
  const working = await workingRevisionId(db, (principal as Principal).tenantId, item);
  // Seeded items were created before migration 0006, so their pointer row may
  // be missing. Seed it from the published pointer before the guarded batch.
  await db.prepare(
    "INSERT OR IGNORE INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) SELECT tenant_id, id, current_revision_id FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND current_revision_id IS NOT NULL",
  ).bind(id, (principal as Principal).tenantId).run();
  if (working !== input.expectedRevisionId) {
    return json({ error: "edit_conflict", workingRevisionId: working }, 409);
  }

  const last = await db.prepare(
    "SELECT MAX(revision) AS n FROM content_revisions WHERE content_item_id = ?1",
  ).bind(id).first() as { n: number | null } | null;
  const next = (last?.n ?? 0) + 1;
  const revisionId = `${id}-r${next}`;
  const actor = (principal as Principal).email || (principal as Principal).sub || "unknown";

  // One atomic batch: every write is guarded by the same working-pointer
  // predicate. Two stale saves cannot both win; the loser's writes are no-ops
  // and it receives a deterministic 409 rather than a unique-key 500.
  const guard =
    "SELECT 1 FROM content_item_pointers WHERE tenant_id = ?6 AND content_item_id = ?2 AND working_revision_id = ?7";
  const results = await db.batch([
    db.prepare(
      `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by) SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (${guard})`,
    ).bind(revisionId, id, next, JSON.stringify(input.payload), actor, (principal as Principal).tenantId, input.expectedRevisionId),
    // Audit must run before the pointer moves: its guard checks the old pointer.
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) SELECT ?1, ?2, ?3, 'draft_saved', 'content_item', ?4, ?5 WHERE EXISTS (SELECT 1 FROM content_item_pointers WHERE tenant_id = ?6 AND content_item_id = ?4 AND working_revision_id = ?7)",
    ).bind(crypto.randomUUID(), (principal as Principal).tenantId, actor, id, JSON.stringify({ revisionId, basedOn: input.expectedRevisionId }), (principal as Principal).tenantId, input.expectedRevisionId),
    db.prepare(
      "UPDATE content_item_pointers SET working_revision_id = ?1, updated_at = datetime('now') WHERE tenant_id = ?2 AND content_item_id = ?3 AND working_revision_id = ?4",
    ).bind(revisionId, (principal as Principal).tenantId, id, input.expectedRevisionId),
  ]);
  if ((results[2] as BatchChange).meta.changes !== 1) {
    return json({ error: "edit_conflict", workingRevisionId: working }, 409);
  }
  // Deliberately no status change and no snapshot refresh: the public view,
  // including content_items.current_revision_id, is untouched.
  return json({ id, revisionId, status: item.status, snapshotRefreshed: false });
}

/** COW-151: the state observed immediately before a publish/rollback batch.
 * `current` is the published revision pointer; `working` is the draft pointer
 * (falling back to `current` for legacy items, mirroring workingRevisionId());
 * `status` closes the archive race: archiveEditorItem deactivates canonical
 * data without moving either pointer, so the status must be part of the same
 * observed state. */
export type EditorPointers = { current: string | null; working: string | null; status: string };

/** Read the observed commit state for one item. */
export async function observeEditorPointers(
  db: D1Database, tenantId: string, itemId: string,
): Promise<EditorPointers> {
  const row = await db.prepare(
    `SELECT ci.current_revision_id, ci.status, p.working_revision_id
       FROM content_items ci
       LEFT JOIN content_item_pointers p
         ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id
      WHERE ci.id = ?1 AND ci.tenant_id = ?2`,
  ).bind(itemId, tenantId).first() as
    | { current_revision_id: string | null; status: string; working_revision_id: string | null }
    | null;
  if (!row) return { current: null, working: null, status: "draft" };
  return {
    current: row.current_revision_id ?? null,
    working: row.working_revision_id ?? row.current_revision_id ?? null,
    status: row.status,
  };
}

/** Seed a pointer row for legacy items so the CAS guard has a row to compare
 * against (the same seeding rule saveEditorDraft uses). */
async function seedEditorPointer(
  db: D1Database, tenantId: string, itemId: string,
): Promise<void> {
  await db.prepare(
    "INSERT OR IGNORE INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) SELECT tenant_id, id, current_revision_id FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND current_revision_id IS NOT NULL",
  ).bind(itemId, tenantId).run();
}

/**
 * COW-151: the single atomic compare-and-swap commit shared by publish and
 * rollback (review requirement: no partial writes on a lost race).
 *
 * Ordering matters. Statements 1-3 (audit, revision stamp, canonical
 * write-through) carry the SAME full observed-state guard — the published and
 * working revision pointers still equal the values observed immediately
 * before the batch — and none of them mutates either pointer column. The
 * commit point (statement before last) moves the working pointer under that
 * same full guard; its change count is the verdict. Only after it may the
 * published-pointer update run, because it mutates current_revision_id; it
 * gates on the commit point's result (working == revisionId) instead, which
 * makes it a no-op when the race was lost and idempotent in the narrow case
 * where a concurrent operation committed the same revision.
 *
 * When a concurrent draft save, publish or rollback moved a pointer between
 * observation and this batch, every observed guard is false: the batch
 * commits nothing at all and this returns false; the caller returns a
 * deterministic 409 without a snapshot refresh.
 */
export async function commitEditorRevision(
  db: D1Database,
  opts: {
    tenantId: string;
    itemId: string;
    actor: string;
    revisionId: string;
    action: "content_published" | "content_rolled_back";
    auditMetadata: Record<string, unknown>;
    observed: EditorPointers;
    writeThrough: D1PreparedStatement[];
  },
): Promise<boolean> {
  const { tenantId, itemId, actor, revisionId, action, auditMetadata, observed, writeThrough } = opts;
  // The shared observed quintuple binds after each statement's own parameters.
  const guardBinds = observedGuardBinds([
    tenantId, itemId, observed.current, observed.working, observed.status,
  ]);
  // Commit point binds: ?1 tenant, ?2 item, ?3 observed current,
  // ?4 observed working, ?5 observed status, ?6 the revision being committed.
  const commitGuard =
    "EXISTS (SELECT 1 FROM content_items ci " +
    "LEFT JOIN content_item_pointers p ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id " +
    "WHERE ci.id = ?2 AND ci.tenant_id = ?1 AND ci.current_revision_id IS ?3 " +
    "AND p.working_revision_id IS ?4 AND ci.status = ?5)";
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
       SELECT ?1, ?2, ?3, ?4, 'content_item', ?5, ?6 WHERE ${observedGuardClause(6)}`,
    ).bind(
      crypto.randomUUID(), tenantId, actor, action, itemId, JSON.stringify(auditMetadata),
      ...guardBinds,
    ),
    db.prepare(
      `UPDATE content_revisions SET published_at = datetime('now') WHERE id = ?1 AND ${observedGuardClause(1)}`,
    ).bind(revisionId, ...guardBinds),
    ...writeThrough,
    // Commit point: moves the working pointer only while the full observed
    // state still holds. Zero changes means a concurrent operation won.
    db.prepare(
      `INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id)
       SELECT ?1, ?2, ?6 WHERE ${commitGuard}
       ON CONFLICT (tenant_id, content_item_id) DO UPDATE SET
         working_revision_id = excluded.working_revision_id, updated_at = datetime('now')`,
    ).bind(tenantId, itemId, observed.current, observed.working, observed.status, revisionId),
    // Published-pointer update last: it mutates current_revision_id and
    // status, so it gates on the commit point's result (working == revisionId)
    // AND on the observed status — a concurrent archive leaves the pointers
    // untouched but must not be resurrected by a stale commit.
    db.prepare(
      `UPDATE content_items SET status = 'published', current_revision_id = ?1, updated_at = datetime('now')
       WHERE id = ?2 AND tenant_id = ?3
         AND EXISTS (SELECT 1 FROM content_item_pointers
                     WHERE tenant_id = ?3 AND content_item_id = ?2 AND working_revision_id = ?1)
         AND status = ?4`,
    ).bind(revisionId, itemId, tenantId, observed.status),
  ];
  const commitIndex = statements.length - 2;
  const results = await db.batch(statements);
  return (results[commitIndex] as BatchChange).meta.changes === 1;
}

/**
 * Publish a location profile, its active feature revisions, and the feature
 * section membership in one D1 transaction. Every statement before the final
 * pointer updates is guarded by the observed state of every item in the bundle;
 * one stale editor therefore makes the entire bundle a no-op.
 */
export async function publishLocationBundle(
  ctx: EditorCtx,
  locationId: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let raw: unknown;
  try { raw = await ctx.request.json(); }
  catch { return json({ error: "invalid_json" }, 400); }
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const parentItemId = typeof body.parentItemId === "string" ? body.parentItemId : "";
  const rawFeatureIds = Array.isArray(body.featureItemIds) ? body.featureItemIds : null;
  if (!parentItemId || !rawFeatureIds || rawFeatureIds.length > 3 || rawFeatureIds.some((id) => typeof id !== "string" || !id)) {
    return json({ error: "invalid_location_publish_bundle" }, 400);
  }
  const featureItemIds = rawFeatureIds as string[];
  if (new Set(featureItemIds).size !== featureItemIds.length || featureItemIds.includes(parentItemId)) {
    return json({ error: "invalid_location_publish_bundle" }, 400);
  }

  const tenantId = (principal as Principal).tenantId;
  const parent = await ownedItem(db, parentItemId, tenantId);
  if (!parent || parent.kind !== LOCATION_PROFILE_KIND || parent.location_id !== locationId) {
    return json({ error: "location_profile_not_found" }, 404);
  }
  const parentDenial = await verifyEditorItemAuthorized(principal as Principal, parent, db);
  if (parentDenial) return parentDenial;
  const parentLink = await getEntityLink(db, tenantId, parentItemId);
  if (parentLink?.locationId !== locationId) return json({ error: "location_profile_owner_mismatch" }, 409);

  const features: any[] = [];
  for (const featureId of featureItemIds) {
    const feature = await ownedItem(db, featureId, tenantId);
    if (!feature || feature.kind !== LOCATION_FEATURE_KIND || feature.location_id !== locationId) {
      return json({ error: "feature_item_property_mismatch" }, 403);
    }
    const denied = await verifyEditorItemAuthorized(principal as Principal, feature, db);
    if (denied) return denied;
    features.push(feature);
  }

  const items = [parent, ...features];
  const observedStates: ObservedGuardState[] = [];
  const revisions: Array<{ item: any; revisionId: string; payloadJson: string; observed: Awaited<ReturnType<typeof observeEditorPointers>> }> = [];
  for (const item of items) {
    await seedEditorPointer(db, tenantId, item.id);
    const observed = await observeEditorPointers(db, tenantId, item.id);
    if (!observed.working) return json({ error: "no_revision_to_publish", itemId: item.id }, 409);
    const revision = await db.prepare(
      "SELECT id, payload_json FROM content_revisions WHERE id = ?1 AND content_item_id = ?2",
    ).bind(observed.working, item.id).first() as { id: string; payload_json: string } | null;
    if (!revision) return json({ error: "revision_not_found", itemId: item.id }, 404);
    let payload: unknown;
    try { payload = JSON.parse(revision.payload_json); }
    catch { return json({ error: "invalid_payload", itemId: item.id }, 400); }
    const payloadError = typedPayloadError(item.kind, payload);
    if (payloadError) return json({ error: payloadError, itemId: item.id }, 400);
    observedStates.push([tenantId, item.id, observed.current, observed.working, observed.status]);
    revisions.push({ item, revisionId: revision.id, payloadJson: revision.payload_json, observed });
  }

  const bundleGuard: ObservedGuardParams = { all: observedStates };
  const parentRevision = revisions[0];
  const writeThrough = await writeThroughFor(
    db, tenantId, LOCATION_PROFILE_KIND, locationId, parentRevision.payloadJson, bundleGuard,
  );
  if ("error" in writeThrough) return json({ error: writeThrough.error }, writeThrough.status);

  const membership = await locationFeatureSectionWriteThrough(
    db, tenantId, locationId, featureItemIds, bundleGuard,
  );
  if ("error" in membership) return json({ error: membership.error }, membership.status);

  const actor = (principal as Principal).email || (principal as Principal).sub || "unknown";
  const statements: D1PreparedStatement[] = [];
  for (const revision of revisions) {
    statements.push(db.prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
       SELECT ?1, ?2, ?3, 'content_published', 'content_item', ?4, ?5
       WHERE ${observedGuardClause(5, bundleGuard)}`,
    ).bind(
      crypto.randomUUID(), tenantId, actor, revision.item.id,
      JSON.stringify({ revisionId: revision.revisionId, bundle: parentItemId }),
      ...observedGuardBinds(bundleGuard),
    ));
    statements.push(db.prepare(
      `UPDATE content_revisions SET published_at = datetime('now')
       WHERE id = ?1 AND content_item_id = ?2 AND ${observedGuardClause(2, bundleGuard)}`,
    ).bind(revision.revisionId, revision.item.id, ...observedGuardBinds(bundleGuard)));
  }
  statements.push(...writeThrough.statements, ...membership.statements);

  const pointerCase = revisions.map((_, index) => `WHEN ?${index * 2 + 1} THEN ?${index * 2 + 2}`).join(" ");
  const pointerValues = revisions.flatMap((revision) => [revision.item.id, revision.revisionId]);
  const pointerTenantIndex = pointerValues.length + 1;
  const pointerIdsStart = pointerTenantIndex + 1;
  const pointerIds = revisions.map((_, index) => `?${pointerIdsStart + index}`).join(", ");
  const pointerBaseCount = pointerIdsStart + revisions.length - 1;
  const pointerUpdate = db.prepare(
    `UPDATE content_item_pointers
        SET working_revision_id = CASE content_item_id ${pointerCase} ELSE working_revision_id END,
            updated_at = datetime('now')
      WHERE tenant_id = ?${pointerTenantIndex}
        AND content_item_id IN (${pointerIds})
        AND ${observedGuardClause(pointerBaseCount, bundleGuard)}`,
  ).bind(...pointerValues, tenantId, ...revisions.map((revision) => revision.item.id), ...observedGuardBinds(bundleGuard));
  const pointerUpdateIndex = statements.length;
  statements.push(pointerUpdate);

  const contentCase = revisions.map((_, index) => `WHEN ?${index * 2 + 1} THEN ?${index * 2 + 2}`).join(" ");
  const contentValues = revisions.flatMap((revision) => [revision.item.id, revision.revisionId]);
  const contentTenantIndex = contentValues.length + 1;
  const contentIdsStart = contentTenantIndex + 1;
  const contentIds = revisions.map((_, index) => `?${contentIdsStart + index}`).join(", ");
  const contentBaseCount = contentIdsStart + revisions.length - 1;
  const publishedChecks = revisions.map((_, index) => {
    const offset = contentBaseCount + index * 5;
    return `EXISTS (SELECT 1 FROM content_items ci JOIN content_item_pointers p
      ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id
      WHERE ci.id = ?${offset + 1} AND ci.tenant_id = ?${offset + 2}
        AND ci.current_revision_id IS ?${offset + 3} AND ci.status = ?${offset + 4}
        AND p.working_revision_id IS ?${offset + 5})`;
  }).join(" AND ");
  const publishedStateBinds = revisions.flatMap((revision) => [
    revision.item.id, tenantId, revision.observed.current, revision.observed.status, revision.revisionId,
  ]);
  const contentUpdate = db.prepare(
    `UPDATE content_items
        SET current_revision_id = CASE id ${contentCase} ELSE current_revision_id END,
            status = 'published', updated_at = datetime('now')
      WHERE tenant_id = ?${contentTenantIndex} AND id IN (${contentIds})
        AND EXISTS (SELECT 1 WHERE ${publishedChecks})`,
  ).bind(...contentValues, tenantId, ...revisions.map((revision) => revision.item.id), ...publishedStateBinds);
  const contentUpdateIndex = statements.length;
  statements.push(contentUpdate);

  const results = await db.batch(statements);
  if ((results[pointerUpdateIndex] as BatchChange).meta.changes !== revisions.length ||
      (results[contentUpdateIndex] as BatchChange).meta.changes !== revisions.length) {
    return json({ error: "publish_conflict" }, 409);
  }

  const snapshotRefreshed = await refreshPublishedSnapshot(db, ctx.env, tenantId, locationId);
  const locationSnapshotRefreshed = await refreshLocationSnapshots(db, tenantId, ["locations"]);
  return json({
    id: parentItemId,
    revisionId: parentRevision.revisionId,
    status: "published",
    featureItemIds,
    snapshotRefreshed,
    locationSnapshotRefreshed,
  });
}

export async function publishEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, publishSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, item, db)) {
    return json({ error: "forbidden" }, 403);
  }
  // Observe the working pointer once: it is both the default publish target
  // and one of the CAS values the batch asserts on.
  const observedWorking = await workingRevisionId(db, (principal as Principal).tenantId, item);
  // With no explicit revision, publish the current draft (working pointer),
  // not the already-published pointer. An item with neither has nothing to publish.
  let revisionId: string;
  if (input.revisionId) {
    revisionId = input.revisionId;
  } else {
    if (!observedWorking) return json({ error: "no_revision_to_publish" }, 409);
    revisionId = observedWorking;
  }
  const revision = await db.prepare(
    "SELECT id, payload_json FROM content_revisions WHERE id = ?1 AND content_item_id = ?2",
  ).bind(revisionId, id).first() as { id: string; payload_json: string } | null;
  if (!revision) return json({ error: "revision_not_found" }, 404);
  let payload: unknown;
  try { payload = JSON.parse(revision.payload_json); }
  catch { return json({ error: "invalid_payload" }, 400); }
  if (item.kind === SITE_SETTINGS_KIND && !parseSiteSettings(payload)) {
    return json({ error: "invalid_site_settings" }, 400);
  }
  const amenityError = typedPayloadError(item.kind, payload);
  if (amenityError) return json({ error: amenityError }, 400);
  // Publish the canonical owner recorded in the entity link, not the slug, so a
  // draft linked to a different amenity/room than its slug writes to the right entity.
  const link = await getEntityLink(db, (principal as Principal).tenantId, id);
  const targetId = writeThroughTargetId(item.kind, item.slug, link ?? null);
  // COW-151 CAS: seed legacy pointer rows, observe the exact pointer state this
  // commit relies on, and gate the write-through on the commit point. A
  // concurrent draft save/publish/rollback between observation and the batch
  // turns the batch into no-ops; the loser gets a deterministic 409.
  await seedEditorPointer(db, (principal as Principal).tenantId, id);
  const observed = await observeEditorPointers(db, (principal as Principal).tenantId, id);
  const writeThrough = await writeThroughFor(
    db, (principal as Principal).tenantId, item.kind, targetId, revision.payload_json,
    [(principal as Principal).tenantId, id, observed.current, observed.working, observed.status],
  );
  if ("error" in writeThrough) return json({ error: writeThrough.error }, writeThrough.status);

  const actor = (principal as Principal).email || (principal as Principal).sub || "unknown";
  let committed: boolean;
  try {
    committed = await commitEditorRevision(db, {
      tenantId: (principal as Principal).tenantId,
      itemId: id,
      actor,
      revisionId,
      action: "content_published",
      auditMetadata: { revisionId },
      observed,
      writeThrough: writeThrough.statements,
    });
  } catch (cause) {
    if (/amenity_not_available_for_room/.test(String(cause))) return json({error:"amenity_not_available_for_room"},409);
    throw cause;
  }
  if (!committed) {
    return json({ error: "publish_conflict", pointers: observed }, 409);
  }
  const refreshed = await refreshPublishedSnapshot(db!, ctx.env, (principal as Principal).tenantId, item.location_id);
  const amenityRefreshed = await refreshAmenitySnapshots(
    db, (principal as Principal).tenantId, snapshotsFor(item.kind),
  );
  return json({
    id, revisionId, status: "published",
    snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
  });
}

export async function rollbackEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, rollbackSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, item, db)) {
    return json({ error: "forbidden" }, 403);
  }
  const revision = await db.prepare(
    "SELECT id, payload_json FROM content_revisions WHERE id = ?1 AND content_item_id = ?2",
  ).bind(input.revisionId, id).first() as { id: string; payload_json: string } | null;
  if (!revision) return json({ error: "revision_not_found" }, 404);
  const link = await getEntityLink(db, (principal as Principal).tenantId, id);
  const targetId = writeThroughTargetId(item.kind, item.slug, link ?? null);
  // COW-151 CAS: a stale rollback must not overwrite a newer publish or another
  // rollback. Observe the pointers now and gate the whole batch — including the
  // canonical write-through — on that state still holding at commit time.
  await seedEditorPointer(db, (principal as Principal).tenantId, id);
  const observed = await observeEditorPointers(db, (principal as Principal).tenantId, id);
  const writeThrough = await writeThroughFor(
    db, (principal as Principal).tenantId, item.kind, targetId, revision.payload_json,
    [(principal as Principal).tenantId, id, observed.current, observed.working, observed.status],
  );
  if ("error" in writeThrough) return json({ error: writeThrough.error }, writeThrough.status);

  const actor = (principal as Principal).email || (principal as Principal).sub || "unknown";
  let committed: boolean;
  try {
    committed = await commitEditorRevision(db, {
      tenantId: (principal as Principal).tenantId,
      itemId: id,
      actor,
      revisionId: input.revisionId,
      action: "content_rolled_back",
      auditMetadata: { fromRevisionId: item.current_revision_id, toRevisionId: input.revisionId },
      observed,
      writeThrough: writeThrough.statements,
    });
  } catch (cause) {
    if (/amenity_not_available_for_room/.test(String(cause))) return json({error:"amenity_not_available_for_room"},409);
    throw cause;
  }
  if (!committed) {
    return json({ error: "rollback_conflict", pointers: observed }, 409);
  }
  const refreshed = await refreshPublishedSnapshot(db!, ctx.env, (principal as Principal).tenantId, item.location_id);
  const amenityRefreshed = await refreshAmenitySnapshots(
    db, (principal as Principal).tenantId, snapshotsFor(item.kind),
  );
  return json({
    id, revisionId: input.revisionId, status: "published",
    snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
  });
}

/** Discard an unpublished draft: revisions/pointer/link/item are removed in one
 * atomic, draft-guarded batch. If a concurrent publish wins, the guard makes the
 * deletes no-ops and we return a conflict. Audit history is preserved. */
export async function discardEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, (principal as Principal).tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, item, db)) {
    return json({ error: "forbidden" }, 403);
  }
  const actor = (principal as Principal).email || (principal as Principal).sub || "unknown";
  const guard = "SELECT 1 FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND status = 'draft'";
  const results = await db.batch([
    db.prepare(`DELETE FROM content_revisions WHERE content_item_id = ?1 AND EXISTS (${guard})`).bind(id, (principal as Principal).tenantId),
    db.prepare(`DELETE FROM content_item_pointers WHERE content_item_id = ?1 AND tenant_id = ?2 AND EXISTS (${guard})`).bind(id, (principal as Principal).tenantId),
    db.prepare(`DELETE FROM editorial_entity_links WHERE content_item_id = ?1 AND tenant_id = ?2 AND EXISTS (${guard})`).bind(id, (principal as Principal).tenantId),
    // Audit before item delete: the guard must still see the draft row.
    db.prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
       SELECT ?1, ?2, ?3, 'draft_discarded', 'content_item', ?4, ?5
       WHERE EXISTS (SELECT 1 FROM content_items WHERE id = ?4 AND tenant_id = ?2 AND status = 'draft')`,
    ).bind(crypto.randomUUID(), (principal as Principal).tenantId, actor, id, JSON.stringify({ kind: item.kind, slug: item.slug })),
    db.prepare(`DELETE FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND status = 'draft'`).bind(id, (principal as Principal).tenantId),
  ]);
  // The item delete is the commit point: 0 means a concurrent publish/archive won.
  if ((results[4] as BatchChange).meta.changes !== 1) {
    const current = await ownedItem(db, id, (principal as Principal).tenantId);
    if (!current) return json({ error: "not_found" }, 404);
    return json({ error: "discard_conflict", status: current.status }, 409);
  }
  return json({ id, status: "discarded" }, 200);
}

/** Archive a content item so it is no longer guest-visible. Idempotent when
 * already archived; the entity link is retained so the item can be restored.
 *
 * Archiving deactivates the canonical write-through data so the archived item
 * drops out of guest-facing snapshots. The status transition and audit insert
 * commit in the same atomic D1 batch so they are never partially applied. If
 * the required snapshot refresh fails, the request fails with a non-2xx
 * response so a stale snapshot cannot keep serving archived content. */
export async function archiveEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await scopedAdmin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyEditorItemAuthorized(principal, item, db)) {
    return json({ error: "forbidden" }, 403);
  }
  const link = await getEntityLink(db, principal.tenantId, id);
  const canonicalId = writeThroughTargetId(item.kind, item.slug, link ?? null);
  // COW-151: deactivation is no longer precomputed from a read-time pointer.
  // Every canonical statement carries the commit-time gate (item archived +
  // published pointer), so a publish committing between this read and the
  // batch cannot slip past deactivation. Archiving a never-published draft
  // still cannot deactivate canonical records owned by other content: their
  // pointer stays NULL at gate time. current_revision_id is set only by
  // publish/rollback and survives archive, so the already-archived recovery
  // path keeps the same distinction.
  const deactivation = archiveWriteThroughStatements(db, item.kind, principal.tenantId, canonicalId, id);

  if (item.status === "archived") {
    // Idempotent recovery: a previous archive may have committed but failed to
    // deactivate canonical data or refresh snapshots; retry both so the
    // archived item cannot remain public. The gate skips deactivation when a
    // restore-publish has since committed (status no longer 'archived').
    await db.batch(deactivation);
    const refreshed = await refreshPublishedSnapshot(db!, ctx.env, principal.tenantId, item.location_id);
    const amenityRefreshed = await refreshAmenitySnapshots(db!, principal.tenantId, snapshotsFor(item.kind));
    if (!refreshed || !amenityRefreshed) {
      return json({ id, status: "archived", error: "snapshot_refresh_failed" }, 500);
    }
    return json({ id, status: "archived", snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed }, 200);
  }
  const actor = principal.email || principal.sub || "unknown";
  // The status transition, canonical deactivation, and audit insert commit in
  // one atomic D1 batch so they are never partially applied.
  const results = await db.batch(archiveBatchStatements(db, {
    tenantId: principal.tenantId,
    itemId: id,
    kind: item.kind,
    canonicalId,
    actor,
    auditMetadata: { kind: item.kind, slug: item.slug, fromStatus: item.status },
  }));
  // The status update is the commit point: 0 means a concurrent request already
  // archived it; recover idempotently by deactivating + refreshing snapshots.
  if ((results[0] as BatchChange).meta.changes !== 1) {
    await db.batch(deactivation);
    const refreshed = await refreshPublishedSnapshot(db!, ctx.env, principal.tenantId, item.location_id);
    const amenityRefreshed = await refreshAmenitySnapshots(db!, principal.tenantId, snapshotsFor(item.kind));
    if (!refreshed || !amenityRefreshed) {
      return json({ id, status: "archived", error: "snapshot_refresh_failed" }, 500);
    }
    return json({
      id, status: "archived",
      snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
    }, 200);
  }
  // A previously-published item must drop out of public snapshots when archived.
  const refreshed = await refreshPublishedSnapshot(db!, ctx.env, principal.tenantId, item.location_id);
  const amenityRefreshed = await refreshAmenitySnapshots(db!, principal.tenantId, snapshotsFor(item.kind));
  if (!refreshed || !amenityRefreshed) {
    return json({ id, status: "archived", error: "snapshot_refresh_failed" }, 500);
  }
  return json({
    id, status: "archived",
    snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
  });
}

