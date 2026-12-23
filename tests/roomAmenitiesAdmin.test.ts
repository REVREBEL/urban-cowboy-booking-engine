// COW-73: tenant-scoped amenity admin reads and the publish-time write-through
// into canonical D1 records. Drafts must never change what guests can read.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  archiveBatchStatements,
  archiveEditorItem,
  commitEditorRevision,
  createEditorDraft,
  observeEditorPointers,
  publishEditorItem,
  rollbackEditorItem,
  saveEditorDraft,
  type Authorize,
  type EditorCtx,
} from "../worker/content-editor.ts";
import { amenityWriteThrough } from "../worker/amenity-publication.ts";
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
  // COW-151: apply the canonical production chain (migrations/0001-0009 per
  // migrations/manifest.json) so the schema matches the deployed D1 exactly —
  // including amenity_feature_locations.amenity_feature_id. The archived
  // 0001-0031 lineage used amenities_features_id and no longer matches prod.
  const manifest = JSON.parse(read("migrations/manifest.json"));
  for (const entry of manifest.migrations as { file: string }[]) {
    db.exec(read(`migrations/${entry.file}`));
  }
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('urban-cowboy','urban-cowboy','Urban Cowboy'), ('other-property','other-property','Other');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('catskills','urban-cowboy','catskills','Catskills');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-a','urban-cowboy','catskills','mews-a','Suite A','suite-a',1),
      ('room-b','urban-cowboy','catskills','mews-b','Suite B','suite-b',2),
      ('room-other','other-property',NULL,'mews-other','Other Suite','other-suite',1);
    INSERT INTO amenities_features (id, tenant_id, name, image_name, image_path, sort_order, short_name, short_description, long_description, active, is_global, category_id) VALUES
      ('tub','urban-cowboy','Copper Tub',NULL,NULL,1,'Tub','Soak','Long soak',1,1,'rooms'),
      ('speaker','urban-cowboy','Marshall Speaker',NULL,NULL,2,'Speaker',NULL,NULL,1,1,'rooms'),
      ('other-amenity','other-property','Foreign Amenity',NULL,NULL,1,NULL,NULL,NULL,1,1,'rooms'),
      ('fire-pit','urban-cowboy','Fire Pit',NULL,NULL,3,'Fire Pit','Outdoor fire pit','Cozy outdoor fire pit',1,1,'property'),
      ('saloon-bar','urban-cowboy','Saloon Bar',NULL,NULL,4,'Saloon Bar','Signature cocktails','Full service cocktail saloon',1,1,'outlet'),
      ('swimming-hole','urban-cowboy','Swimming Hole',NULL,NULL,5,'Swimming Hole','Natural pond','Natural swimming pond',1,1,'location'),
      ('custom-service','urban-cowboy','Custom Concierge',NULL,NULL,6,'Custom Concierge','Personal arrangements','Dedicated stay concierge',1,1,'other');
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded) VALUES
      ('room-a','tub',0,0), ('room-a','speaker',1,1), ('room-b','tub',0,0);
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

  // Archived amenity drops out of guest-facing amenities snapshot
  const published = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "amenities");
  assert.equal(published.find((record) => record.id === "tub"), undefined);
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

