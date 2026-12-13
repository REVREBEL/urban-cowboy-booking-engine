// COW-72 read-only D1 room gallery endpoints for the React admin.
// Tenant scope comes from the verified Access principal (the bound TENANT_ID),
// never from a query parameter, and a missing scope fails closed.
import { json, type Env } from "./mews/_lib.ts";
import { authorizeScopedRequest, authorizePortfolioRequest, requestedProperty, isPropertyAuthorized, verifyLocationAuthorized, type Principal } from "./auth.ts";
import { getDb, listRoomGallery as queryRoomGallery, listScopedRoomTypes } from "./d1.ts";
import { ROOM_GALLERY_KIND } from "../src/types/editor-contracts.ts";

export type RoomMediaCtx = {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
};

/** Injectable so tests can exercise denial without signing an Access JWT. */
export type RoomMediaAuthorize = (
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

export { listAdminMedia } from "./media-admin.ts";

export async function listRooms(
  ctx: RoomMediaCtx,
  authorize: RoomMediaAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const locationId = requestedProperty(ctx.request);
  if (locationId instanceof Response) return locationId;
  if (!(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(authorization, locationId, db);
    if (propertyDenial) return propertyDenial;
  }

  let rows = await listScopedRoomTypes(db, { tenantId: scope, locationId: locationId ?? undefined });
  if (
    !(authorization instanceof Response) &&
    authorization.authorizedProperties !== "all" &&
    Array.isArray(authorization.authorizedProperties)
  ) {
    rows = rows.filter(
      (room) =>
        room.locationId &&
        authorization.authorizedProperties.includes(room.locationId),
    );
  }
  if (locationId && locationId !== "all") {
    rows = rows.filter((room) => room.locationId === locationId);
  }
  return json({
    items: rows.map((room) => ({ id: room.id, name: room.name, slug: room.slug, locationId: room.locationId })),
  }, 200, "no-store");
}

export async function listRoomGallery(
  ctx: RoomMediaCtx,
  roomId: string,
  authorize: RoomMediaAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;
  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const room = await db.prepare(
    "SELECT id, location_id FROM room_types WHERE id = ?1 AND tenant_id = ?2 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=room_types.location_id AND l.tenant_id=room_types.tenant_id))",
  ).bind(roomId, scope).first() as { id: string; location_id?: string | null } | null;
  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  const rows = await queryRoomGallery(db, scope, roomId);
  const item = await db.prepare(
    `SELECT id, status, current_revision_id FROM content_items
      WHERE tenant_id = ?1 AND kind = ?2 AND slug = ?3 AND location_id IS NULL`,
  ).bind(scope, ROOM_GALLERY_KIND, roomId).first() as
    | { id: string; status: string; current_revision_id: string | null } | null;
  let itemId: string | null = null;
  let status: string | null = null;
  let workingRevisionId: string | null = null;
  let hasUnpublishedDraft = false;
  let revisions: { id: string; revision: number; publishedAt: string | null; createdAt: string }[] = [];
  let draft: unknown = null;
  if (item) {
    itemId = item.id;
    status = item.status;
    const pointer = await db.prepare(
      "SELECT working_revision_id FROM content_item_pointers WHERE tenant_id = ?1 AND content_item_id = ?2",
    ).bind(scope, item.id).first() as { working_revision_id: string | null } | null;
    workingRevisionId = pointer?.working_revision_id ?? item.current_revision_id ?? null;
    hasUnpublishedDraft = workingRevisionId !== item.current_revision_id;
    const revisionRows = await db.prepare(
      `SELECT id, revision, published_at, created_at, payload_json FROM content_revisions
        WHERE content_item_id = ?1 ORDER BY revision`,
    ).bind(item.id).all();
    const parsed = (revisionRows.results ?? []) as any[];
    revisions = parsed.map((revision) => ({
      id: revision.id, revision: revision.revision,
      publishedAt: revision.published_at, createdAt: revision.created_at,
    }));
    const working = parsed.find((revision) => revision.id === workingRevisionId);
    if (working) {
      try { draft = JSON.parse(working.payload_json); } catch { /* malformed drafts are ignored */ }
    }
  }
  return json({
    roomId, items: rows, itemId, status, workingRevisionId, hasUnpublishedDraft, revisions, draft,
  }, 200, "no-store");
}
