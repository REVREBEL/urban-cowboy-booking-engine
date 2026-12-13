// COW-147: Media Library and reusable asset picker lifecycle verification.
// Verifies stable logical media identity, version replacement progression,
// duplicate detection/handling, placement overrides, alias linking, retirement,
// and scoped authorization.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  createAdminMedia,
  getAdminMediaItem,
  linkAdminMediaAlias,
  listAdminMedia,
  replaceAdminMediaVersion,
  retireAdminMedia,
  setAdminMediaPlacement,
  type MediaAdminCtx,
  type MediaAdminAuthorize,
} from "../worker/media-admin.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-tenant";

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
    "migration-history/0001-0031/0008_durable_hotspots.sql",
    "migration-history/0001-0031/0009_media_placement_flags.sql",
  ]) {
    db.exec(read(file));
  }
  db.exec(read("migration-history/0001-0031/0028_content_item_wordsmith_metadata.sql"));
  db.exec("ALTER TABLE audit_log RENAME TO audit_logs");
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}', '${TENANT}', 'Urban Cowboy'),
      ('${OTHER_TENANT}', '${OTHER_TENANT}', 'Other Tenant');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('catskills', '${TENANT}', 'catskills', 'The Catskills'),
      ('nashville', '${TENANT}', 'nashville', 'Urban Cowboy Nashville');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-lodge-suite', '${TENANT}', 'catskills', 'mews-lodge-1', 'Lodge Suite', 'lodge-suite', 1),
      ('room-nashville-suite', '${TENANT}', 'nashville', 'mews-nash-1', 'Nashville Suite', 'nashville-suite', 2);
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

function makeCtx(db: any, req: Request): MediaAdminCtx {
  return {
    request: req,
    env: { DB: db } as any,
    waitUntil: () => {},
  };
}

function makeAuth(principal: Principal): MediaAdminAuthorize {
  return async () => principal;
}

const adminPrincipal: Principal = {
  sub: "admin-123",
  email: "admin@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT,
};

const catskillsOnlyPrincipal: Principal = {
  sub: "catskills-editor",
  email: "catskills@urbancowboy.com",
  groups: ["editor"],
  roles: ["viewer", "admin"],
  authorizedProperties: ["catskills"],
  tenantId: TENANT,
};

test("media asset creation persists stable ID, version 1, and revision log", async () => {
  const db = d1(makeDb());
  const body = {
    mediaId: "hero-photo-1",
    locationId: "catskills",
    kind: "image",
    originalFilename: "hero.jpg",
    width: 2400,
    height: 1600,
    altText: "Lodge front porch at sunset",
    file: {
      sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-1.jpg",
      sha256: "hash-sha256-1111",
      byteSize: 524288,
      mimeType: "image/jpeg",
    },
    metadata: {
      caption: "Sunset view",
      description: "Front porch looking west toward the creek",
      tags: ["exterior", "porch", "sunset"],
      attribution: "Photo by Jane Doe",
    },
    actor: "admin@urbancowboy.com",
    note: "Initial hero upload",
  };

  const req = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const res = await createAdminMedia(makeCtx(db, req), makeAuth(adminPrincipal));
  assert.equal(res.status, 201);
  const data = await res.json() as any;
  assert.equal(data.success, true);
  assert.equal(data.mediaAssetId, "hero-photo-1");
  assert.equal(data.versionId, "hero-photo-1:v1");
  assert.equal(data.version, 1);

  // Inspect item details via getAdminMediaItem
  const getReq = new Request("https://example.test/api/admin/media/hero-photo-1");
  const getRes = await getAdminMediaItem(makeCtx(db, getReq), "hero-photo-1", makeAuth(adminPrincipal));
  assert.equal(getRes.status, 200);
  const resData = await getRes.json() as any;
  assert.equal(resData.item.id, "hero-photo-1");
  assert.equal(resData.item.locationId, "catskills");
  assert.equal(resData.item.currentVersionId, "hero-photo-1:v1");
  assert.equal(resData.item.altText, "Lodge front porch at sunset");
  assert.equal(resData.item.version, 1);
  assert.equal(resData.versions.length, 1);
  assert.equal(resData.versions[0].version, 1);
  assert.equal(resData.versions[0].sha256, "hash-sha256-1111");
  assert.equal(resData.revisions.length, 1);
  assert.equal(resData.revisions[0].action, "create_new");
});

