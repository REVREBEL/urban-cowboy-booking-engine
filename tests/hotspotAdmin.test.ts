// COW-84: the hotspot admin surface is tenant scoped, admin-authorized and
// revisioned. Guest reads and Mews behavior are untouched.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  applyHotspotReplacement,
  createRoomHotspot,
  deleteRoomHotspot,
  listRoomHotspots,
  planHotspotReplacement,
  publishRoomHotspots,
  rollbackRoomHotspots,
  updateRoomHotspot,
  type HotspotAdminAuthorize,
  type HotspotAdminCtx,
} from "../worker/hotspot-admin.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (let id = 1; id <= 11; id += 1) {
    const name = readdirSync(new URL("../migration-history/0001-0031/", import.meta.url))
      .find((file) => file.startsWith(`${String(id).padStart(4, "0")}_`) && file.endsWith(".sql"));
    if (name) db.exec(read(`migration-history/0001-0031/${name}`));
  }
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}','${TENANT}','Urban Cowboy'), ('${OTHER}','${OTHER}','Other');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('catskills','${TENANT}','catskills','Catskills');
    INSERT INTO room_types (id, tenant_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-a','${TENANT}','mews-a','Suite A','suite-a',1),
      ('room-b','${TENANT}','mews-b','Suite B','suite-b',2),
      ('room-other','${OTHER}','mews-other','Other Suite','other-suite',1);
    INSERT INTO amenities (id, tenant_id, name, sort_order) VALUES
      ('tub','${TENANT}','Soaking tub',1),
      ('view','${TENANT}','Forest view',2),
      ('other-amenity','${OTHER}','Other amenity',1);
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded) VALUES
      ('room-a','tub',1,0), ('room-a','view',2,0), ('room-b','tub',1,0);
    INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url) VALUES
      ('media-1','${TENANT}','catskills','image','one.jpg','https://cdn/one'),
      ('media-other','${OTHER}',NULL,'image','other.jpg','https://cdn/other');
    INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url) VALUES
      ('media-dup','${TENANT}','catskills','image','dup.jpg','https://cdn/dup');
    INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url, width, height) VALUES
      ('v-1','media-1',1,'sq-1','https://cdn/one',1200,800),
      ('v-2','media-1',2,'sq-2','https://cdn/one?width=1600',1200,800);
    INSERT INTO media_asset_metadata (media_asset_id, tenant_id, current_version_id) VALUES
      ('media-1','${TENANT}','v-1');
    INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url) VALUES
      ('v-other','media-other',1,'sq-other','https://cdn/other');
    INSERT INTO media_version_files (version_id, tenant_id, media_asset_id, cloudinary_public_id, cloudinary_version) VALUES
      ('v-1','${TENANT}','media-1','cld/one','v1'),
      ('v-2','${TENANT}','media-1','cld/one','v2'),
      ('v-other','${OTHER}','media-other','cld/other','v1');
    -- Authoritative per-version facts. v-1 and v-2 differ by default, so a
    -- replacement is replacement_review unless a test updates v-2 to match.
    INSERT INTO media_version_fingerprints
      (version_id, tenant_id, media_asset_id, sha256, phash, width, height, exif_orientation) VALUES
      ('v-1','${TENANT}','media-1','hash-1',NULL,1200,800,1),
      ('v-2','${TENANT}','media-1','hash-2',NULL,1200,800,1),
      ('v-other','${OTHER}','media-other','hash-other',NULL,100,100,1);
    INSERT INTO media_placements
      (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES
      ('place-1','${TENANT}','media-1','room_types','room-a','gallery',1),
      ('place-2','${TENANT}','media-1','room_types','room-b','gallery',1);
  `);
  // This fixture selects legacy migrations; mirror the canonical post-0030 table name.
  db.exec("ALTER TABLE amenities RENAME TO amenities_features");
  db.exec("ALTER TABLE amenities_features ADD COLUMN is_global INTEGER NOT NULL DEFAULT 1");
  db.exec("ALTER TABLE amenities_features ADD COLUMN icon_id TEXT");
  db.exec("CREATE TABLE amenity_feature_locations(tenant_id TEXT,amenities_features_id TEXT,location_id TEXT,enabled INTEGER DEFAULT 1)");
  return db;
}

function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      const statement = {
        __sql: sql,
        __bind: [] as unknown[],
        bind(...values: unknown[]) { statement.__bind = values; params = values; return statement; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() { return db.prepare(sql).run(...params); },
      };
      return statement;
    },
    async batch(statements: any[]) {
      return statements.map((statement) => ({
        meta: { changes: db.prepare(statement.__sql).run(...statement.__bind).changes },
      }));
    },
  };
}

const viewer = { sub: "v", email: "viewer@example.test", groups: [], roles: ["viewer" as const], authorizedProperties: "all" as const, tenantId: TENANT };
const admin = { ...viewer, sub: "a", email: "admin@example.test", roles: ["admin" as const] };
const allowViewer: HotspotAdminAuthorize = async () => viewer;
const allowAdmin: HotspotAdminAuthorize = async () => admin;
const deny: HotspotAdminAuthorize = async () => new Response("denied", { status: 401 });

function ctx(db: DatabaseSync, body?: unknown): HotspotAdminCtx {
  return {
    request: new Request("https://example.test/api/admin/rooms/room-a/hotspots", {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env: { DB: d1(db), TENANT_ID: TENANT } as any,
    waitUntil: () => {},
  };
}
const jsonBody = (res: Response) => res.json() as Promise<any>;

/** Newest revision for a pin: the optimistic-concurrency token an editor read. */
const latestRevision = (db: DatabaseSync, id: string): string | null =>
  (db.prepare(
    "SELECT id FROM photo_hotspot_mapping_revisions WHERE mapping_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
  ).get(id) as { id: string } | undefined)?.id ?? null;

/** Edit a pin the way the dashboard does: with the revision it last read. */
const editPin = (
  db: DatabaseSync,
  id: string,
  input: Record<string, unknown>,
  roomId = "room-a",
  authorize: HotspotAdminAuthorize = allowAdmin,
) => updateRoomHotspot(
  ctx(db, { ...input, expectedRevisionId: latestRevision(db, id) }), roomId, id, authorize,
);

/** Stage a pin deletion with its concurrency token. */
const removePin = (
  db: DatabaseSync,
  id: string,
  roomId = "room-a",
  authorize: HotspotAdminAuthorize = allowAdmin,
) => deleteRoomHotspot(
  ctx(db, { expectedRevisionId: latestRevision(db, id) }), roomId, id, authorize,
);

/** Simulate the media registry pointing the asset at a replacement version. */
const setCurrentVersion = (db: DatabaseSync, versionId: string, mediaId = "media-1") =>
  db.prepare("UPDATE media_asset_metadata SET current_version_id = ? WHERE media_asset_id = ?")
    .run(versionId, mediaId);
const createInput = (overrides: Record<string, unknown> = {}) => ({
  mediaAssetId: "media-1", placementId: "place-1", amenityId: "tub",
  sourceX: 0.42, sourceY: 0.58, sourceVersionId: "v-1",
  displayOrder: 0, ...overrides,
});

test("listRoomHotspots returns tenant-scoped pins and room-eligible amenities", async () => {
  const db = makeDb();
  const res = await listRoomHotspots(ctx(db), "room-a", allowViewer);
  assert.equal(res.status, 200);
  const body = await jsonBody(res);
  assert.deepEqual(body.items, []);
  assert.deepEqual(body.amenities.map((a: any) => a.id), ["tub", "view"]);

  const crossTenant = await listRoomHotspots(ctx(db), "room-other", allowViewer);
  assert.equal(crossTenant.status, 404);
  const denied = await listRoomHotspots(ctx(db), "room-a", deny);
  assert.equal(denied.status, 401);
});

test("createRoomHotspot validates placement, version and amenity eligibility", async () => {
  const db = makeDb();
  const viewerRes = await createRoomHotspot(ctx(db, createInput()), "room-a", allowViewer);
  assert.equal(viewerRes.status, 403);

  const badAmenity = await createRoomHotspot(
    ctx(db, createInput({ amenityId: "not-assigned" })), "room-a", allowAdmin,
  );
  assert.equal(badAmenity.status, 400);
  assert.deepEqual(await jsonBody(badAmenity), { error: "amenity_not_eligible" });

  const badCoords = await createRoomHotspot(
    ctx(db, createInput({ sourceX: 1.4 })), "room-a", allowAdmin,
  );
  assert.equal(badCoords.status, 400);

  const created = await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  assert.equal(created.status, 201);
  const body = await jsonBody(created);
  assert.equal(body.mapping.status, "draft");
  assert.equal(body.mapping.reviewState, "none");
  assert.equal(body.mapping.targetTable, "room_types");
  assert.equal(body.mapping.targetId, "room-a");
  assert.equal(db.prepare("SELECT id FROM photo_hotspot_mapping_revisions").all().length, 1);
});

test("updateRoomHotspot persists source-space coordinates and review state with a snapshot", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;

  const updated = await editPin(db, id, { sourceX: 0.7, sourceY: 0.2, reviewState: "pending", amenityId: "view" });
  assert.equal(updated.status, 200);
  const mapping = (await jsonBody(updated)).mapping;
  assert.equal(mapping.sourceX, 0.7);
  assert.equal(mapping.sourceY, 0.2);
  assert.equal(mapping.reviewState, "pending");
  assert.equal(mapping.amenityId, "view");

  const revisions = db.prepare(
    "SELECT action, snapshot_json FROM photo_hotspot_mapping_revisions",
  ).all() as Array<{ action: string; snapshot_json: string }>;
  assert.deepEqual(revisions.map((row) => row.action).sort(), ["create", "review"]);
  const reviewRevision = revisions.find((row) => row.action === "review");
  assert.ok(reviewRevision);
  const resulting = JSON.parse(reviewRevision.snapshot_json);
  assert.equal(resulting.sourceX, 0.7, "snapshots store the resulting geometry for rollback");
});

test("publish blocks pending geometry and succeeds after approval", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  await editPin(db, id, { reviewState: "pending" });

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);
  assert.equal((await jsonBody(blocked)).error, "review_pending");

  await editPin(db, id, { reviewState: "approved" });
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  assert.equal((await jsonBody(published)).published, 1);
  const rows = db.prepare("SELECT status, review_state FROM photo_hotspot_mappings").all() as any[];
  assert.equal(rows[0].status, "published");
  assert.equal(rows[0].review_state, "approved");
});

test("rollback restores an earlier geometry snapshot", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  await editPin(db, id, { sourceX: 0.9 });
  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }), "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 200);
  assert.equal((await jsonBody(rolled)).restored, 1);
  const mapping = db.prepare("SELECT source_x FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(mapping.source_x, 0.9);
});

test("edits to a published pin stay in a draft until publish", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);

  const edited = await editPin(db, id, { sourceX: 0.8, reviewState: "pending" });
  assert.equal((await jsonBody(edited)).draftOnly, true);
  const guestRow = db.prepare("SELECT source_x, review_state FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(guestRow.source_x, 0.42);
  assert.equal(guestRow.review_state, "approved");

  const listed = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(listed.items[0].hasDraft, true);
  assert.equal(listed.items[0].sourceX, 0.8);

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);

  await editPin(db, id, { reviewState: "approved" });
  const applied = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(applied.status, 200);
  const finalRow = db.prepare("SELECT source_x FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(finalRow.source_x, 0.8);
  assert.equal(db.prepare("SELECT mapping_id FROM photo_hotspot_drafts").all().length, 0);
});

test("publish and rollback never touch pins on another room's placement", async () => {
  const db = makeDb();
  const a = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const b = await jsonBody(await createRoomHotspot(ctx(db, createInput({ placementId: "place-2" })), "room-b", allowAdmin));
  await editPin(db, a.mapping.id, { reviewState: "pending" });

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);
  const bStatus = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(b.mapping.id) as any;
  assert.equal(bStatus.status, "draft");

  await editPin(db, a.mapping.id, { reviewState: "approved" });
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  const statuses = db.prepare("SELECT id, status FROM photo_hotspot_mappings").all() as Array<{ id: string; status: string }>;
  assert.equal(statuses.find((row) => row.id === a.mapping.id)?.status, "published");
  assert.equal(statuses.find((row) => row.id === b.mapping.id)?.status, "draft");

  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }), "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 200);
  assert.equal((await jsonBody(rolled)).restored, 1);
});

test("create rejects mismatched and cross-tenant asset relationships", async () => {
  const db = makeDb();
  const mismatched = await createRoomHotspot(
    ctx(db, createInput({ mediaAssetId: "media-other", sourceVersionId: "v-other" })), "room-a", allowAdmin,
  );
  assert.equal(mismatched.status, 400);
  assert.equal((await jsonBody(mismatched)).error, "placement_asset_mismatch");

  const crossTenantPlacement = await createRoomHotspot(
    ctx(db, createInput({ placementId: "place-1", mediaAssetId: "media-other", sourceVersionId: "v-other" })),
    "room-other", allowAdmin,
  );
  assert.equal(crossTenantPlacement.status, 404);

  const crossTenantVersion = await createRoomHotspot(
    ctx(db, createInput({ mediaAssetId: "media-1", sourceVersionId: "v-other" })), "room-a", allowAdmin,
  );
  assert.equal(crossTenantVersion.status, 404);
});

const replacementInput = (overrides: Record<string, unknown> = {}) => ({
  mediaAssetId: "media-1",
  placementId: "place-1",
  fromVersionId: "v-1",
  toVersionId: "v-2",
  urlOnly: false,
  ...overrides,
});

test("replacement planning is read-only, room scoped and rejects foreign versions", async () => {
  const db = makeDb();
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  const before = (db.prepare("SELECT source_version_id FROM photo_hotspot_mappings").all() as any[])[0].source_version_id;

  const planned = await planHotspotReplacement(
    ctx(db, replacementInput({ urlOnly: true })), "room-a", allowAdmin,
  );
  assert.equal(planned.status, 200);
  const plan = await jsonBody(planned);
  assert.equal(plan.decision, "url_only");
  assert.equal(plan.reviewRequired, false);
  assert.equal((db.prepare("SELECT source_version_id FROM photo_hotspot_mappings").all() as any[])[0].source_version_id, before);

  const viewer = await planHotspotReplacement(ctx(db, replacementInput()), "room-a", allowViewer);
  assert.equal(viewer.status, 403);
  const crossRoom = await planHotspotReplacement(
    ctx(db, replacementInput({ placementId: "place-2" })), "room-a", allowAdmin,
  );
  assert.equal(crossRoom.status, 400);
  const foreignVersion = await planHotspotReplacement(
    ctx(db, replacementInput({ toVersionId: "v-other" })), "room-a", allowAdmin,
  );
  assert.equal(foreignVersion.status, 400);
  assert.equal((await jsonBody(foreignVersion)).error, "version_asset_mismatch");
});

test("ambiguous replacement stages a reviewed draft and cannot silently publish", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  // The registry moves the asset pointer to the replacement version first.
  setCurrentVersion(db, "v-2");
  const applied = await applyHotspotReplacement(
    ctx(db, replacementInput()), "room-a", allowAdmin,
  );
  assert.equal(applied.status, 200);
  const result = await jsonBody(applied);
  assert.equal(result.decision, "replacement_review");
  assert.equal(result.reviewRequired, true);

  const mapping = db.prepare("SELECT status, review_state, source_version_id FROM photo_hotspot_mappings").get() as any;
  assert.equal(mapping.status, "draft", "unverified geometry must not be published");
  assert.equal(mapping.review_state, "pending");
  assert.equal(mapping.source_version_id, "v-2", "pin moves to the new version of the same asset");

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);

  await editPin(db, created.mapping.id, { reviewState: "approved" });
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
});

test("crop remap is classified from validated crop rectangles", async () => {
  const db = makeDb();
  db.exec("UPDATE media_version_fingerprints SET sha256 = 'hash-1' WHERE version_id = 'v-2'");
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  const planned = await planHotspotReplacement(ctx(db, replacementInput({
    cropBefore: { left: 0, top: 0, width: 1, height: 1 },
    cropAfter: { left: 0.1, top: 0.1, width: 0.8, height: 0.8 },
  })), "room-a", allowAdmin);
  assert.equal(planned.status, 200);
  assert.equal((await jsonBody(planned)).decision, "crop_remap");
});

test("pin deletion is staged, revisioned and applied only on publish", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);

  const staged = await removePin(db, created.mapping.id);
  assert.equal((await jsonBody(staged)).pendingDelete, true);
  const stillPublished = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(stillPublished.status, "published", "guest data is isolated until publish");
  const listed = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(listed.items.find((item: any) => item.id === created.mapping.id)?.pendingDelete, true);
  assert.ok((db.prepare("SELECT id FROM photo_hotspot_mapping_revisions WHERE mapping_id = ?").all(created.mapping.id) as any[]).length >= 2);

  const denied = await removePin(db, created.mapping.id, "room-a", allowViewer);
  assert.equal(denied.status, 403);

  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  const afterPublish = db.prepare("SELECT status, review_reason FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(afterPublish.status, "draft");
  assert.equal(afterPublish.review_reason, "deleted");
  const listedAfter = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(listedAfter.items.some((item: any) => item.id === created.mapping.id), false);
  assert.equal(db.prepare("SELECT mapping_id FROM photo_hotspot_deletions").all().length, 0);
});

test("rollback cancels a pending deletion on the same placement", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, created.mapping.id);
  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }), "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 200);
  assert.equal(db.prepare("SELECT mapping_id FROM photo_hotspot_deletions").all().length, 0);
});

test("a published pin's safe replacement is staged until publish", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  db.exec("UPDATE media_version_fingerprints SET sha256 = 'hash-1' WHERE version_id = 'v-2'");
  setCurrentVersion(db, "v-2");

  const applied = await jsonBody(await applyHotspotReplacement(ctx(db, replacementInput({
    cropBefore: { left: 0, top: 0, width: 1, height: 1 },
    cropAfter: { left: 0, top: 0, width: 1, height: 1 },
  })), "room-a", allowAdmin));
  assert.equal(applied.decision, "exact_reupload");
  assert.equal(applied.reviewRequired, false);
  assert.equal(applied.stagedPublished, 1);

  const beforePublish = db.prepare("SELECT source_version_id FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(beforePublish.source_version_id, "v-1", "guest row is unchanged before publish");
  const list = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(list.items.find((item: any) => item.id === created.mapping.id)?.hasDraft, true);

  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  const afterPublish = db.prepare("SELECT source_version_id FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(afterPublish.source_version_id, "v-2");
});

test("a published pin's review-required replacement cannot publish until approved", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  setCurrentVersion(db, "v-2");

  const applied = await jsonBody(await applyHotspotReplacement(ctx(db, replacementInput()), "room-a", allowAdmin));
  assert.equal(applied.decision, "replacement_review");
  assert.equal(applied.reviewRequired, true);
  const before = db.prepare("SELECT source_version_id, status FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(before.source_version_id, "v-1");
  assert.equal(before.status, "published");

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);

  await editPin(db, created.mapping.id, { reviewState: "approved" });
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  const after = db.prepare("SELECT source_version_id FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(after.source_version_id, "v-2");
});

test("a deletion-only publish succeeds and commits the removal", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, created.mapping.id);

  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  const body = await jsonBody(published);
  assert.equal(body.ok, true);
  assert.equal(body.deletionsApplied, 1);
  const mapping = db.prepare("SELECT status, review_reason FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(mapping.status, "draft");
  assert.equal(mapping.review_reason, "deleted");
});

test("rollback after a published deletion cannot resurrect the pin", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, created.mapping.id);
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);

  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }), "room-a", allowAdmin,
  );
  const mapping = db.prepare("SELECT status, review_reason FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(mapping.status, "draft");
  assert.equal(mapping.review_reason, "deleted");
  const listed = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(listed.items.some((item: any) => item.id === created.mapping.id), false);
  assert.ok(rolled.status === 200 || rolled.status === 409);
});

test("publish is atomic when a base-row pin is pending alongside a staged deletion", async () => {
  const db = makeDb();
  const first = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  const second = await jsonBody(await createRoomHotspot(ctx(db, createInput({
    sourceX: 0.3, sourceY: 0.4, reviewState: "pending", displayOrder: 1,
  })), "room-a", allowAdmin));
  await removePin(db, first.mapping.id);

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409, "pending base pin must block before any deletion is applied");
  const firstRow = db.prepare("SELECT status, review_reason FROM photo_hotspot_mappings WHERE id = ?").get(first.mapping.id) as any;
  assert.equal(firstRow.status, "published");
  assert.notEqual(firstRow.review_reason, "deleted");
  assert.equal(db.prepare("SELECT mapping_id FROM photo_hotspot_deletions WHERE mapping_id = ?").get(first.mapping.id) !== undefined, true);

  await editPin(db, second.mapping.id, { reviewState: "approved" });
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  const after = db.prepare("SELECT status, review_reason FROM photo_hotspot_mappings WHERE id = ?").get(first.mapping.id) as any;
  assert.equal(after.status, "draft");
  assert.equal(after.review_reason, "deleted");
});

test("URL-only replacement is a strict no-op even for a published pin", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  const before = db.prepare("SELECT source_version_id FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  const applied = await jsonBody(await applyHotspotReplacement(
    ctx(db, replacementInput({ urlOnly: true })), "room-a", allowAdmin,
  ));
  assert.equal(applied.written, 0);
  assert.equal(applied.stagedPublished, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()?.n, 0);
  const after = db.prepare("SELECT source_version_id FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(after.source_version_id, before.source_version_id);
});

test("crop remap with one excluded pending pin reports reviewRequired", async () => {
  const db = makeDb();
  db.exec("UPDATE media_version_fingerprints SET sha256 = 'hash-1' WHERE version_id = 'v-2'");
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  setCurrentVersion(db, "v-2");
  const result = await jsonBody(await applyHotspotReplacement(ctx(db, replacementInput({
    cropBefore: { left: 0, top: 0, width: 1, height: 1 },
    cropAfter: { left: 0.5, top: 0.5, width: 0.4, height: 0.4 },
  })), "room-a", allowAdmin));
  assert.equal(result.decision, "crop_remap");
  assert.equal(result.reviewRequired, true, "an individually pending pin forces review even when the decision is crop_remap");
});

test("forged caller fingerprint facts cannot turn a replacement into auto-publish", async () => {
  const db = makeDb();
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  // A caller tries to claim identical hashes for two different stored versions.
  // The schema no longer accepts these fields (strict), and classification uses
  // authoritative D1 facts (hash-1 vs hash-2) regardless.
  const forged = ctx(db, replacementInput({
    fromFingerprint: { sha256: "same" },
    toFingerprint: { sha256: "same" },
    sameHashOnOtherMedia: false,
    phashDistance: 0,
  }), "/api/admin/rooms/room-a/hotspots/apply");
  const rejected = await applyHotspotReplacement(forged, "room-a", allowAdmin);
  assert.equal(rejected.status, 400, "forged fact fields are rejected by the strict schema");
  assert.equal((await jsonBody(rejected)).error, "invalid_input");

  // With authoritative facts the differing versions remain a review-gated
  // replacement, never exact_reupload/crop_remap.
  const plan = await planHotspotReplacement(
    ctx(db, replacementInput()), "room-a", allowAdmin,
  );
  const body = await jsonBody(plan);
  assert.equal(body.decision, "replacement_review");
  assert.equal(body.reviewRequired, true);
});

test("a duplicate fingerprint found in D1 blocks auto-publish", async () => {
  const db = makeDb();
  // Put the target version's hash on another asset in the same tenant.
  // Seed a same-tenant asset whose stored fingerprint matches the target
  // version's hash; duplicate classification must derive this from D1.
  db.exec(`INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url)
           VALUES ('v-dup','media-dup',1,'sq-dup','https://cdn/dup')`);
  db.exec(`INSERT INTO media_version_files (version_id, tenant_id, media_asset_id, cloudinary_public_id, cloudinary_version)
           VALUES ('v-dup','urban-cowboy','media-dup','cld/dup','v1')`);
  db.exec(`INSERT INTO media_version_fingerprints (version_id, tenant_id, media_asset_id, sha256, phash, width, height, exif_orientation)
           VALUES ('v-dup','urban-cowboy','media-dup','hash-2',NULL,1200,800,1)`);
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  const plan = await jsonBody(await planHotspotReplacement(
    ctx(db, replacementInput()), "room-a", allowAdmin,
  ));
  assert.equal(plan.decision, "duplicate_exact");
  assert.equal(plan.reviewRequired, true);
});

test("replacement rejects a stale source version that differs from the pins", async () => {
  const db = makeDb();
  await createRoomHotspot(ctx(db, createInput({ sourceVersionId: "v-1" })), "room-a", allowAdmin);
  // Pins are authored on v-1 but the operator selects v-other as the source.
  const stale = await planHotspotReplacement(ctx(db, replacementInput({
    fromVersionId: "v-2", toVersionId: "v-1",
  })), "room-a", allowAdmin);
  assert.equal(stale.status, 409);
  assert.equal((await jsonBody(stale)).error, "source_version_mismatch");
});

test("replacement rejects mixed source versions within one placement", async () => {
  const db = makeDb();
  await createRoomHotspot(ctx(db, createInput({ sourceVersionId: "v-1" })), "room-a", allowAdmin);
  // Mixed versions are legacy/corrupt state: build the second pin while the
  // registry points at v-2, then let replacement reject the mixture.
  setCurrentVersion(db, "v-2");
  await createRoomHotspot(ctx(db, createInput({
    sourceVersionId: "v-2", sourceX: 0.7, displayOrder: 1,
  })), "room-a", allowAdmin);
  const mixed = await applyHotspotReplacement(
    ctx(db, replacementInput()), "room-a", allowAdmin,
  );
  assert.equal(mixed.status, 409);
  assert.equal((await jsonBody(mixed)).error, "source_version_mismatch");
});

test("a pending pin introduced before the publish batch blocks it atomically", async () => {
  const db = makeDb();
  const first = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, first.mapping.id);

  // Simulate a concurrent create that commits after preflight but before the
  // guarded publish batch runs: inject a pending base row at batch time.
  let injected = false;
  const baseAdapter = d1(db);
  const racingAdapter = {
    ...baseAdapter,
    async batch(statements: any[]) {
      if (!injected) {
        injected = true;
        db.exec(`INSERT INTO photo_hotspot_mappings
          (id, tenant_id, media_asset_id, placement_id, target_table, target_id, amenity_id,
           source_x, source_y, source_version_id, display_order, status, review_state, created_at, updated_at)
          VALUES ('racer','${TENANT}','media-1','place-1','room_types','room-a','tub',
                  0.2,0.2,'v-1',5,'draft','pending',datetime('now'),datetime('now'))`);
      }
      return baseAdapter.batch(statements);
    },
  };
  const racingCtx: HotspotAdminCtx = {
    request: new Request("https://example.test/api/admin/rooms/room-a/hotspots/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mediaAssetId: "media-1", placementId: "place-1" }),
    }),
    env: { DB: racingAdapter, TENANT_ID: TENANT } as any,
    waitUntil: () => {},
  };
  const blocked = await publishRoomHotspots(racingCtx, "room-a", allowAdmin);
  assert.equal(blocked.status, 409, "a concurrent pending pin must block the whole publish");
  assert.equal((await jsonBody(blocked)).error, "review_pending");
  const firstRow = db.prepare("SELECT status, review_reason FROM photo_hotspot_mappings WHERE id = ?").get(first.mapping.id) as any;
  assert.equal(firstRow.status, "published", "deletion must not be applied on a blocked publish");
  assert.notEqual(firstRow.review_reason, "deleted");
  assert.ok(db.prepare("SELECT mapping_id FROM photo_hotspot_deletions WHERE mapping_id = ?").get(first.mapping.id), "deletion overlay intact");
});

test("cropBefore uses source dimensions and cropAfter uses target dimensions", async () => {
  const db = makeDb();
  // Fingerprint dimensions match (so the decision is crop_remap) while the
  // stored media_versions dimensions differ between source and target.
  db.exec("UPDATE media_version_fingerprints SET sha256 = 'hash-1', width = 1000, height = 1000 WHERE version_id IN ('v-1','v-2')");
  db.exec("UPDATE media_versions SET width = 1000, height = 1000 WHERE id = 'v-1'");
  db.exec("UPDATE media_versions SET width = 2000, height = 1000 WHERE id = 'v-2'");
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);

  const plan = await jsonBody(await planHotspotReplacement(ctx(db, replacementInput({
    cropBefore: { left: 0, top: 0, width: 1, height: 1 },
    cropAfter: { left: 0.1, top: 0.1, width: 0.4, height: 0.4 },
  })), "room-a", allowAdmin));
  assert.equal(plan.decision, "crop_remap");
  // cropAfter normalized 0.1/0.1/0.4/0.4 must be scaled by TARGET dims
  // (2000x1000): 200/100/800/400 — not source dims (100/100/400/400).
  assert.equal(plan.mappings[0].cropLeft, 200);
  assert.equal(plan.mappings[0].cropTop, 100);
  assert.equal(plan.mappings[0].cropWidth, 800);
  assert.equal(plan.mappings[0].cropHeight, 400);

  setCurrentVersion(db, "v-2");
  await applyHotspotReplacement(ctx(db, replacementInput({
    cropBefore: { left: 0, top: 0, width: 1, height: 1 },
    cropAfter: { left: 0.1, top: 0.1, width: 0.4, height: 0.4 },
  })), "room-a", allowAdmin);
  const persisted = db.prepare(
    "SELECT crop_left, crop_top, crop_width, crop_height FROM photo_hotspot_mappings LIMIT 1",
  ).get() as any;
  assert.equal(persisted.crop_left, 200);
  assert.equal(persisted.crop_width, 800);
});

test("listRoomHotspots exposes the revision token for each pin", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const first = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(first.items[0].latestRevisionId, latestRevision(db, created.mapping.id));

  await editPin(db, created.mapping.id, { sourceX: 0.6 });
  const second = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.notEqual(second.items[0].latestRevisionId, first.items[0].latestRevisionId);
  assert.equal(second.items[0].latestRevisionId, latestRevision(db, created.mapping.id));
});

test("a concurrent edit from a stale revision is rejected and changes nothing", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const token = latestRevision(db, id);

  const first = await updateRoomHotspot(
    ctx(db, { sourceX: 0.6, expectedRevisionId: token }), "room-a", id, allowAdmin,
  );
  assert.equal(first.status, 200);

  const stale = await updateRoomHotspot(
    ctx(db, { sourceX: 0.9, expectedRevisionId: token }), "room-a", id, allowAdmin,
  );
  assert.equal(stale.status, 409);
  assert.equal((await jsonBody(stale)).error, "stale_mapping");
  const row = db.prepare("SELECT source_x FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(row.source_x, 0.6, "the stale write must not overwrite the committed edit");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions WHERE mapping_id = ?").get(id) as any).n,
    2, "a rejected write appends no revision",
  );
});

test("a draft edit is CAS-guarded against the revision the editor read", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  const baseToken = latestRevision(db, id);

  const draft = await updateRoomHotspot(
    ctx(db, { sourceX: 0.8, expectedRevisionId: baseToken }), "room-a", id, allowAdmin,
  );
  assert.equal(draft.status, 200);
  assert.equal((await jsonBody(draft)).draftOnly, true);
  const draftToken = latestRevision(db, id);
  assert.notEqual(draftToken, baseToken);

  const stale = await updateRoomHotspot(
    ctx(db, { sourceX: 0.9, expectedRevisionId: baseToken }), "room-a", id, allowAdmin,
  );
  assert.equal(stale.status, 409, "a card still showing the published revision is stale");

  const fresh = await updateRoomHotspot(
    ctx(db, { sourceX: 0.9, expectedRevisionId: draftToken }), "room-a", id, allowAdmin,
  );
  assert.equal(fresh.status, 200);
  const snapshot = JSON.parse(
    (db.prepare("SELECT snapshot_json FROM photo_hotspot_drafts WHERE mapping_id = ?").get(id) as any).snapshot_json,
  );
  assert.equal(snapshot.sourceX, 0.9);
  const guestRow = db.prepare("SELECT source_x FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(guestRow.source_x, 0.42, "the published row still serves guests");
});

test("deletion is CAS-guarded and a stale card stages nothing", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const token = latestRevision(db, id);
  await editPin(db, id, { sourceX: 0.7 });

  const stale = await deleteRoomHotspot(
    ctx(db, { expectedRevisionId: token }), "room-a", id, allowAdmin,
  );
  assert.equal(stale.status, 409);
  assert.equal((await jsonBody(stale)).error, "stale_mapping");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_deletions").get()!.n, 0);

  const fresh = await removePin(db, id);
  assert.equal(fresh.status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_deletions").get()!.n, 1);
});

test("a pin with a staged removal cannot be edited until the removal is rolled back", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, id);

  const blocked = await editPin(db, id, { sourceX: 0.9 });
  assert.equal(blocked.status, 409);
  assert.equal((await jsonBody(blocked)).error, "deletion_pending");

  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }), "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 200);
  const edited = await editPin(db, id, { sourceX: 0.9 });
  assert.equal(edited.status, 200);
});

test("update and delete require an explicit expected revision", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const blindUpdate = await updateRoomHotspot(ctx(db, { sourceX: 0.6 }), "room-a", id, allowAdmin);
  assert.equal(blindUpdate.status, 428);
  assert.equal((await jsonBody(blindUpdate)).error, "reload_required");
  const blindDelete = await deleteRoomHotspot(ctx(db), "room-a", id, allowAdmin);
  assert.equal(blindDelete.status, 428);
  assert.equal((await jsonBody(blindDelete)).error, "reload_required");
});

test("an edit cannot rebind the pin's placement or immutable source version", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  for (const forbidden of [
    { sourceVersionId: "v-2" },
    { placementId: "place-2" },
    { mediaAssetId: "media-dup" },
    { sourceWidth: 999 },
  ]) {
    const res = await updateRoomHotspot(
      ctx(db, { ...forbidden, expectedRevisionId: latestRevision(db, id) }), "room-a", id, allowAdmin,
    );
    assert.equal(res.status, 400, `must reject ${JSON.stringify(forbidden)}`);
  }
  const row = db.prepare(
    "SELECT placement_id, source_version_id, source_width FROM photo_hotspot_mappings WHERE id = ?",
  ).get(id) as any;
  assert.equal(row.placement_id, "place-1");
  assert.equal(row.source_version_id, "v-1");
  assert.equal(row.source_width, 1200, "dimensions come from the immutable version row");
});

test("geometry edits and creates against a superseded source version are rejected", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const revisionsBefore = (db.prepare(
    "SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions WHERE mapping_id = ?",
  ).get(id) as any).n;

  setCurrentVersion(db, "v-2");
  const staleEdit = await updateRoomHotspot(
    ctx(db, { sourceX: 0.5, expectedRevisionId: latestRevision(db, id) }), "room-a", id, allowAdmin,
  );
  assert.equal(staleEdit.status, 409);
  assert.equal((await jsonBody(staleEdit)).error, "stale_source_version");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions WHERE mapping_id = ?").get(id) as any).n,
    revisionsBefore,
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()!.n, 0);

  const staleCreate = await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  assert.equal(staleCreate.status, 409);
  assert.equal((await jsonBody(staleCreate)).error, "stale_source_version");

  // Carrying the pin to v-2 through replacement re-enables editing.
  db.exec("UPDATE media_version_fingerprints SET sha256 = 'hash-1' WHERE version_id = 'v-2'");
  await applyHotspotReplacement(ctx(db, replacementInput({
    approveReview: true,
    cropBefore: { left: 0, top: 0, width: 1, height: 1 },
    cropAfter: { left: 0, top: 0, width: 1, height: 1 },
  })), "room-a", allowAdmin);
  const carried = await updateRoomHotspot(
    ctx(db, { sourceX: 0.55, expectedRevisionId: latestRevision(db, id) }), "room-a", id, allowAdmin,
  );
  assert.equal(carried.status, 200);
});

test("publish rejects geometry authored on a superseded source version", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  setCurrentVersion(db, "v-2");

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);
  assert.equal((await jsonBody(blocked)).error, "stale_source_version");
  const row = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(row.status, "draft", "nothing may be published while geometry is stale");

  setCurrentVersion(db, "v-1");
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
});

test("review approval is revisioned and unlocks an atomic publish", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  await editPin(db, id, { reviewState: "pending", sourceX: 0.3 });

  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);

  const approved = await editPin(db, id, { reviewState: "approved" });
  assert.equal(approved.status, 200);
  const published = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(published.status, 200);
  const row = db.prepare("SELECT status, review_state, source_x FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(row.status, "published");
  assert.equal(row.review_state, "approved");
  assert.equal(row.source_x, 0.3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()!.n, 0);
  const actions = (db.prepare(
    "SELECT action FROM photo_hotspot_mapping_revisions WHERE mapping_id = ? ORDER BY rowid",
  ).all(id) as Array<{ action: string }>).map((revision) => revision.action);
  assert.deepEqual(actions, ["create", "review", "review", "publish"]);
});

test("a concurrent edit between preflight and the publish batch blocks it atomically", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  // Simulate an editor committing a revision after the publish preflight read
  // but before the guarded batch runs.
  let injected = false;
  const baseAdapter = d1(db);
  const racingAdapter = {
    ...baseAdapter,
    async batch(statements: any[]) {
      if (!injected) {
        injected = true;
        db.exec(`INSERT INTO photo_hotspot_mapping_revisions
          (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           action, snapshot_json, actor, note)
          VALUES ('racer-rev','${TENANT}','${created.mapping.id}','media-1','v-1','v-1',
                  'review','{}','racer','review')`);
      }
      return baseAdapter.batch(statements);
    },
  };
  const racingCtx: HotspotAdminCtx = {
    request: new Request("https://example.test/api/admin/rooms/room-a/hotspots/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mediaAssetId: "media-1", placementId: "place-1" }),
    }),
    env: { DB: racingAdapter, TENANT_ID: TENANT } as any,
    waitUntil: () => {},
  };
  const blocked = await publishRoomHotspots(racingCtx, "room-a", allowAdmin);
  assert.equal(blocked.status, 409);
  assert.equal((await jsonBody(blocked)).error, "stale_publish", "a concurrent edit is not a review block");
  const row = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(row.status, "draft", "nothing may publish when an edit raced the batch");
});

/** Adapter that advances the asset's current version right before a batch runs. */
function advancingAdapter(db: DatabaseSync, versionId = "v-2") {
  const baseAdapter = d1(db);
  let advanced = false;
  return {
    ...baseAdapter,
    async batch(statements: any[]) {
      if (!advanced) {
        advanced = true;
        db.prepare("UPDATE media_asset_metadata SET current_version_id = ? WHERE media_asset_id = 'media-1'")
          .run(versionId);
      }
      return baseAdapter.batch(statements);
    },
  };
}

function racingCtx(adapter: any, path: string, body?: unknown): HotspotAdminCtx {
  return {
    request: new Request(`https://example.test${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env: { DB: adapter, TENANT_ID: TENANT } as any,
    waitUntil: () => {},
  };
}

