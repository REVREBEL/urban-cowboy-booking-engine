/**
 * Editorial draft/publish API (COW-38).
 *
 * Saving a draft only writes a new content revision. Guest-facing published
 * snapshots change exclusively on publish/rollback, never on edit. Every
 * endpoint checks Cloudflare Access admin role and the configured tenant on
 * the server; the UI is not part of the authorization boundary.
 */
import type { Env } from "./mews/_lib.ts";
import { authorizePortfolioRequest, authorizePortfolioFilteredRequest, requestedProperty, isPropertyAuthorized, verifyLocationAuthorized, type Principal } from "./auth.ts";
import { buildSnapshot, loadPublishedCollection, type ContentCollection } from "./content-provider.ts";
import { saveSnapshot } from "./published-snapshots.ts";
import { parseSiteSettings, SITE_SETTINGS_KIND } from "../src/types/site-settings.ts";
import {
  AMENITY_CONTENT_KIND,
  ROOM_AMENITIES_KIND,
  ROOM_GALLERY_KIND,
  amenityContentPayloadSchema,
  archiveSchema,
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
import { getEntityLink, linkContentItemToEntity, unlinkContentItemEntity } from "./d1.ts";

type OwnerRef = {
  table: string;
  idColumn: string;
  tenantColumn: string;
  value: string;
  // Composite room-type-group owner: room_type_groups is keyed by
  // (tenant_id, location_id, id), so the group owner also carries location_id.
  locationColumn?: string;
  locationValue?: string;
};
/** Resolve the single concrete owner unit from a validated link input. */
function ownerRef(link: EditorialEntityLinkInput): OwnerRef | null {
  // Composite room-type-group owner: room_type_groups is keyed by
  // (tenant_id, location_id, id). Both group_location_id and room_type_group_id
  // must be present together.
  if (link.roomTypeGroupId) {
    if (!link.groupLocationId) return null;
    return {
      table: "room_type_groups",
      idColumn: "id",
      tenantColumn: "tenant_id",
      value: link.roomTypeGroupId,
      locationColumn: "location_id",
      locationValue: link.groupLocationId,
    };
  }
  // group_location_id without room_type_group_id is not a valid owner.
  if (link.groupLocationId) return null;

  const entries: Array<[keyof EditorialEntityLinkInput, string, string]> = [
    ["locationId", "locations", "id"],
    ["buildingId", "buildings", "id"],
    ["roomTypeId", "room_types", "id"],
    ["amenityId", "amenities_features", "id"],
    ["policyDefinitionId", "policies", "id"],
    ["rateId", "rates", "id"],
    ["extraId", "extras", "id"],
    ["outletId", "outlets", "id"],
    ["eventId", "events", "id"],
    ["upgradeId", "upgrades", "id"],
    ["iconId", "icons", "id"],
    ["rateThemeId", "rate_card_themes", "id"],
    ["settingId", "app_settings", "id"],
    ["copyId", "app_copy", "id"],
  ];
  for (const [key, table, idColumn] of entries) {
    const value = link[key];
    if (value) return { table, idColumn, tenantColumn: "tenant_id", value: value as string };
  }
  return null;
}

/** Ensure the referenced owner exists and belongs to the same tenant. */
async function assertOwnerInTenant(
  db: D1Database, tenantId: string, link: EditorialEntityLinkInput,
): Promise<string | null> {
  const ref = ownerRef(link);
  if (!ref) return "invalid_entity_owner";
  if (ref.locationColumn) {
    const row = await db.prepare(
      `SELECT 1 AS ok FROM ${ref.table} WHERE ${ref.idColumn} = ?1 AND ${ref.locationColumn} = ?2 AND ${ref.tenantColumn} = ?3`,
    ).bind(ref.value, ref.locationValue, tenantId).first();
    return row ? null : "entity_owner_not_found";
  }
  const row = await db.prepare(
    `SELECT 1 AS ok FROM ${ref.table} WHERE ${ref.idColumn} = ?1 AND ${ref.tenantColumn} = ?2`,
  ).bind(ref.value, tenantId).first();
  return row ? null : "entity_owner_not_found";
}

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
    return null;
  } catch {
    return "invalid_payload";
  }
}