test("duplicate detection rejects matching SHA256 and original filename with 409", async () => {
  const db = d1(makeDb());
  const initial = {
    mediaId: "asset-one",
    locationId: "catskills",
    kind: "image",
    originalFilename: "cabin-view.jpg",
    file: {
        sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-2.jpg",
      sha256: "unique-sha-9999",
      byteSize: 1024,
      mimeType: "image/jpeg",
    },
    metadata: {
      caption: "Cabin view",
    },
  };

  const initialReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(initial),
  });
  const res1 = await createAdminMedia(makeCtx(db, initialReq), makeAuth(adminPrincipal));
  assert.equal(res1.status, 201);

  // Attempt duplicate sha256 with checkDuplicate: true (default)
  const dupReqSha = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "asset-two",
      locationId: "catskills",
      kind: "image",
      originalFilename: "different-name.jpg",
      file: {
        sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-3.jpg",
        sha256: "unique-sha-9999",
      },
    }),
  });
  const res2 = await createAdminMedia(makeCtx(db, dupReqSha), makeAuth(adminPrincipal));
  assert.equal(res2.status, 409);
  const dupData = await res2.json() as any;
  assert.equal(dupData.error, "duplicate_detected");
  assert.equal(dupData.existingAsset.id, "asset-one");
  assert.equal(dupData.existingAsset.sha256, "unique-sha-9999");

  // Attempt duplicate filename with checkDuplicate: true
  const dupReqName = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "asset-three",
      locationId: "catskills",
      kind: "image",
      originalFilename: "cabin-view.jpg",
      file: {
        sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-4.jpg",
        sha256: "brand-new-sha",
      },
    }),
  });
  const res3 = await createAdminMedia(makeCtx(db, dupReqName), makeAuth(adminPrincipal));
  assert.equal(res3.status, 409);

  // When allowDuplicate: true, creation succeeds despite duplicate hash
  const allowDupReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "asset-four",
      locationId: "catskills",
      kind: "image",
      originalFilename: "cabin-view.jpg",
      allowDuplicate: true,
      file: {
        sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-5.jpg",
        sha256: "unique-sha-9999",
      },
    }),
  });
  const res4 = await createAdminMedia(makeCtx(db, allowDupReq), makeAuth(adminPrincipal));
  assert.equal(res4.status, 201);
});

test("version replacement advances to v2, preserves logical media identity and existing placements", async () => {
  const db = d1(makeDb());
  // 1. Create asset
  const initialReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "stable-asset-42",
      locationId: "catskills",
      kind: "image",
      originalFilename: "v1.png",
      width: 1000,
      height: 1000,
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-6.jpg", sha256: "sha-v1", mimeType: "image/png" },
    }),
  });
  await createAdminMedia(makeCtx(db, initialReq), makeAuth(adminPrincipal));

  // 2. Attach placement to room
  const placeReq = new Request("https://example.test/api/admin/media/stable-asset-42/placements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "place-101",
      targetTable: "room_types",
      targetId: "room-lodge-suite",
      placementType: "gallery",
      displayOrder: 2,
      altTextOverride: "Overridden alt text for gallery view",
      captionOverride: "Custom suite caption",
    }),
  });
  const placeRes = await setAdminMediaPlacement(makeCtx(db, placeReq), "stable-asset-42", makeAuth(adminPrincipal));
  assert.equal(placeRes.status, 200);

  // 3. Replace version with v2
  const replaceReq = new Request("https://example.test/api/admin/media/stable-asset-42/replace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      width: 2000,
      height: 2000,
      file: {
        sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-7.jpg",
        sha256: "sha-v2",
        byteSize: 1048576,
        mimeType: "image/png",
      },
      note: "Higher-resolution retouched version",
    }),
  });
  const replaceRes = await replaceAdminMediaVersion(makeCtx(db, replaceReq), "stable-asset-42", makeAuth(adminPrincipal));
  assert.equal(replaceRes.status, 200);
  const replaceData = await replaceRes.json() as any;
  assert.equal(replaceData.success, true);
  assert.equal(replaceData.mediaAssetId, "stable-asset-42");
  assert.equal(replaceData.version, 2);
  assert.equal(replaceData.versionId, "stable-asset-42:v2");

  // 4. Verify item state: media_assets.id is still "stable-asset-42", current version is v2,
  // versions has 2 entries (v2 and v1), and placement is still attached with its overrides
  const getReq = new Request("https://example.test/api/admin/media/stable-asset-42");
  const getRes = await getAdminMediaItem(makeCtx(db, getReq), "stable-asset-42", makeAuth(adminPrincipal));
  assert.equal(getRes.status, 200);
  const data = await getRes.json() as any;
  assert.equal(data.item.id, "stable-asset-42");
  assert.equal(data.item.currentVersionId, "stable-asset-42:v2");
  assert.equal(data.item.version, 2);
  assert.equal(data.item.width, 2000);
  assert.equal(data.item.height, 2000);

  // Versions history
  assert.equal(data.versions.length, 2);
  assert.equal(data.versions[0].version, 2);
  assert.equal(data.versions[0].sha256, "sha-v2");
  assert.equal(data.versions[1].version, 1);
  assert.equal(data.versions[1].sha256, "sha-v1");

  // Placements preserved
  assert.equal(data.placements.length, 1);
  assert.equal(data.placements[0].targetId, "room-lodge-suite");
  assert.equal(data.placements[0].altTextOverride, "Overridden alt text for gallery view");
  assert.equal(data.placements[0].captionOverride, "Custom suite caption");
  assert.equal(data.placements[0].displayOrder, 2);

  // Revisions log contains create_new, set_placement, and replace
  const actions = data.revisions.map((r: any) => r.action);
  assert.ok(actions.includes("create_new"));
  assert.ok(actions.includes("set_placement"));
  assert.ok(actions.includes("replace"));

  // 5. Version conflict rejection: passing version <= 2 should return 409
  const conflictReq = new Request("https://example.test/api/admin/media/stable-asset-42/replace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      version: 2, // cannot replace with existing or lower version
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-8.jpg", sha256: "sha-conflict" },
    }),
  });
  const conflictRes = await replaceAdminMediaVersion(makeCtx(db, conflictReq), "stable-asset-42", makeAuth(adminPrincipal));
  assert.equal(conflictRes.status, 409);
});