test("a version advance between preflight and the create batch is rejected", async () => {
  const db = makeDb();
  const adapter = advancingAdapter(db);
  const res = await createRoomHotspot(
    racingCtx(adapter, "/api/admin/rooms/room-a/hotspots", createInput()), "room-a", allowAdmin,
  );
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "stale_source_version");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mappings").get()!.n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions").get()!.n, 0);
});

test("a version advance between preflight and the edit batch is rejected", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const token = latestRevision(db, id);
  const adapter = advancingAdapter(db);
  const res = await updateRoomHotspot(
    racingCtx(adapter, `/api/admin/rooms/room-a/hotspots/${id}`, { sourceX: 0.6, expectedRevisionId: token }),
    "room-a", id, allowAdmin,
  );
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "stale_source_version");
  assert.equal(latestRevision(db, id), token, "a rejected edit writes no revision");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()!.n, 0);
});

test("a version advance between preflight and the publish batch is rejected", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const adapter = advancingAdapter(db);
  const res = await publishRoomHotspots(
    racingCtx(adapter, "/api/admin/rooms/room-a/hotspots/publish", { mediaAssetId: "media-1", placementId: "place-1" }),
    "room-a", allowAdmin,
  );
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "stale_source_version");
  const row = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(row.status, "draft", "nothing may publish after a version advance");
});