// COW-151 review (PR #565): publish/rollback commits are compare-and-swap
// guarded. A concurrent draft save, publish or rollback between observation
// and the atomic batch must leave zero partial writes — pointer, item state,
// audit and canonical write-through — and the loser gets a deterministic
// conflict instead of silently replacing newer work.
test("publish commit refuses a stale observation without partial writes", async () => {
  const db = makeDb();
  const created = await jsonBody(await createEditorDraft(writeCtx(db, {
    kind: "room_amenities", slug: "room-a",
    payload: { items: [{ amenityId: "tub", displayOrder: 0, excluded: false }] },
    entityLink: { roomTypeId: "room-a" },
  }), allowAdmin));

  // Editor A observes the pointer state it intends to publish.
  const stale = await observeEditorPointers(d1(db), TENANT, created.id);
  assert.equal(stale.current, null);
  assert.equal(stale.working, created.revisionId);

  // Editor B saves a newer draft, moving the working pointer (CAS-guarded).
  const saved = await jsonBody(await saveEditorDraft(writeCtx(db, {
    payload: { items: [{ amenityId: "speaker", displayOrder: 0, excluded: false }] },
    expectedRevisionId: created.revisionId,
  }), created.id, allowAdmin));
  assert.notEqual(saved.revisionId, created.revisionId);

  // Editor A's commit now runs against a moved pointer: nothing may change.
  const seeded = (db.prepare(
    "SELECT room_type_id, amenity_id, display_order, excluded FROM room_type_amenities WHERE room_type_id = 'room-a' ORDER BY display_order",
  ).all());
  const writeThrough = await amenityWriteThrough(
    d1(db), TENANT, "room_amenities", "room-a",
    JSON.stringify({ items: [{ amenityId: "tub", displayOrder: 0, excluded: false }] }),
    [TENANT, created.id, stale.current, stale.working, stale.status],
  );
  assert.ok(!("error" in writeThrough));
  const committed = await commitEditorRevision(d1(db), {
    tenantId: TENANT, itemId: created.id, actor: "editor-a",
    revisionId: created.revisionId, action: "content_published",
    auditMetadata: { revisionId: created.revisionId },
    observed: stale,
    writeThrough: writeThrough.statements,
  });
  assert.equal(committed, false, "a stale observation must not commit");
  const item = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(item.status, "draft");
  assert.equal(item.current_revision_id, null);
  const pointer = db.prepare(
    "SELECT working_revision_id FROM content_item_pointers WHERE tenant_id = ? AND content_item_id = ?",
  ).get(TENANT, created.id) as any;
  assert.equal(pointer.working_revision_id, saved.revisionId, "the newer draft survives");
  const audits = db.prepare(
    "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'content_published' AND target_id = ?",
  ).get(created.id) as any;
  assert.equal(audits.n, 0, "no audit for an uncommitted publish");
  const after = (db.prepare(
    "SELECT room_type_id, amenity_id, display_order, excluded FROM room_type_amenities WHERE room_type_id = 'room-a' ORDER BY display_order",
  ).all());
  assert.deepEqual(after, seeded, "canonical write-through is gated by the same comparison");

  // The same commit with a fresh observation succeeds and applies everything.
  const fresh = await observeEditorPointers(d1(db), TENANT, created.id);
  const ok = await commitEditorRevision(d1(db), {
    tenantId: TENANT, itemId: created.id, actor: "editor-b",
    revisionId: saved.revisionId, action: "content_published",
    auditMetadata: { revisionId: saved.revisionId },
    observed: fresh,
    writeThrough: [],
  });
  assert.equal(ok, true);
  const publishedItem = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(publishedItem.status, "published");
  assert.equal(publishedItem.current_revision_id, saved.revisionId);
  const publishAudit = db.prepare(
    "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'content_published' AND target_id = ?",
  ).get(created.id) as any;
  assert.equal(publishAudit.n, 1);
});

test("a rollback that lost the race cannot overwrite a newer publish", async () => {
  const db = makeDb();
  const created = await jsonBody(await createEditorDraft(writeCtx(db, {
    kind: "room_amenities", slug: "room-a",
    payload: { items: [{ amenityId: "tub", displayOrder: 0, excluded: false }] },
    entityLink: { roomTypeId: "room-a" },
  }), allowAdmin));
  // A rollback request observes the state before anything commits.
  const observed = await observeEditorPointers(d1(db), TENANT, created.id);

  // Another editor publishes first (the working revision becomes published).
  const published = await jsonBody(await publishEditorItem(writeCtx(db, {}), created.id, allowAdmin));
  assert.equal(published.status, "published");

  // The stale rollback commit must refuse: newer published data survives.
  const rolled = await commitEditorRevision(d1(db), {
    tenantId: TENANT, itemId: created.id, actor: "rollback-editor",
    revisionId: created.revisionId, action: "content_rolled_back",
    auditMetadata: { fromRevisionId: null, toRevisionId: created.revisionId },
    observed,
    writeThrough: [],
  });
  assert.equal(rolled, false);
  const item = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(item.status, "published");
  assert.equal(item.current_revision_id, published.revisionId);
  const pointer = db.prepare(
    "SELECT working_revision_id FROM content_item_pointers WHERE tenant_id = ? AND content_item_id = ?",
  ).get(TENANT, created.id) as any;
  assert.equal(pointer.working_revision_id, published.revisionId);
  const audits = db.prepare(
    "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'content_rolled_back' AND target_id = ?",
  ).get(created.id) as any;
  assert.equal(audits.n, 0);
});