test("aliases and asset retirement update metadata without deleting rows", async () => {
  const db = d1(makeDb());
  // 1. Create asset
  const initialReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "retireable-asset",
      locationId: "catskills",
      kind: "image",
      originalFilename: "vintage.jpg",
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-9.jpg", sha256: "sha-vintage" },
    }),
  });
  await createAdminMedia(makeCtx(db, initialReq), makeAuth(adminPrincipal));

  // 2. Link alias
  const aliasReq = new Request("https://example.test/api/admin/media/retireable-asset/aliases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      aliasType: "squarespace_asset_id",
      aliasValue: "sq-legacy-ref-555",
    }),
  });
  const aliasRes = await linkAdminMediaAlias(makeCtx(db, aliasReq), "retireable-asset", makeAuth(adminPrincipal));
  assert.equal(aliasRes.status, 200);

  // 3. Retire asset
  const retireReq = new Request("https://example.test/api/admin/media/retireable-asset/retire", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      note: "Deprecated image asset",
    }),
  });
  const retireRes = await retireAdminMedia(makeCtx(db, retireReq), "retireable-asset", makeAuth(adminPrincipal));
  assert.equal(retireRes.status, 200);
  const retireData = await retireRes.json() as any;
  assert.equal(retireData.status, "retired");

  // Verify item is still retrievable, status is 'retired', and alias is present
  const getReq = new Request("https://example.test/api/admin/media/retireable-asset");
  const getRes = await getAdminMediaItem(makeCtx(db, getReq), "retireable-asset", makeAuth(adminPrincipal));
  assert.equal(getRes.status, 200);
  const data = await getRes.json() as any;
  assert.equal(data.item.status, "retired");
  assert.equal(data.aliases.length, 1);
  assert.equal(data.aliases[0].aliasType, "squarespace_asset_id");
  assert.equal(data.aliases[0].aliasValue, "sq-legacy-ref-555");
});

test("property authorization and listing filters strictly enforce location access", async () => {
  const db = d1(makeDb());
  // Seed two assets: one for catskills, one for nashville
  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "catskills-pic",
          locationId: "catskills",
          kind: "image",
          originalFilename: "catskills.jpg",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-10.jpg", sha256: "sha-cat" },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "nashville-pic",
          locationId: "nashville",
          kind: "video",
          originalFilename: "nashville.mp4",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-11.jpg", sha256: "sha-nash" },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  // 1. Catskills-only editor can view catskills-pic
  const allowedGetReq = new Request("https://example.test/api/admin/media/catskills-pic");
  const allowedRes = await getAdminMediaItem(makeCtx(db, allowedGetReq), "catskills-pic", makeAuth(catskillsOnlyPrincipal));
  assert.equal(allowedRes.status, 200);

  // 2. Catskills-only editor CANNOT view nashville-pic -> 403
  const deniedGetReq = new Request("https://example.test/api/admin/media/nashville-pic");
  const deniedRes = await getAdminMediaItem(makeCtx(db, deniedGetReq), "nashville-pic", makeAuth(catskillsOnlyPrincipal));
  assert.equal(deniedRes.status, 403);

  // 3. Catskills-only editor listing requesting ?property=nashville -> 403
  const deniedListReq = new Request("https://example.test/api/admin/media?property=nashville");
  const deniedListRes = await listAdminMedia(makeCtx(db, deniedListReq), makeAuth(catskillsOnlyPrincipal));
  assert.equal(deniedListRes.status, 403);

  // 4. Listing filtering by ?location=catskills returns only catskills
  const listCatReq = new Request("https://example.test/api/admin/media?location=catskills");
  const listCatRes = await listAdminMedia(makeCtx(db, listCatReq), makeAuth(adminPrincipal));
  assert.equal(listCatRes.status, 200);
  const catItems = (await listCatRes.json() as any).items;
  assert.equal(catItems.length, 1);
  assert.equal(catItems[0].id, "catskills-pic");

  // 5. Listing filtering by ?property=catskills also returns only catskills
  const listPropReq = new Request("https://example.test/api/admin/media?property=catskills");
  const listPropRes = await listAdminMedia(makeCtx(db, listPropReq), makeAuth(adminPrincipal));
  assert.equal(listPropRes.status, 200);
  const propItems = (await listPropRes.json() as any).items;
  assert.equal(propItems.length, 1);
  assert.equal(propItems[0].id, "catskills-pic");

  // 6. Listing filtering by kind=video returns only nashville-pic
  const listKindReq = new Request("https://example.test/api/admin/media?kind=video");
  const listKindRes = await listAdminMedia(makeCtx(db, listKindReq), makeAuth(adminPrincipal));
  assert.equal(listKindRes.status, 200);
  const videoItems = (await listKindRes.json() as any).items;
  assert.equal(videoItems.length, 1);
  assert.equal(videoItems[0].id, "nashville-pic");
});