/** Routes a typed document to its canonical write-through and snapshot sets. */
function writeThroughFor(
  db: D1Database, tenantId: string, kind: string, targetId: string, payloadJson: string,
) {
  return kind === ROOM_GALLERY_KIND
    ? galleryWriteThrough(db, tenantId, targetId, payloadJson)
    : amenityWriteThrough(db, tenantId, kind, targetId, payloadJson);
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

function snapshotsFor(kind: string): ContentCollection[] {
  return [...amenitySnapshotCollections(kind), ...gallerySnapshotCollections(kind)];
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

async function admin(ctx: EditorCtx, authorize: Authorize): Promise<Principal | Response> {
  const result = await authorize(ctx.request, ctx.env, "admin");
  return result instanceof Response || result.authorizedProperties === "all" ? result : json({error:"forbidden"},403);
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
      const records = await loadPublishedCollection(db, scope, "contentItems");
      await saveSnapshot(db, scope, "contentItems", await buildSnapshot("contentItems", records));
    }
    return true;
  } catch (err) {
    console.error("[contentEditor] published snapshot refresh failed", err);
    return false;
  }
}

export async function listEditorItems(
  ctx: EditorCtx,
  authorize: Authorize = authorizePortfolioFilteredRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const url = new URL(ctx.request.url);
  const locationParam = requestedProperty(ctx.request);
  if (locationParam instanceof Response) return locationParam;
  const propertyDenial = await verifyLocationAuthorized(principal, locationParam, db);
  if (propertyDenial) return propertyDenial;

  let query = "SELECT ci.id, ci.kind, ci.slug, ci.group_name, ci.portal_name, ci.status, ci.current_revision_id, ci.updated_at, p.working_revision_id FROM content_items ci LEFT JOIN content_item_pointers p ON p.tenant_id = ci.tenant_id AND p.content_item_id = ci.id WHERE ci.tenant_id = ?1 AND (ci.location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=ci.location_id AND l.tenant_id=ci.tenant_id))";
  const params: unknown[] = [principal.tenantId];
  if (locationParam && locationParam !== "all") {
    query += " AND ci.location_id = ?2";
    params.push(locationParam);
  }
  query += " ORDER BY ci.group_name COLLATE NOCASE, ci.portal_name COLLATE NOCASE, ci.updated_at DESC, ci.id";
  const result = await db.prepare(query).bind(...params).all();
  return json({ items: (result.results ?? []).map((row: any) => toEditorItemSummary(row, row.working_revision_id)) });
}

/** Update Wordsmith grouping/display metadata without creating a content revision. */
export async function updateEditorItemMetadata(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, contentItemMetadataSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const previous = await ownedItem(db, id, principal.tenantId);
  if (!previous) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, previous.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }
  await db.prepare(
    "UPDATE content_items SET group_name = ?1, portal_name = ?2, updated_at = datetime('now') WHERE id = ?3 AND tenant_id = ?4",
  ).bind(input.groupName, input.portalName, id, principal.tenantId).run();
  const updated = await ownedItem(db, id, principal.tenantId);
  if (!updated) return json({ error: "not_found" }, 404);
  const workingId = await workingRevisionId(db, principal.tenantId, updated);
  return json({ item: toEditorItemSummary(updated, workingId) });
}