// COW-151 review (PR #565, revrebel-chatgpt): archiveEditorItem sets
// status='archived' and deactivates canonical data WITHOUT moving either
// pointer. The observed-state CAS therefore includes the item status: a
// publish/rollback whose observation predates a concurrent archive must
// refuse (409) and leave the item archived with its canonical data
// deactivated. A fresh observation may still publish (restore) an archived
// item, preserving the existing recovery semantics.
test("a stale publish/rollback cannot resurrect an item archived after observation", async () => {
  const db = makeDb();
  const created = await jsonBody(await createEditorDraft(writeCtx(db, {
    kind: "room_amenities", slug: "room-a",
    payload: { items: [{ amenityId: "tub", displayOrder: 0, excluded: false }] },
    entityLink: { roomTypeId: "room-a" },
  }), allowAdmin));
  const first = await jsonBody(await publishEditorItem(writeCtx(db, {}), created.id, allowAdmin));
  assert.equal(first.status, "published");
  // A newer draft moves the working pointer; the published pointer stays r1.
  const saved = await jsonBody(await saveEditorDraft(writeCtx(db, {
    payload: { items: [{ amenityId: "speaker", displayOrder: 0, excluded: false }] },
    expectedRevisionId: created.revisionId,
  }), created.id, allowAdmin));
  const r2 = saved.revisionId;

  // Observation taken before the archive commits.
  const observed = await observeEditorPointers(d1(db), TENANT, created.id);
  assert.equal(observed.status, "published");
  assert.equal(observed.current, first.revisionId);
  assert.equal(observed.working, r2);

  // The archive commits: status flips and canonical data deactivates, but
  // neither pointer moves.
  const archived = await archiveEditorItem(writeCtx(db, {}), created.id, allowAdmin);
  assert.equal(archived.status, 200);
  const deactivated = db.prepare(
    "SELECT COUNT(*) AS n FROM room_type_amenities WHERE room_type_id = 'room-a' AND excluded = 1",
  ).get() as any;
  assert.equal(deactivated.n > 0, true, "archive deactivated the canonical rows");

  // Stale publish: refuses, and the guarded write-through leaves the
  // deactivated rows untouched.
  const writeThrough = await amenityWriteThrough(
    d1(db), TENANT, "room_amenities", "room-a",
    JSON.stringify({ items: [{ amenityId: "speaker", displayOrder: 0, excluded: false }] }),
    [TENANT, created.id, observed.current, observed.working, observed.status],
  );
  assert.ok(!("error" in writeThrough));
  const auditsBefore = db.prepare(
    "SELECT COUNT(*) AS n FROM audit_logs WHERE target_id = ?",
  ).get(created.id) as any;
  const stalePublish = await commitEditorRevision(d1(db), {
    tenantId: TENANT, itemId: created.id, actor: "stale-editor",
    revisionId: r2, action: "content_published",
    auditMetadata: { revisionId: r2 },
    observed,
    writeThrough: writeThrough.statements,
  });
  assert.equal(stalePublish, false);
  const afterPublish = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(afterPublish.status, "archived");
  assert.equal(afterPublish.current_revision_id, first.revisionId);
  const publishAudits = db.prepare(
    "SELECT COUNT(*) AS n FROM audit_logs WHERE target_id = ?",
  ).get(created.id) as any;
  assert.equal(publishAudits.n, auditsBefore.n, "the stale attempt wrote no audit");

  // Stale rollback against the same observation refuses too.
  const staleRollback = await commitEditorRevision(d1(db), {
    tenantId: TENANT, itemId: created.id, actor: "stale-editor",
    revisionId: first.revisionId, action: "content_rolled_back",
    auditMetadata: { fromRevisionId: first.revisionId, toRevisionId: first.revisionId },
    observed,
    writeThrough: [],
  });
  assert.equal(staleRollback, false);
  const afterRollback = db.prepare("SELECT status FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(afterRollback.status, "archived");
  const rollbackAudits = db.prepare(
    "SELECT COUNT(*) AS n FROM audit_logs WHERE target_id = ?",
  ).get(created.id) as any;
  assert.equal(rollbackAudits.n, auditsBefore.n, "the stale rollback wrote no audit");
  // Canonical rows are still deactivated.
  const stillDeactivated = db.prepare(
    "SELECT COUNT(*) AS n FROM room_type_amenities WHERE room_type_id = 'room-a' AND excluded = 1",
  ).get() as any;
  assert.equal(stillDeactivated.n > 0, true);

  // A FRESH observation may publish the archived item (restore semantics).
  const fresh = await observeEditorPointers(d1(db), TENANT, created.id);
  assert.equal(fresh.status, "archived");
  const restored = await commitEditorRevision(d1(db), {
    tenantId: TENANT, itemId: created.id, actor: "restoring-editor",
    revisionId: r2, action: "content_published",
    auditMetadata: { revisionId: r2 },
    observed: fresh,
    writeThrough: [],
  });
  assert.equal(restored, true);
  const restoredItem = db.prepare("SELECT status, current_revision_id FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(restoredItem.status, "published");
  assert.equal(restoredItem.current_revision_id, r2);
});

// COW-151 review (PR #565, revrebel-chatgpt): the INVERSE archive interleaving.
// archiveEditorItem reads the item before its batch; a publish committing
// between that read and the batch activates canonical data AFTER a stale
// read-time `wasPublished` check would have declared it nonexistent. The
// production archive batch is now gated on the commit-time state, so the
// deactivation still applies. These tests drive the exact exported batch
// statements on the post-publish state (the stale read is represented by the
// audit metadata's fromStatus).
test("archive race: a publish between archive read and batch is still deactivated", async () => {
  const db = makeDb();
  const created = await jsonBody(await createEditorDraft(writeCtx(db, {
    kind: "amenity_content", slug: "tub",
    payload: { shortName: "Tub", shortDescription: "Soak", longDescription: "Long soak", imagePath: null, imageName: null, active: true },
    entityLink: { amenityId: "tub" },
  }), allowAdmin));
  // The publish commits: status published, pointer set, canonical row active.
  const published = await jsonBody(await publishEditorItem(writeCtx(db, {}), created.id, allowAdmin));
  assert.equal(published.status, "published");
  assert.equal((db.prepare("SELECT active FROM amenities_features WHERE id = 'tub'").get() as any).active, 1);

  // The archive batch runs on this post-publish state (its request had read
  // the item as a draft before the publish committed).
  const results = await d1(db).batch(archiveBatchStatements(d1(db), {
    tenantId: TENANT, itemId: created.id, kind: "amenity_content", canonicalId: "tub",
    actor: "archiver",
    auditMetadata: { kind: "amenity_content", slug: "tub", fromStatus: "draft" },
  }));
  assert.equal((results[0] as any).meta.changes, 1, "archive transition wins");
  const item = db.prepare("SELECT status FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(item.status, "archived");
  assert.equal(
    (db.prepare("SELECT active FROM amenities_features WHERE id = 'tub'").get() as any).active, 0,
    "canonical deactivation is gated on commit-time state, not the stale read",
  );
  // The archived amenity is absent from the guest amenities snapshot.
  const guest = await loadPublishedCollection(d1(db), { tenantId: TENANT }, "amenities");
  assert.equal(guest.some((row) => row.id === "tub"), false);
});

test("archiving a never-published draft leaves canonical records untouched", async () => {
  const db = makeDb();
  const created = await jsonBody(await createEditorDraft(writeCtx(db, {
    kind: "amenity_content", slug: "fire-pit",
    payload: { shortName: "Fire Pit", shortDescription: null, longDescription: null, imagePath: null, imageName: null, active: true },
    entityLink: { amenityId: "fire-pit" },
  }), allowAdmin));
  // No publish: the item's pointer stays NULL. fire-pit's canonical row is
  // seeded data — from this item's perspective, owned by other content.
  assert.equal((db.prepare("SELECT active FROM amenities_features WHERE id = 'fire-pit'").get() as any).active, 1);
  const results = await d1(db).batch(archiveBatchStatements(d1(db), {
    tenantId: TENANT, itemId: created.id, kind: "amenity_content", canonicalId: "fire-pit",
    actor: "archiver",
    auditMetadata: { kind: "amenity_content", slug: "fire-pit", fromStatus: "draft" },
  }));
  assert.equal((results[0] as any).meta.changes, 1);
  const item = db.prepare("SELECT status FROM content_items WHERE id = ?").get(created.id) as any;
  assert.equal(item.status, "archived");
  assert.equal(
    (db.prepare("SELECT active FROM amenities_features WHERE id = 'fire-pit'").get() as any).active, 1,
    "a never-published draft must not deactivate canonical records",
  );
});

test("property catalog includes global and assigned records only", async () => {
  const db = makeDb();
  db.exec("UPDATE amenities_features SET is_global=0 WHERE id IN ('tub','fire-pit'); INSERT INTO amenity_feature_locations(tenant_id,amenity_feature_id,location_id,enabled) VALUES ('urban-cowboy','tub','catskills',1)");
  const result = await listAdminAmenities(readCtx(db, "https://example.test/api/admin/amenities-features?location=catskills"), allowViewer);
  assert.equal(result.status, 200);
  const catalog = await jsonBody(result);
  assert.ok(catalog.items.some((item: any) => item.id === "tub"));
  assert.ok(!catalog.items.some((item: any) => item.id === "fire-pit"));
  assert.ok(catalog.items.some((item: any) => item.id === "speaker"));
});