test("a published deletion invalidates its staging token and the pin stays deleted", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, id);
  const stagingToken = latestRevision(db, id);
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);

  assert.equal(
    (db.prepare("SELECT review_reason FROM photo_hotspot_mappings WHERE id = ?").get(id) as any).review_reason,
    "deleted",
  );
  assert.notEqual(latestRevision(db, id), stagingToken, "publishing a deletion appends a revision");

  const revived = await updateRoomHotspot(
    ctx(db, { reviewReason: null, reviewState: "approved", expectedRevisionId: stagingToken }),
    "room-a", id, allowAdmin,
  );
  assert.equal(revived.status, 409);
  assert.equal((await jsonBody(revived)).error, "mapping_deleted");
  assert.equal(
    (db.prepare("SELECT review_reason FROM photo_hotspot_mappings WHERE id = ?").get(id) as any).review_reason,
    "deleted",
  );
});

test("the revision token uses insertion order, matching the list endpoint", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  // A later revision whose wall-clock timestamp is earlier must still win.
  db.exec(`INSERT INTO photo_hotspot_mapping_revisions
    (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
     action, snapshot_json, actor, note, created_at)
    VALUES ('late-rev','${TENANT}','${id}','media-1','v-1','v-1',
            'review','{}','racer','review','2000-01-01 00:00:00')`);
  const listed = await jsonBody(await listRoomHotspots(ctx(db), "room-a", allowViewer));
  assert.equal(listed.items[0].latestRevisionId, "late-rev");
  const edited = await updateRoomHotspot(
    ctx(db, { sourceX: 0.5, expectedRevisionId: "late-rev" }), "room-a", id, allowAdmin,
  );
  assert.equal(edited.status, 200, "the listed token must be accepted by the guard");
});