export async function getEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, item.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }

  const revisions = await db.prepare(
    "SELECT id, revision, payload_json, published_at, created_by, created_at FROM content_revisions WHERE content_item_id = ?1 ORDER BY revision",
  ).bind(id).all();
  const working = await workingRevisionId(db, principal.tenantId, item);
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
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, createDraftSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  // A caller-supplied location must belong to the authorized tenant: the FK
  // alone only proves the row exists somewhere.
  if (input.locationId) {
    if (!isPropertyAuthorized(principal, input.locationId)) {
      return json({ error: "forbidden" }, 403);
    }
    const location = await db.prepare(
      "SELECT id FROM locations WHERE id = ?1 AND tenant_id = ?2",
    ).bind(input.locationId, principal.tenantId).first();
    if (!location) return json({ error: "invalid_location" }, 400);
  } else if (
    principal.authorizedProperties !== "all"
  ) {
    // Restricted property users cannot create global unassigned content items
    return json({ error: "forbidden" }, 403);
  }

  // Pre-check for a readable conflict; the UNIQUE constraint remains the
  // final authority if two creates race.
  if (input.kind === SITE_SETTINGS_KIND && !parseSiteSettings(input.payload)) {
    return json({ error: "invalid_site_settings" }, 400);
  }
  const amenityError = typedPayloadError(input.kind, input.payload);
  if (amenityError) return json({ error: amenityError }, 400);
  if (input.entityLink) {
    const ownerError = await assertOwnerInTenant(db, principal.tenantId, input.entityLink);
    if (ownerError) return json({ error: ownerError }, 400);
    // The populated owner column must match the content kind's canonical owner.
    const expected = EDITOR_KIND_OWNER_COLUMN[input.kind];
    if (expected) {
      const populated = Object.entries(input.entityLink).find(([, v]) => v != null && v !== "");
      if (!populated || populated[0] !== expected) {
        return json({ error: "kind_owner_mismatch" }, 400);
      }
    }
  }
  const duplicate = await db.prepare(
    "SELECT id FROM content_items WHERE tenant_id = ?1 AND kind = ?2 AND slug = ?3 AND location_id IS ?4",
  ).bind(principal.tenantId, input.kind, input.slug, input.locationId ?? null).first();
  if (duplicate) return json({ error: "slug_conflict" }, 409);

  const id = crypto.randomUUID();
  const revisionId = `${id}-r1`;
  const actor = principal.email || principal.sub || "unknown";
  const statements: D1PreparedStatement[] = [
    db.prepare(
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, group_name, portal_name, status, current_revision_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'draft', NULL)",
    ).bind(id, principal.tenantId, input.locationId ?? null, input.kind, input.slug, input.groupName ?? null, input.portalName ?? null),
    db.prepare(
      "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by) VALUES (?1, ?2, 1, ?3, ?4)",
    ).bind(revisionId, id, JSON.stringify(input.payload), actor),
    db.prepare(
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES (?1, ?2, ?3)",
    ).bind(principal.tenantId, id, revisionId),
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, 'draft_created', 'content_item', ?4, ?5)",
    ).bind(crypto.randomUUID(), principal.tenantId, actor, id, JSON.stringify({ kind: input.kind, slug: input.slug, revisionId })),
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
        principal.tenantId, id, input.kind,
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
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, saveDraftSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, item.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }
  if (item.kind === SITE_SETTINGS_KIND && !parseSiteSettings(input.payload)) {
    return json({ error: "invalid_site_settings" }, 400);
  }
  const amenityError = typedPayloadError(item.kind, input.payload);
  if (amenityError) return json({ error: amenityError }, 400);
  const working = await workingRevisionId(db, principal.tenantId, item);
  // Seeded items were created before migration 0006, so their pointer row may
  // be missing. Seed it from the published pointer before the guarded batch.
  await db.prepare(
    "INSERT OR IGNORE INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) SELECT tenant_id, id, current_revision_id FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND current_revision_id IS NOT NULL",
  ).bind(id, principal.tenantId).run();
  if (working !== input.expectedRevisionId) {
    return json({ error: "edit_conflict", workingRevisionId: working }, 409);
  }

  const last = await db.prepare(
    "SELECT MAX(revision) AS n FROM content_revisions WHERE content_item_id = ?1",
  ).bind(id).first() as { n: number | null } | null;
  const next = (last?.n ?? 0) + 1;
  const revisionId = `${id}-r${next}`;
  const actor = principal.email || principal.sub || "unknown";

  // One atomic batch: every write is guarded by the same working-pointer
  // predicate. Two stale saves cannot both win; the loser's writes are no-ops
  // and it receives a deterministic 409 rather than a unique-key 500.
  const guard =
    "SELECT 1 FROM content_item_pointers WHERE tenant_id = ?6 AND content_item_id = ?2 AND working_revision_id = ?7";
  const results = await db.batch([
    db.prepare(
      `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by) SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (${guard})`,
    ).bind(revisionId, id, next, JSON.stringify(input.payload), actor, principal.tenantId, input.expectedRevisionId),
    // Audit must run before the pointer moves: its guard checks the old pointer.
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) SELECT ?1, ?2, ?3, 'draft_saved', 'content_item', ?4, ?5 WHERE EXISTS (SELECT 1 FROM content_item_pointers WHERE tenant_id = ?6 AND content_item_id = ?4 AND working_revision_id = ?7)",
    ).bind(crypto.randomUUID(), principal.tenantId, actor, id, JSON.stringify({ revisionId, basedOn: input.expectedRevisionId }), principal.tenantId, input.expectedRevisionId),
    db.prepare(
      "UPDATE content_item_pointers SET working_revision_id = ?1, updated_at = datetime('now') WHERE tenant_id = ?2 AND content_item_id = ?3 AND working_revision_id = ?4",
    ).bind(revisionId, principal.tenantId, id, input.expectedRevisionId),
  ]);
  if ((results[2] as BatchChange).meta.changes !== 1) {
    return json({ error: "edit_conflict", workingRevisionId: working }, 409);
  }
  // Deliberately no status change and no snapshot refresh: the public view,
  // including content_items.current_revision_id, is untouched.
  return json({ id, revisionId, status: item.status, snapshotRefreshed: false });
}