test("placement target validation enforces existence, property authorization, and prevents cross-property mismatch", async () => {
  const db = d1(makeDb());

  // Create catskills asset and nashville asset
  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "catskills-asset",
          locationId: "catskills",
          kind: "image",
          originalFilename: "catskills.jpg",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-12.jpg", sha256: "sha-catskills-place" },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "nashville-asset",
          locationId: "nashville",
          kind: "image",
          originalFilename: "nashville.jpg",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-13.jpg", sha256: "sha-nashville-place" },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  // 1. Non-existent target -> 404
  const notFoundReq = new Request("https://example.test/api/admin/media/catskills-asset/placements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetTable: "room_types",
      targetId: "non-existent-room-id",
      placementType: "gallery",
    }),
  });
  const notFoundRes = await setAdminMediaPlacement(makeCtx(db, notFoundReq), "catskills-asset", makeAuth(adminPrincipal));
  assert.equal(notFoundRes.status, 404);

  // 2. Restricted admin (Catskills only) attempting placement on Nashville asset -> 403
  const deniedAssetReq = new Request("https://example.test/api/admin/media/nashville-asset/placements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetTable: "room_types",
      targetId: "room-nashville-suite",
      placementType: "gallery",
    }),
  });
  const deniedAssetRes = await setAdminMediaPlacement(makeCtx(db, deniedAssetReq), "nashville-asset", makeAuth(catskillsOnlyPrincipal));
  assert.equal(deniedAssetRes.status, 403);

  // 3. Cross-property mismatch: Catskills asset placed onto Nashville room -> 400
  const mismatchReq = new Request("https://example.test/api/admin/media/catskills-asset/placements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetTable: "room_types",
      targetId: "room-nashville-suite",
      placementType: "gallery",
    }),
  });
  const mismatchRes = await setAdminMediaPlacement(makeCtx(db, mismatchReq), "catskills-asset", makeAuth(adminPrincipal));
  assert.equal(mismatchRes.status, 400);
  const mismatchData = await mismatchRes.json() as any;
  assert.equal(mismatchData.error, "property_mismatch");

  // 4. Valid placement on matching Catskills room -> 200
  const validReq = new Request("https://example.test/api/admin/media/catskills-asset/placements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetTable: "room_types",
      targetId: "room-lodge-suite",
      placementType: "gallery",
    }),
  });
  const validRes = await setAdminMediaPlacement(makeCtx(db, validReq), "catskills-asset", makeAuth(catskillsOnlyPrincipal));
  assert.equal(validRes.status, 200);
});

test("retirement and alias creation strictly enforce property authorization", async () => {
  const db = d1(makeDb());

  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "nashville-asset-scoped",
          locationId: "nashville",
          kind: "image",
          originalFilename: "nash.jpg",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-14.jpg", sha256: "sha-nash-scoped" },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  // Catskills-only editor cannot retire Nashville asset -> 403
  const retireReq = new Request("https://example.test/api/admin/media/nashville-asset-scoped/retire", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "Unauthorized retire attempt" }),
  });
  const retireRes = await retireAdminMedia(makeCtx(db, retireReq), "nashville-asset-scoped", makeAuth(catskillsOnlyPrincipal));
  assert.equal(retireRes.status, 403);

  // Catskills-only editor cannot link alias to Nashville asset -> 403
  const aliasReq = new Request("https://example.test/api/admin/media/nashville-asset-scoped/aliases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ aliasType: "squarespace_asset_id", aliasValue: "sq-123" }),
  });
  const aliasRes = await linkAdminMediaAlias(makeCtx(db, aliasReq), "nashville-asset-scoped", makeAuth(catskillsOnlyPrincipal));
  assert.equal(aliasRes.status, 403);
});

test("audit actor is derived from authenticated principal and rejects client spoofing", async () => {
  const db = d1(makeDb());

  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "actor-test-asset",
          locationId: "catskills",
          kind: "image",
          originalFilename: "actor.jpg",
          actor: "spoofed@evil.com",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-15.jpg", sha256: "sha-actor-test" },
        }),
      }),
    ),
    makeAuth(catskillsOnlyPrincipal),
  );

  // Check initial revision actor
  const initialGet = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/actor-test-asset")),
    "actor-test-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  const initialData = await initialGet.json() as any;
  assert.equal(initialData.revisions[0].actor, catskillsOnlyPrincipal.email);

  // Replace version with spoofed actor
  const replaceReq = new Request("https://example.test/api/admin/media/actor-test-asset/replace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      actor: "spoofed-second@evil.com",
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-16.jpg", sha256: "sha-actor-test-v2" },
      note: "Version 2 update",
    }),
  });
  await replaceAdminMediaVersion(makeCtx(db, replaceReq), "actor-test-asset", makeAuth(catskillsOnlyPrincipal));

  const afterReplaceGet = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/actor-test-asset")),
    "actor-test-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  const afterReplaceData = await afterReplaceGet.json() as any;
  assert.equal(afterReplaceData.revisions[0].actor, catskillsOnlyPrincipal.email);
});