test("rollback commits the restore and overlay cleanup in one batch", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, created.mapping.id);

  const baseAdapter = d1(db);
  let batches = 0;
  const countingAdapter = {
    ...baseAdapter,
    async batch(statements: any[]) {
      batches += 1;
      return baseAdapter.batch(statements);
    },
  };
  const rolled = await rollbackRoomHotspots(
    racingCtx(countingAdapter, "/api/admin/rooms/room-a/hotspots/rollback", {
      mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1",
    }),
    "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 200);
  assert.equal(batches, 1, "restore and cleanup must be one transaction");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_deletions").get()!.n, 0);
});

test("replacement apply rejects a target that is not the current version", async () => {
  const db = makeDb();
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  const res = await applyHotspotReplacement(ctx(db, replacementInput()), "room-a", allowAdmin);
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "stale_source_version");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()!.n, 0);
});

test("a concurrent revision blocks the replacement batch atomically", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  setCurrentVersion(db, "v-2");
  const baseAdapter = d1(db);
  let injected = false;
  const racingAdapter = {
    ...baseAdapter,
    async batch(statements: any[]) {
      if (!injected) {
        injected = true;
        db.exec(`INSERT INTO photo_hotspot_mapping_revisions
          (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           action, snapshot_json, actor, note)
          VALUES ('racer-rev','${TENANT}','${created.mapping.id}','media-1','v-1','v-1',
                  'review','{}','racer','review')`);
      }
      return baseAdapter.batch(statements);
    },
  };
  const res = await applyHotspotReplacement(
    racingCtx(racingAdapter, "/api/admin/rooms/room-a/hotspots/apply", replacementInput()),
    "room-a", allowAdmin,
  );
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "concurrent_change");
  const row = db.prepare("SELECT source_version_id, status FROM photo_hotspot_mappings WHERE id = ?")
    .get(created.mapping.id) as any;
  assert.equal(row.source_version_id, "v-1", "the stale plan must not be applied");
});