export async function publishEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, publishSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, item.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }
  // With no explicit revision, publish the current draft (working pointer),
  // not the already-published pointer. An item with neither has nothing to publish.
  let revisionId: string;
  if (input.revisionId) {
    revisionId = input.revisionId;
  } else {
    const working = await workingRevisionId(db, principal.tenantId, item);
    if (!working) return json({ error: "no_revision_to_publish" }, 409);
    revisionId = working;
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
  const link = await getEntityLink(db, principal.tenantId, id);
  const targetId = writeThroughTargetId(item.kind, item.slug, link ?? null);
  const writeThrough = await writeThroughFor(
    db, principal.tenantId, item.kind, targetId, revision.payload_json,
  );
  if ("error" in writeThrough) return json({ error: writeThrough.error }, writeThrough.status);

  const actor = principal.email || principal.sub || "unknown";
  try { await db.batch([
    db.prepare("UPDATE content_revisions SET published_at = datetime('now') WHERE id = ?1").bind(revisionId),
    db.prepare(
      "UPDATE content_items SET status = 'published', current_revision_id = ?1, updated_at = datetime('now') WHERE id = ?2 AND tenant_id = ?3",
    ).bind(revisionId, id, principal.tenantId),
    db.prepare(
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES (?1, ?2, ?3) ON CONFLICT (tenant_id, content_item_id) DO UPDATE SET working_revision_id = excluded.working_revision_id, updated_at = datetime('now')",
    ).bind(principal.tenantId, id, revisionId),
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, 'content_published', 'content_item', ?4, ?5)",
    ).bind(crypto.randomUUID(), principal.tenantId, actor, id, JSON.stringify({ revisionId })),
    ...writeThrough.statements,
  ]); }
  catch (cause) {
    if (/amenity_not_available_for_room/.test(String(cause))) return json({error:"amenity_not_available_for_room"},409);
    throw cause;
  }
  const refreshed = await refreshPublishedSnapshot(db, ctx.env, principal.tenantId, item.location_id);
  const amenityRefreshed = await refreshAmenitySnapshots(
    db, principal.tenantId, snapshotsFor(item.kind),
  );
  return json({
    id, revisionId, status: "published",
    snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
  });
}