test("legacy pre-migration asset without metadata row advances versions and records retirement", async () => {
  const rawDb = makeDb();
  // Insert legacy asset directly into media_assets and media_asset_versions without media_asset_metadata
  rawDb.exec(`
    INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, created_at, updated_at)
    VALUES ('legacy-pre-asset', '${TENANT}', 'catskills', 'image', 'legacy.jpg', datetime('now'), datetime('now'));

    INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url, created_at)
    VALUES ('legacy-pre-asset:v1', 'legacy-pre-asset', 1, 'sq-legacy-1', 'https://static1.squarespace.com/legacy-1.jpg', datetime('now'));

    INSERT INTO media_version_files (version_id, tenant_id, media_asset_id, cloudinary_public_id, sha256, created_at)
    VALUES ('legacy-pre-asset:v1', '${TENANT}', 'legacy-pre-asset', 'urban-cowboy/legacy-v1', 'sha-legacy-v1', datetime('now'));
  `);

  const db = d1(rawDb);

  // 1. Replace version
  const replaceReq = new Request("https://example.test/api/admin/media/legacy-pre-asset/replace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file: {
        sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-17.jpg",
        sha256: "sha-legacy-v2",
      },
      note: "Legacy asset upgrade",
    }),
  });
  const replaceRes = await replaceAdminMediaVersion(makeCtx(db, replaceReq), "legacy-pre-asset", makeAuth(adminPrincipal));
  assert.equal(replaceRes.status, 200);
  const replaceData = await replaceRes.json() as any;
  assert.equal(replaceData.version, 2);

  // Verify metadata row now exists and currentVersionId is v2
  const itemGet = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/legacy-pre-asset")),
    "legacy-pre-asset",
    makeAuth(adminPrincipal),
  );
  assert.equal(itemGet.status, 200);
  const itemData = await itemGet.json() as any;
  assert.equal(itemData.item.version, 2);
  assert.equal(itemData.item.currentVersionId, "legacy-pre-asset:v2");
  assert.equal(itemData.item.status, "active");

  // 2. Retire asset
  const retireReq = new Request("https://example.test/api/admin/media/legacy-pre-asset/retire", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "Archived legacy item" }),
  });
  const retireRes = await retireAdminMedia(makeCtx(db, retireReq), "legacy-pre-asset", makeAuth(adminPrincipal));
  assert.equal(retireRes.status, 200);

  const retiredGet = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/legacy-pre-asset")),
    "legacy-pre-asset",
    makeAuth(adminPrincipal),
  );
  const retiredData = await retiredGet.json() as any;
  assert.equal(retiredData.item.status, "retired");
});

test("Webflow source URLs are preserved verbatim for browser delivery", async () => {
  const db = d1(makeDb());

  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "webflow-source-url-test",
          locationId: "catskills",
          kind: "image",
          originalFilename: "delivery.jpg",
          file: {
            sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/source-url-delivery-test.jpg",
            sha256: "sha-delivery-test",
          },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  const itemGet = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/webflow-source-url-test")),
    "webflow-source-url-test",
    makeAuth(adminPrincipal),
  );
  assert.equal(itemGet.status, 200);
  const itemData = await itemGet.json() as any;
  assert.equal(
    itemData.item.sourceUrl,
    "https://cdn.prod.website-files.com/urban-cowboy/source-url-delivery-test.jpg",
  );
});

test("duplicate detection across unauthorized properties returns 409 without leaking existingAsset metadata", async () => {
  const db = d1(makeDb());

  // Seed asset in Nashville with secret hash
  await createAdminMedia(
    makeCtx(
      db,
      new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "nashville-secret-asset",
          locationId: "nashville",
          kind: "image",
          originalFilename: "nashville-secret.jpg",
          file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-19.jpg", sha256: "sha-nashville-secret-999" },
        }),
      }),
    ),
    makeAuth(adminPrincipal),
  );

  // Catskills-only editor attempts to upload with matching hash
  const dupReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "catskills-attempt",
      locationId: "catskills",
      kind: "image",
      originalFilename: "my-catskills.jpg",
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-20.jpg", sha256: "sha-nashville-secret-999" },
    }),
  });
  const dupRes = await createAdminMedia(makeCtx(db, dupReq), makeAuth(catskillsOnlyPrincipal));
  assert.equal(dupRes.status, 409);
  const dupData = await dupRes.json() as any;
  assert.equal(dupData.error, "duplicate_detected");
  // existingAsset must NOT be leaked
  assert.equal(dupData.existingAsset, undefined);
});