test("publish rejects an already-published pin left on a superseded version", async () => {
  const db = makeDb();
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);

  setCurrentVersion(db, "v-2");
  const second = await jsonBody(await createRoomHotspot(
    ctx(db, createInput({ sourceVersionId: "v-2", sourceX: 0.2, displayOrder: 1 })), "room-a", allowAdmin,
  ));
  const blocked = await publishRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin,
  );
  assert.equal(blocked.status, 409);
  assert.equal((await jsonBody(blocked)).error, "stale_source_version");
  const row = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(second.mapping.id) as any;
  assert.equal(row.status, "draft", "a stale sibling blocks the whole publish");
});

test("rollback rejects a target that is not the current version", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  setCurrentVersion(db, "v-2");
  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }), "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 409);
  assert.equal((await jsonBody(rolled)).error, "stale_source_version");
  const row = db.prepare("SELECT source_version_id FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(row.source_version_id, "v-1", "rollback must not restore geometry in a stale space");
});

test("a version change between preflight and the rollback batch is rejected", async () => {
  const db = makeDb();
  db.exec(`INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url)
    VALUES ('v-3','media-1',3,'sq-3','https://cdn/one?width=2000')`);
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  await removePin(db, created.mapping.id);
  const revisionsBefore = (db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions").get() as any).n;

  const adapter = advancingAdapter(db, "v-3");
  const rolled = await rollbackRoomHotspots(
    racingCtx(adapter, "/api/admin/rooms/room-a/hotspots/rollback", {
      mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1",
    }),
    "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 409);
  assert.equal((await jsonBody(rolled)).error, "stale_source_version");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_deletions").get()!.n, 1, "cleanup must not run");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions").get() as any).n,
    revisionsBefore, "no rollback revision may be written",
  );
});

