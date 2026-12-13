// COW-73: tenant-scoped amenity admin reads and the publish-time write-through
// into canonical D1 records. Drafts must never change what guests can read.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  createEditorDraft,
  publishEditorItem,
  rollbackEditorItem,
  saveEditorDraft,
  type Authorize,
  type EditorCtx,
} from "../worker/content-editor.ts";
import {
  getRoomAmenities,
  listAdminAmenities,
  type RoomAmenitiesAuthorize,
  type RoomAmenitiesCtx,
} from "../worker/room-amenities.ts";
import { loadPublishedCollection } from "../worker/content-provider.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "migration-history/0001-0031/0001_init.sql",
    "migration-history/0001-0031/0002_module_list_indexes.sql",
    "migration-history/0001-0031/0003_property_scoped_contracts.sql",
    "migration-history/0001-0031/0004_published_snapshots.sql",
    "migration-history/0001-0031/0005_media_registry.sql",
    "migration-history/0001-0031/0006_working_revision_pointer.sql",
    "migration-history/0001-0031/0007_amenity_editorial.sql",
    "migration-history/0001-0031/0012_editorial_publication_state.sql",
  ]) db.exec(read(file));
  db.exec(read("migration-history/0001-0031/0028_content_item_wordsmith_metadata.sql"));
  db.exec("ALTER TABLE audit_log RENAME TO audit_logs");
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}','${TENANT}','Urban Cowboy'), ('${OTHER}','${OTHER}','Other');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('catskills','${TENANT}','catskills','Catskills');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-a','${TENANT}','catskills','mews-a','Suite A','suite-a',1),
      ('room-b','${TENANT}','catskills','mews-b','Suite B','suite-b',2),
      ('room-other','${OTHER}',NULL,'mews-other','Other Suite','other-suite',1);
    INSERT INTO amenities (id, tenant_id, name, image_name, image_path, sort_order) VALUES
      ('tub','${TENANT}','Copper Tub',NULL,NULL,1),
      ('speaker','${TENANT}','Marshall Speaker',NULL,NULL,2),
      ('other-amenity','${OTHER}','Foreign Amenity',NULL,NULL,1);
    INSERT INTO amenity_editorial (amenity_id, tenant_id, short_name, short_description, long_description, active) VALUES
      ('tub','${TENANT}','Tub','Soak','Long soak',1),
      ('speaker','${TENANT}','Speaker',NULL,NULL,1);
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded) VALUES
      ('room-a','tub',0,0), ('room-a','speaker',1,1), ('room-b','tub',0,0);
  `);
  // Promote pre-redesign fixture values to the canonical amenities columns.
  db.exec(`
    ALTER TABLE amenities ADD COLUMN short_name TEXT;
    ALTER TABLE amenities ADD COLUMN short_description TEXT;
    ALTER TABLE amenities ADD COLUMN long_description TEXT;
    ALTER TABLE amenities ADD COLUMN active INTEGER;
    ALTER TABLE amenities ADD COLUMN updated_at TEXT;
    UPDATE amenities SET
      short_name=(SELECT e.short_name FROM amenity_editorial e WHERE e.amenity_id=amenities.id),
      short_description=(SELECT e.short_description FROM amenity_editorial e WHERE e.amenity_id=amenities.id),
      long_description=(SELECT e.long_description FROM amenity_editorial e WHERE e.amenity_id=amenities.id),
      active=COALESCE((SELECT e.active FROM amenity_editorial e WHERE e.amenity_id=amenities.id),1);
  `);
  // This fixture selects legacy migrations; mirror the canonical post-0030 table name.
  db.exec("ALTER TABLE amenities RENAME TO amenities_features");
  db.exec("ALTER TABLE amenities_features ADD COLUMN is_global INTEGER NOT NULL DEFAULT 1");
  db.exec("ALTER TABLE amenities_features ADD COLUMN icon_id TEXT");
  db.exec("ALTER TABLE amenities_features ADD COLUMN category_id TEXT");
  db.exec("CREATE TABLE amenity_feature_locations(tenant_id TEXT,amenities_features_id TEXT,location_id TEXT,enabled INTEGER DEFAULT 1)");
  db.exec("CREATE TABLE amenity_registry_assertions(valid INTEGER NOT NULL CHECK(valid=1)); CREATE TABLE amenity_registry_revision(id INTEGER PRIMARY KEY, revision INTEGER NOT NULL); INSERT INTO amenity_registry_revision VALUES(1,0)");
  db.exec("CREATE TABLE IF NOT EXISTS editorial_entity_links (tenant_id TEXT NOT NULL, content_item_id TEXT NOT NULL, kind TEXT NOT NULL, group_location_id TEXT, location_id TEXT, building_id TEXT, room_type_id TEXT, room_type_group_id TEXT, amenity_id TEXT, policy_definition_id TEXT, activity_id TEXT, rate_id TEXT, extra_id TEXT, outlet_id TEXT, event_id TEXT, upgrade_id TEXT, icon_id TEXT, rate_theme_id TEXT, setting_id TEXT, copy_id TEXT, updated_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (tenant_id, content_item_id), FOREIGN KEY (tenant_id) REFERENCES tenants(id), FOREIGN KEY (content_item_id) REFERENCES content_items(id) ON DELETE CASCADE)");
  db.exec(`
    UPDATE amenities_features SET category_id = 'rooms' WHERE id IN ('tub', 'speaker', 'other-amenity');
    INSERT INTO amenities_features (id, tenant_id, name, image_name, image_path, sort_order, short_name, short_description, long_description, active, is_global, category_id) VALUES
      ('fire-pit','${TENANT}','Fire Pit',NULL,NULL,3,'Fire Pit','Outdoor fire pit','Cozy outdoor fire pit',1,1,'property'),
      ('saloon-bar','${TENANT}','Saloon Bar',NULL,NULL,4,'Saloon Bar','Signature cocktails','Full service cocktail saloon',1,1,'outlet'),
      ('swimming-hole','${TENANT}','Swimming Hole',NULL,NULL,5,'Swimming Hole','Natural pond','Natural swimming pond',1,1,'location'),
      ('custom-service','${TENANT}','Custom Concierge',NULL,NULL,6,'Custom Concierge','Personal arrangements','Dedicated stay concierge',1,1,'other');
  `);
  return db;
}

function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() {
          db.prepare(sql).run(...params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        },
      };
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        const results = statements.map((s) => {
          db.prepare(s.sql).run(...s.params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        });
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

const viewer = {
  sub: "viewer-1", email: "viewer@example.test", groups: [], roles: ["viewer"] as ("viewer" | "admin")[], authorizedProperties: "all" as const,
  tenantId: TENANT,
};
const admin = { ...viewer, sub: "admin-1", email: "admin@example.test", roles: ["viewer", "admin"] as ("viewer" | "admin")[] };
const noTenant = { ...viewer, tenantId: "" };

const allowViewer: RoomAmenitiesAuthorize = async (_r, _e, role) =>
  role === "viewer" ? viewer : new Response("denied", { status: 403 });
const allowAdmin: Authorize = async (_r, _e, role) =>
  role === "admin" ? admin : new Response("denied", { status: 403 });
const deny: RoomAmenitiesAuthorize = async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
const allowNoTenant: RoomAmenitiesAuthorize = async () => noTenant;

function readCtx(db: DatabaseSync, path = "https://example.test/api/admin/amenities"): RoomAmenitiesCtx {
  return { request: new Request(path), env: { DB: d1(db) } as any, waitUntil: () => {} };
}
function writeCtx(db: DatabaseSync, body: unknown): EditorCtx {
  return {
    request: new Request("https://example.test/api/content/editor/items", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
    env: { DB: d1(db) } as any,
    waitUntil: () => {},
  };
}
const jsonBody = async (res: Response): Promise<any> => res.json();

test("amenity catalog and room assignments are viewer-readable and fail closed", async () => {
  const db = makeDb();
  assert.equal((await listAdminAmenities(readCtx(db), deny)).status, 401);
  assert.equal((await listAdminAmenities(readCtx(db), allowNoTenant)).status, 503);

  const catalog = await jsonBody(await listAdminAmenities(readCtx(db), allowViewer));
  assert.equal(catalog.items.length, 6); // only this tenant's amenities across categories
  const tub = catalog.items.find((item: any) => item.id === "tub");
  assert.equal(tub.shortName, "Tub");
  assert.equal(tub.shortDescription, "Soak");
  assert.equal(tub.status, null);
  assert.equal(tub.categoryId, "rooms");
  assert.equal(tub.category, "rooms");

  const speaker = catalog.items.find((item: any) => item.id === "speaker");
  assert.equal(speaker.categoryId, "rooms");

  const firePit = catalog.items.find((item: any) => item.id === "fire-pit");
  assert.equal(firePit.categoryId, "property");

  const saloonBar = catalog.items.find((item: any) => item.id === "saloon-bar");
  assert.equal(saloonBar.categoryId, "outlet");

  const swimmingHole = catalog.items.find((item: any) => item.id === "swimming-hole");
  assert.equal(swimmingHole.categoryId, "location");

  const customService = catalog.items.find((item: any) => item.id === "custom-service");
  assert.equal(customService.categoryId, "other");

  // Verify foreign tenant isolation: other-amenity not present
  assert.equal(catalog.items.some((item: any) => item.id === "other-amenity"), false);

  assert.equal((await getRoomAmenities(readCtx(db, "https://example.test/api/admin/rooms/room-other/amenities"), "room-other", allowViewer)).status, 404);
  const room = await jsonBody(await getRoomAmenities(readCtx(db, "https://example.test/api/admin/rooms/room-a/amenities"), "room-a", allowViewer));
  assert.equal(room.items.length, 2);
  assert.deepEqual(room.items.map((item: any) => item.amenityId), ["tub", "speaker"]);
  assert.deepEqual(room.items.map((item: any) => item.displayOrder), [0, 1]);
  assert.equal(room.items[1].excluded, true); // restricted-amenity-ids -> excluded
  assert.equal(room.items[1].active, true);
});

test("room assignment drafts do not change published rows until publish, and rollback restores them", async () => {
  const db = makeDb();
  const body = {
    kind: "room_amenities", slug: "room-a",
    payload: { items: [{ amenityId: "speaker", displayOrder: 0, excluded: false }] },
    entityLink: { roomTypeId: "room-a" },
  };
  const created = await jsonBody(await createEditorDraft(writeCtx(db, body), allowAdmin));
  assert.equal(created.status, "draft");

  // Still the seeded published state while only a draft exists.
  let published = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "roomAmenities");
  const suiteA = published.find((record) => record.id === "room-a")!;
  assert.equal((suiteA.payload.amenities as any[]).length, 2);

  const pub = await jsonBody(await publishEditorItem(writeCtx(db, {}), created.id, allowAdmin));
  assert.equal(pub.status, "published");
  assert.equal(pub.amenitySnapshotsRefreshed, true);
  published = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "roomAmenities");
  const after = published.find((record) => record.id === "room-a")!;
  assert.deepEqual((after.payload.amenities as any[]).map((a: any) => a.amenityId), ["speaker"]);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM room_type_amenities WHERE room_type_id='room-a'").get() as any).n, 1);

  // A further draft is visible to the editor but not to guests.
  const saved = await jsonBody(await saveEditorDraft(writeCtx(db, {
    payload: { items: [{ amenityId: "tub", displayOrder: 0, excluded: true }] },
    expectedRevisionId: pub.revisionId,
  }), created.id, allowAdmin));
  assert.equal(saved.snapshotRefreshed, false);
  assert.notEqual(saved.revisionId, pub.revisionId);
  const room = await jsonBody(await getRoomAmenities(readCtx(db, "https://example.test/api/admin/rooms/room-a/amenities"), "room-a", allowViewer));
  assert.equal(room.hasUnpublishedDraft, true);
  assert.deepEqual(room.draft.items.map((item: any) => item.amenityId), ["tub"]);
  assert.deepEqual(room.items.map((item: any) => item.amenityId), ["speaker"]);

  const rolled = await jsonBody(await rollbackEditorItem(writeCtx(db, { revisionId: pub.revisionId }), created.id, allowAdmin));
  assert.equal(rolled.status, "published");
  published = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "roomAmenities");
  const restored = published.find((record) => record.id === "room-a")!;
  assert.deepEqual((restored.payload.amenities as any[]).map((a: any) => a.amenityId), ["speaker"]);
});

test("amenity content publish updates canonical editorial, icon and snapshot", async () => {
  const db = makeDb();
  const created = await jsonBody(await createEditorDraft(writeCtx(db, {
    kind: "amenity_content", slug: "tub",
    payload: {
      shortName: "Bath", shortDescription: "New short", longDescription: "New long",
      imagePath: "assets/icons/icons-simple/marshall_speaker.svg", imageName: null, active: false,
    },
    entityLink: { amenityId: "tub" },
  }), allowAdmin));
  const pub = await jsonBody(await publishEditorItem(writeCtx(db, {}), created.id, allowAdmin));
  assert.equal(pub.status, "published");

  const editorial = db.prepare("SELECT short_name, short_description, long_description, active FROM amenities_features WHERE id='tub'").get() as any;
  assert.equal(editorial.short_name, "Bath");
  assert.equal(editorial.short_description, "New short");
  assert.equal(editorial.long_description, "New long");
  assert.equal(editorial.active, 0);
  const amenity = db.prepare("SELECT image_path, image_name FROM amenities_features WHERE id='tub'").get() as any;
  assert.equal(amenity.image_path, "assets/icons/icons-simple/marshall_speaker.svg");
  assert.equal(amenity.image_name, null);

  const published = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "amenities");
  const tub = published.find((record) => record.id === "tub")!;
  assert.equal((tub.payload as any).shortName, "Bath");
  assert.equal((tub.payload as any).active, false);
  const roomDocs = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "roomAmenities");
  const suiteA = roomDocs.find((record) => record.id === "room-a")!;
  assert.equal(((suiteA.payload.amenities as any[]).some((a) => a.amenityId === "tub")), false); // inactive hidden
});

test("invalid amenity documents and cross-tenant ids are rejected", async () => {
  const db = makeDb();
  const badIcon = await createEditorDraft(writeCtx(db, {
    kind: "amenity_content", slug: "tub",
    payload: { shortName: "Tub", shortDescription: null, longDescription: null, imagePath: "https://evil.test/x.svg", imageName: null, active: true },
    entityLink: { amenityId: "tub" },
  }), allowAdmin);
  assert.equal(badIcon.status, 400);

  const duplicate = await createEditorDraft(writeCtx(db, {
    kind: "room_amenities", slug: "room-a",
    payload: { items: [
      { amenityId: "tub", displayOrder: 0, excluded: false },
      { amenityId: "tub", displayOrder: 1, excluded: false },
    ] },
    entityLink: { roomTypeId: "room-a" },
  }), allowAdmin);
  assert.equal(duplicate.status, 400);

  const foreign = await createEditorDraft(writeCtx(db, {
    kind: "room_amenities", slug: "room-a",
    payload: { items: [{ amenityId: "other-amenity", displayOrder: 0, excluded: false }] },
    entityLink: { roomTypeId: "room-a" },
  }), allowAdmin);
  assert.equal(foreign.status, 201);
  const published = await publishEditorItem(writeCtx(db, {}), (await jsonBody(foreign)).id, allowAdmin);
  assert.equal(published.status, 400);
  assert.match(await published.text(), /amenity_not_in_tenant/);
});