test("restricted admin cannot create tenant-wide assets and derives effective property", async () => {
  const db = d1(makeDb());

  // 1. Explicit locationId: null -> 403
  const globalReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "global-attempt",
      locationId: null,
      kind: "image",
      originalFilename: "global.jpg",
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-21.jpg", sha256: "sha-global-test" },
    }),
  });
  const globalRes = await createAdminMedia(makeCtx(db, globalReq), makeAuth(catskillsOnlyPrincipal));
  assert.equal(globalRes.status, 403);

  // 2. Omitted locationId -> derived as "catskills"
  const derivedReq = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "derived-catskills-asset",
      kind: "image",
      originalFilename: "derived.jpg",
      file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/media-lifecycle-22.jpg", sha256: "sha-derived-test" },
    }),
  });
  const derivedRes = await createAdminMedia(makeCtx(db, derivedReq), makeAuth(catskillsOnlyPrincipal));
  assert.equal(derivedRes.status, 201);

  const getReq = new Request("https://example.test/api/admin/media/derived-catskills-asset");
  const getRes = await getAdminMediaItem(makeCtx(db, getReq), "derived-catskills-asset", makeAuth(catskillsOnlyPrincipal));
  assert.equal(getRes.status, 200);
  const getData = await getRes.json() as any;
  assert.equal(getData.item.locationId, "catskills");
});

test("media catalog uses stable bounded pages, defaults to active assets, and includes shared assets", async () => {
  const db = d1(makeDb());
  const register = (body: unknown) => createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })),
    makeAuth(adminPrincipal),
  );

  assert.equal((await register({
    mediaId: "a-global",
    locationId: null,
    kind: "image",
    originalFilename: "global.jpg",
    file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/global.jpg" },
  })).status, 201);
  assert.equal((await register({
    mediaId: "b-catskills",
    locationId: "catskills",
    kind: "image",
    originalFilename: "catskills.jpg",
    file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/catskills.jpg" },
  })).status, 201);
  assert.equal((await register({
    mediaId: "c-retired",
    locationId: "catskills",
    kind: "image",
    originalFilename: "retired.jpg",
    file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/retired.jpg" },
  })).status, 201);
  await retireAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media/c-retired/retire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "test retirement" }),
    })),
    "c-retired",
    makeAuth(adminPrincipal),
  );

  const first = await listAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media?location=catskills&kind=image&limit=1")),
    makeAuth(adminPrincipal),
  );
  assert.equal(first.status, 200);
  const firstPage = await first.json() as any;
  assert.deepEqual(firstPage.items.map((item: any) => item.id), ["a-global"]);
  assert.equal(firstPage.hasMore, true);
  assert.equal(firstPage.nextCursor, "a-global");

  const second = await listAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media?location=catskills&kind=image&limit=1&cursor=a-global")),
    makeAuth(adminPrincipal),
  );
  const secondPage = await second.json() as any;
  assert.deepEqual(secondPage.items.map((item: any) => item.id), ["b-catskills"]);
  assert.equal(secondPage.hasMore, false);
  assert.equal(secondPage.items[0].sourceUrl, "https://cdn.prod.website-files.com/urban-cowboy/catskills.jpg");

  const allStatuses = await listAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media?location=catskills&status=all&limit=10")),
    makeAuth(adminPrincipal),
  );
  assert.equal((await allStatuses.json() as any).items.length, 3);

  const retiredOnly = await listAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media?location=catskills&status=retired")),
    makeAuth(adminPrincipal),
  );
  assert.deepEqual((await retiredOnly.json() as any).items.map((item: any) => item.id), ["c-retired"]);

  const invalidLimit = await listAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media?limit=101")),
    makeAuth(adminPrincipal),
  );
  assert.equal(invalidLimit.status, 400);
});

test("property-scoped administrators can use shared assets but cannot mutate their tenant-wide identity", async () => {
  const db = d1(makeDb());
  const created = await createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "shared-global-asset",
        locationId: null,
        kind: "image",
        originalFilename: "shared.jpg",
        file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/shared.jpg" },
      }),
    })),
    makeAuth(adminPrincipal),
  );
  assert.equal(created.status, 201);

  const detail = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/shared-global-asset")),
    "shared-global-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  assert.equal(detail.status, 200);

  const replace = await replaceAdminMediaVersion(
    makeCtx(db, new Request("https://example.test/api/admin/media/shared-global-asset/replace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/shared-v2.jpg" },
      }),
    })),
    "shared-global-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  assert.equal(replace.status, 403);

  const alias = await linkAdminMediaAlias(
    makeCtx(db, new Request("https://example.test/api/admin/media/shared-global-asset/aliases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aliasType: "webflow_file_id", aliasValue: "shared-webflow-id" }),
    })),
    "shared-global-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  assert.equal(alias.status, 403);

  const retire = await retireAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media/shared-global-asset/retire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "unauthorized" }),
    })),
    "shared-global-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  assert.equal(retire.status, 403);

  const placement = await setAdminMediaPlacement(
    makeCtx(db, new Request("https://example.test/api/admin/media/shared-global-asset/placements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetTable: "room_types",
        targetId: "room-lodge-suite",
        placementType: "gallery",
      }),
    })),
    "shared-global-asset",
    makeAuth(catskillsOnlyPrincipal),
  );
  assert.equal(placement.status, 200);
});