test("a version change between preflight and the replacement batch is rejected", async () => {
  const db = makeDb();
  db.exec(`INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url)
    VALUES ('v-3','media-1',3,'sq-3','https://cdn/one?width=2000')`);
  await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin);
  setCurrentVersion(db, "v-2");
  const adapter = advancingAdapter(db, "v-3");
  const res = await applyHotspotReplacement(
    racingCtx(adapter, "/api/admin/rooms/room-a/hotspots/apply", replacementInput()),
    "room-a", allowAdmin,
  );
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "stale_source_version");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()!.n, 0);
});

test("rollback refuses a concurrent edit committed in its batch", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);

  const baseAdapter = d1(db);
  let injected = false;
  const racingAdapter = {
    ...baseAdapter,
    async batch(statements: any[]) {
      if (!injected) {
        injected = true;
        db.exec(`INSERT INTO photo_hotspot_mapping_revisions
          (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           action, snapshot_json, actor, note)
          VALUES ('racer-rev','${TENANT}','${created.mapping.id}','media-1','v-1','v-1',
                  'review','{}','racer','review')`);
      }
      return baseAdapter.batch(statements);
    },
  };
  const rolled = await rollbackRoomHotspots(
    racingCtx(racingAdapter, "/api/admin/rooms/room-a/hotspots/rollback", {
      mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1",
    }),
    "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 409);
  assert.equal((await jsonBody(rolled)).error, "concurrent_change");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions WHERE action = 'rollback'").get()!.n, 0);
  const row = db.prepare("SELECT status, source_x FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(row.status, "published", "no mapping may be restored");
  assert.equal(row.source_x, 0.42);
});