export async function rollbackEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await readBody(ctx.request, rollbackSchema);
  if (input instanceof Response) return input;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, item.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }
  const revision = await db.prepare(
    "SELECT id, payload_json FROM content_revisions WHERE id = ?1 AND content_item_id = ?2",
  ).bind(input.revisionId, id).first() as { id: string; payload_json: string } | null;
  if (!revision) return json({ error: "revision_not_found" }, 404);
  const link = await getEntityLink(db, principal.tenantId, id);
  const targetId = writeThroughTargetId(item.kind, item.slug, link ?? null);
  const writeThrough = await writeThroughFor(
    db, principal.tenantId, item.kind, targetId, revision.payload_json,
  );
  if ("error" in writeThrough) return json({ error: writeThrough.error }, writeThrough.status);

  const actor = principal.email || principal.sub || "unknown";
  try { await db.batch([
    db.prepare("UPDATE content_revisions SET published_at = datetime('now') WHERE id = ?1").bind(input.revisionId),
    db.prepare(
      "UPDATE content_items SET status = 'published', current_revision_id = ?1, updated_at = datetime('now') WHERE id = ?2 AND tenant_id = ?3",
    ).bind(input.revisionId, id, principal.tenantId),
    db.prepare(
      "INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES (?1, ?2, ?3) ON CONFLICT (tenant_id, content_item_id) DO UPDATE SET working_revision_id = excluded.working_revision_id, updated_at = datetime('now')",
    ).bind(principal.tenantId, id, input.revisionId),
    db.prepare(
      "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, 'content_rolled_back', 'content_item', ?4, ?5)",
    ).bind(crypto.randomUUID(), principal.tenantId, actor, id, JSON.stringify({
      fromRevisionId: item.current_revision_id, toRevisionId: input.revisionId,
    })),
    ...writeThrough.statements,
  ]); }
  catch (cause) {
    if (/amenity_not_available_for_room/.test(String(cause))) return json({error:"amenity_not_available_for_room"},409);
    throw cause;
  }
  const refreshed = await refreshPublishedSnapshot(db, ctx.env, principal.tenantId, item.location_id);
  const amenityRefreshed = await refreshAmenitySnapshots(
    db, principal.tenantId, snapshotsFor(item.kind),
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
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, item.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }
  const actor = principal.email || principal.sub || "unknown";
  const guard = "SELECT 1 FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND status = 'draft'";
  const results = await db.batch([
    db.prepare(`DELETE FROM content_revisions WHERE content_item_id = ?1 AND EXISTS (${guard})`).bind(id, principal.tenantId),
    db.prepare(`DELETE FROM content_item_pointers WHERE content_item_id = ?1 AND tenant_id = ?2 AND EXISTS (${guard})`).bind(id, principal.tenantId),
    db.prepare(`DELETE FROM editorial_entity_links WHERE content_item_id = ?1 AND tenant_id = ?2 AND EXISTS (${guard})`).bind(id, principal.tenantId),
    // Audit before item delete: the guard must still see the draft row.
    db.prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
       SELECT ?1, ?2, ?3, 'draft_discarded', 'content_item', ?4, ?5
       WHERE EXISTS (SELECT 1 FROM content_items WHERE id = ?4 AND tenant_id = ?2 AND status = 'draft')`,
    ).bind(crypto.randomUUID(), principal.tenantId, actor, id, JSON.stringify({ kind: item.kind, slug: item.slug })),
    db.prepare(`DELETE FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND status = 'draft'`).bind(id, principal.tenantId),
  ]);
  // The item delete is the commit point: 0 means a concurrent publish/archive won.
  if ((results[4] as BatchChange).meta.changes !== 1) {
    const current = await ownedItem(db, id, principal.tenantId);
    if (!current) return json({ error: "not_found" }, 404);
    return json({ error: "discard_conflict", status: current.status }, 409);
  }
  return json({ id, status: "discarded" }, 200);
}

/** Archive a content item so it is no longer guest-visible. Idempotent when
 * already archived; the entity link is retained so the item can be restored. */
export async function archiveEditorItem(
  ctx: EditorCtx,
  id: string,
  authorize: Authorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await admin(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const item = await ownedItem(db, id, principal.tenantId);
  if (!item) return json({ error: "not_found" }, 404);
  if (await verifyLocationAuthorized(principal, item.location_id, db)) {
    return json({ error: "forbidden" }, 403);
  }
  if (item.status === "archived") {
    // Idempotent recovery: a previous archive may have committed but failed to
    // refresh snapshots; retry so the archived item cannot remain public.
    const refreshed = await refreshPublishedSnapshot(db, ctx.env, principal.tenantId, item.location_id);
    const amenityRefreshed = await refreshAmenitySnapshots(db, principal.tenantId, snapshotsFor(item.kind));
    return json({ id, status: "archived", snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed }, 200);
  }
  const actor = principal.email || principal.sub || "unknown";
  // Only the request that actually flips the status records the audit event, so
  // concurrent or repeated archives never append duplicate content_archived rows.
  const update = db.prepare(
    "UPDATE content_items SET status = 'archived', updated_at = datetime('now') WHERE id = ?1 AND tenant_id = ?2 AND status != 'archived'",
  ).bind(id, principal.tenantId);
  const [updateResult] = await db.batch([update]);
  if ((updateResult as BatchChange).meta.changes !== 1) {
    // Another request already archived it: recover idempotently by refreshing
    // snapshots so a stale public snapshot cannot keep serving archived content.
    const refreshed = await refreshPublishedSnapshot(db, ctx.env, principal.tenantId, item.location_id);
    const amenityRefreshed = await refreshAmenitySnapshots(db, principal.tenantId, snapshotsFor(item.kind));
    return json({
      id, status: "archived",
      snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
    }, 200);
  }
  await db.prepare(
    "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) VALUES (?1, ?2, ?3, 'content_archived', 'content_item', ?4, ?5)",
  ).bind(crypto.randomUUID(), principal.tenantId, actor, id, JSON.stringify({ kind: item.kind, slug: item.slug, fromStatus: item.status }));
  // A previously-published item must drop out of public snapshots when archived.
  const refreshed = await refreshPublishedSnapshot(db, ctx.env, principal.tenantId, item.location_id);
  const amenityRefreshed = await refreshAmenitySnapshots(db, principal.tenantId, snapshotsFor(item.kind));
  return json({
    id, status: "archived",
    snapshotRefreshed: refreshed, amenitySnapshotsRefreshed: amenityRefreshed,
  });
}