test("retired assets cannot be placed and arbitrary placement table names are rejected", async () => {
  const db = d1(makeDb());
  const created = await createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "retired-placement-asset",
        locationId: "catskills",
        kind: "image",
        originalFilename: "retired-placement.jpg",
        file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/retired-placement.jpg" },
      }),
    })),
    makeAuth(adminPrincipal),
  );
  assert.equal(created.status, 201);
  await retireAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media/retired-placement-asset/retire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })),
    "retired-placement-asset",
    makeAuth(adminPrincipal),
  );

  const retiredPlacement = await setAdminMediaPlacement(
    makeCtx(db, new Request("https://example.test/api/admin/media/retired-placement-asset/placements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetTable: "room_types",
        targetId: "room-lodge-suite",
        placementType: "gallery",
      }),
    })),
    "retired-placement-asset",
    makeAuth(adminPrincipal),
  );
  assert.equal(retiredPlacement.status, 409);

  const active = await createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "active-target-asset",
        locationId: "catskills",
        kind: "image",
        originalFilename: "active.jpg",
        file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/active-target.jpg" },
      }),
    })),
    makeAuth(adminPrincipal),
  );
  assert.equal(active.status, 201);

  const injectedTarget = await setAdminMediaPlacement(
    makeCtx(db, new Request("https://example.test/api/admin/media/active-target-asset/placements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetTable: "room_types; DROP TABLE locations",
        targetId: "room-lodge-suite",
        placementType: "gallery",
      }),
    })),
    "active-target-asset",
    makeAuth(adminPrincipal),
  );
  assert.equal(injectedTarget.status, 400);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM locations WHERE id = 'catskills'").first() as any)?.n, 1);
});

test("aliases are stable per value and multiple aliases of one type coexist", async () => {
  const db = d1(makeDb());
  const created = await createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "multi-alias-asset",
        locationId: "catskills",
        kind: "image",
        originalFilename: "aliases.jpg",
        file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/aliases.jpg" },
      }),
    })),
    makeAuth(adminPrincipal),
  );
  assert.equal(created.status, 201);

  const link = (aliasValue: string) => linkAdminMediaAlias(
    makeCtx(db, new Request("https://example.test/api/admin/media/multi-alias-asset/aliases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aliasType: "webflow_file_id", aliasValue }),
    })),
    "multi-alias-asset",
    makeAuth(adminPrincipal),
  );
  const first = await (await link("webflow-file-a")).json() as any;
  const second = await (await link("webflow-file-b")).json() as any;
  const retry = await (await link("webflow-file-a")).json() as any;
  assert.notEqual(first.aliasId, second.aliasId);
  assert.equal(first.aliasId, retry.aliasId);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS n FROM media_aliases WHERE media_asset_id = 'multi-alias-asset'").first() as any)?.n,
    2,
  );
});

test("duplicate checks cover historical versions and concurrent requests cannot duplicate a source URL", async () => {
  const db = d1(makeDb());
  const create = (mediaId: string, sourceUrl: string, sha256?: string) => createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId,
        locationId: "catskills",
        kind: "image",
        originalFilename: `${mediaId}.jpg`,
        file: { sourceUrl, ...(sha256 ? { sha256 } : {}) },
      }),
    })),
    makeAuth(adminPrincipal),
  );

  assert.equal((await create(
    "versioned-duplicate-source",
    "https://cdn.prod.website-files.com/urban-cowboy/versioned-v1.jpg",
    "sha-historical-v1",
  )).status, 201);
  const replace = await replaceAdminMediaVersion(
    makeCtx(db, new Request("https://example.test/api/admin/media/versioned-duplicate-source/replace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file: {
          sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/versioned-v2.jpg",
          sha256: "sha-historical-v2",
        },
      }),
    })),
    "versioned-duplicate-source",
    makeAuth(adminPrincipal),
  );
  assert.equal(replace.status, 200);

  const historicalDuplicate = await create(
    "historical-hash-duplicate",
    "https://cdn.prod.website-files.com/urban-cowboy/historical-duplicate.jpg",
    "sha-historical-v1",
  );
  assert.equal(historicalDuplicate.status, 409);

  const concurrentUrl = "https://cdn.prod.website-files.com/urban-cowboy/concurrent-source.jpg";
  const concurrentCreates = await Promise.all([
    create("concurrent-media-a", concurrentUrl),
    create("concurrent-media-b", concurrentUrl),
  ]);
  assert.deepEqual(concurrentCreates.map((response) => response.status).sort(), [201, 409]);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE squarespace_url = ?1")
      .bind(concurrentUrl).first() as any)?.n,
    1,
  );
});