test("rollback refuses a concurrent staged deletion", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  await publishRoomHotspots(ctx(db, { mediaAssetId: "media-1", placementId: "place-1" }), "room-a", allowAdmin);
  const snapshot = JSON.stringify({
    id: created.mapping.id, tenantId: TENANT, mediaAssetId: "media-1", placementId: "place-1",
    targetTable: "room_types", targetId: "room-a", amenityId: "tub", sourceX: 0.42, sourceY: 0.58,
    sourceVersionId: "v-1", sourceWidth: 1200, sourceHeight: 800, exifOrientation: 1,
    cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null, displayOrder: 0,
    status: "published", reviewState: "approved", reviewReason: null,
    derivedFrom: null, duplicateOf: null,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  });

  const baseAdapter = d1(db);
  let injected = false;
  const racingAdapter = {
    ...baseAdapter,
    async batch(statements: any[]) {
      if (!injected) {
        injected = true;
        db.exec(`INSERT INTO photo_hotspot_deletions (mapping_id, tenant_id, media_asset_id, snapshot_json, note)
          VALUES ('${created.mapping.id}','${TENANT}','media-1','${snapshot.replaceAll("'", "''")}','racer')`);
        db.exec(`INSERT INTO photo_hotspot_mapping_revisions
          (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           action, snapshot_json, actor, note)
          VALUES ('racer-rev','${TENANT}','${created.mapping.id}','media-1','v-1','v-1',
                  'review','{}','racer','review')`);
      }
      return baseAdapter.batch(statements);
    },
  };
  const rolled = await rollbackRoomHotspots(
    racingCtx(racingAdapter, "/api/admin/rooms/room-a/hotspots/rollback", {
      mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1",
    }),
    "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 409);
  assert.equal((await jsonBody(rolled)).error, "concurrent_change");
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_deletions WHERE note = 'racer'").get()!.n,
    1, "a concurrently staged deletion must survive the rollback",
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions WHERE action = 'rollback'").get()!.n, 0);
});

test("rollback selects the newest snapshot by insertion order, not timestamp", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const id = created.mapping.id;
  const base = db.prepare(
    "SELECT * FROM photo_hotspot_mapping_revisions WHERE mapping_id = ? ORDER BY rowid LIMIT 1",
  ).get(id) as any;
  // Insert a newer snapshot with an OLDER wall-clock timestamp, after an older
  // snapshot with a newer timestamp.
  db.exec(`INSERT INTO photo_hotspot_mapping_revisions
    (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
     action, snapshot_json, actor, note, created_at)
    SELECT 'clock-newer', tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           'review', json_set(snapshot_json, '$.sourceX', 0.22, '$.reviewState', 'none'),
           'racer', 'review', '2030-01-01 00:00:00'
    FROM photo_hotspot_mapping_revisions WHERE id = '${base.id}'`);
  db.exec(`INSERT INTO photo_hotspot_mapping_revisions
    (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
     action, snapshot_json, actor, note, created_at)
    SELECT 'clock-older', tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           'review', json_set(snapshot_json, '$.sourceX', 0.11, '$.reviewState', 'none'),
           'racer', 'review', '2000-01-01 00:00:00'
    FROM photo_hotspot_mapping_revisions WHERE id = '${base.id}'`);

  const rolled = await rollbackRoomHotspots(
    ctx(db, { mediaAssetId: "media-1", placementId: "place-1", toVersionId: "v-1" }),
    "room-a", allowAdmin,
  );
  assert.equal(rolled.status, 200);
  const row = db.prepare("SELECT source_x FROM photo_hotspot_mappings WHERE id = ?").get(id) as any;
  assert.equal(row.source_x, 0.11, "the highest rowid wins even with an earlier created_at");
});

test("publish captures its watermark before reading the state it publishes", async () => {
  const db = makeDb();
  const created = await jsonBody(await createRoomHotspot(ctx(db, createInput()), "room-a", allowAdmin));
  const baseAdapter = d1(db);
  let injected = false;
  const racingAdapter = {
    ...baseAdapter,
    prepare(sql: string) {
      const statement = baseAdapter.prepare(sql);
      // An editor commits right after the gallery state is read. With the
      // watermark captured before the read this revision is newer than the
      // guard; captured after the read it would be laundered into the baseline.
      if (!injected && sql.includes("FROM photo_hotspot_mappings")
        && sql.includes("ORDER BY display_order, id")) {
        injected = true;
        db.exec(`INSERT INTO photo_hotspot_mapping_revisions
          (id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id,
           action, snapshot_json, actor, note)
          VALUES ('racer-rev','${TENANT}','${created.mapping.id}','media-1','v-1','v-1',
                  'review','{}','racer','review')`);
      }
      return statement;
    },
  };
  const res = await publishRoomHotspots(
    racingCtx(racingAdapter, "/api/admin/rooms/room-a/hotspots/publish", {
      mediaAssetId: "media-1", placementId: "place-1",
    }),
    "room-a", allowAdmin,
  );
  assert.equal(res.status, 409);
  assert.equal((await jsonBody(res)).error, "stale_publish");
  const row = db.prepare("SELECT status FROM photo_hotspot_mappings WHERE id = ?").get(created.mapping.id) as any;
  assert.equal(row.status, "draft", "nothing may publish when an edit lands after the reads");
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_mapping_revisions WHERE action = 'publish'").get()!.n,
    0,
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM photo_hotspot_drafts").get()!.n, 0);
});