test("concurrent replacement versions cannot move the current pointer backwards", async () => {
  const db = d1(makeDb());
  const initial = await createAdminMedia(
    makeCtx(db, new Request("https://example.test/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "concurrent-version-asset",
        locationId: "catskills",
        kind: "image",
        originalFilename: "concurrent-version.jpg",
        file: { sourceUrl: "https://cdn.prod.website-files.com/urban-cowboy/concurrent-v1.jpg" },
      }),
    })),
    makeAuth(adminPrincipal),
  );
  assert.equal(initial.status, 201);

  const replace = (version: number) => replaceAdminMediaVersion(
    makeCtx(db, new Request("https://example.test/api/admin/media/concurrent-version-asset/replace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version,
        file: { sourceUrl: `https://cdn.prod.website-files.com/urban-cowboy/concurrent-v${version}.jpg` },
      }),
    })),
    "concurrent-version-asset",
    makeAuth(adminPrincipal),
  );
  const results = await Promise.all([replace(2), replace(3)]);
  assert.equal(results[1].status, 200);
  assert.ok([200, 409].includes(results[0].status));

  const detail = await getAdminMediaItem(
    makeCtx(db, new Request("https://example.test/api/admin/media/concurrent-version-asset")),
    "concurrent-version-asset",
    makeAuth(adminPrincipal),
  );
  const data = await detail.json() as any;
  assert.equal(data.item.currentVersionId, "concurrent-version-asset:v3");
  assert.equal(data.item.version, 3);
});

test("concurrent placement allocation assigns distinct display orders", async () => {
  const db = d1(makeDb());
  for (const id of ["concurrent-place-a", "concurrent-place-b", "concurrent-place-c"]) {
    const response = await createAdminMedia(
      makeCtx(db, new Request("https://example.test/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: id,
          locationId: "catskills",
          kind: "image",
          originalFilename: `${id}.jpg`,
          file: { sourceUrl: `https://cdn.prod.website-files.com/urban-cowboy/${id}.jpg` },
        }),
      })),
      makeAuth(adminPrincipal),
    );
    assert.equal(response.status, 201);
  }

  const place = (id: string) => setAdminMediaPlacement(
    makeCtx(db, new Request(`https://example.test/api/admin/media/${id}/placements`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetTable: "room_types",
        targetId: "room-lodge-suite",
        placementType: "gallery",
      }),
    })),
    id,
    makeAuth(adminPrincipal),
  );
  const results = await Promise.all([
    place("concurrent-place-a"),
    place("concurrent-place-b"),
  ]);
  assert.deepEqual(results.map((response) => response.status), [200, 200]);
  const duplicatePlacementResults = await Promise.all([
    place("concurrent-place-c"),
    place("concurrent-place-c"),
  ]);
  assert.deepEqual(duplicatePlacementResults.map((response) => response.status), [200, 200]);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS n FROM media_placements WHERE media_asset_id = 'concurrent-place-c'").first() as any)?.n,
    1,
  );

  const orderRows = await db.prepare(
    "SELECT display_order FROM media_placements WHERE target_id = 'room-lodge-suite' ORDER BY display_order",
  ).all();
  const orders = orderRows.results.map((row: any) => row.display_order);
  assert.deepEqual(orders, [0, 1, 2]);
});

test("reusable media asset picker and admin media library panel contracts", () => {
  const pickerSource = read("admin-app/components/media/media-asset-picker.tsx");
  const panelSource = read("admin-app/components/media/MediaLibraryPanel.tsx");
  const hostSource = read("admin-app/components/DashboardPanelHost.tsx");

  // Reusable MediaAssetPicker contracts
  assert.match(pickerSource, /export function MediaAssetPicker/);
  assert.match(pickerSource, /export interface MediaPickerAsset/);
  assert.match(pickerSource, /export interface PlacementOverrides/);
  assert.match(pickerSource, /duplicateMatch/);
  assert.match(pickerSource, /Duplicate Asset Detected/);
  assert.match(pickerSource, /altTextOverride/);
  assert.match(pickerSource, /captionOverride/);
  assert.match(pickerSource, /descriptionOverride/);
  assert.match(pickerSource, /allowDuplicate/);
  assert.match(pickerSource, /getAdminMediaPage/);
  assert.match(pickerSource, /catalogRequestId/);
  assert.match(pickerSource, /value === null/);
  assert.match(pickerSource, /Load more/);
  assert.doesNotMatch(pickerSource, /cloudinaryPublicId:/);

  // Dedicated MediaLibraryPanel contracts
  assert.match(panelSource, /export function MediaLibraryPanel/);
  assert.match(panelSource, /api\.getAdminMedia/);
  assert.match(panelSource, /api\.getAdminMediaItem/);
  assert.match(panelSource, /api\.replaceAdminMediaVersion/);
  assert.match(panelSource, /api\.createAdminMedia/);
  assert.match(panelSource, /api\.retireAdminMedia/);
  assert.match(panelSource, /replaceTarget/);
  assert.match(panelSource, /createOpen/);
  assert.match(panelSource, /Stable media identity is preserved/);
  assert.match(panelSource, /getAdminMediaPage/);
  assert.match(panelSource, /inspectRequestId/);
  assert.match(panelSource, /Load more/);
  assert.match(panelSource, /sourceUrl: createUrl\.trim\(\)/);
  assert.doesNotMatch(panelSource, /cloudinaryPublicId: createUrl/);

  // Dashboard host registration
  assert.match(hostSource, /media:\s*MediaLibraryPanel/);
});

