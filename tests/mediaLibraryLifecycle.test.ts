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
    INSERT INTO room_types (id, tenant_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-lodge-suite', '${TENANT}', 'mews-lodge-1', 'Lodge Suite', 'lodge-suite', 1);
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
      cloudinaryPublicId: "urban-cowboy/hero-catskills-v1",
      cloudinaryVersion: "v1",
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
      file: { sha256: "sha-v1", mimeType: "image/png" },
    }),
  });
  await createAdminMedia(makeCtx(db, initialReq), makeAuth(adminPrincipal));

  // 2. Attach placement to room
  const placeReq = new Request("https://example.test/api/admin/media/stable-asset-42/placements", {
    method: "PUT",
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
        cloudinaryPublicId: "urban-cowboy/v2-updated",
        cloudinaryVersion: "v2",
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

  // 5. Version conflict rejection: passing version <= 2 should return 400
  const conflictReq = new Request("https://example.test/api/admin/media/stable-asset-42/replace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      version: 2, // cannot replace with existing or lower version
      file: { sha256: "sha-conflict" },
    }),
  });
  const conflictRes = await replaceAdminMediaVersion(makeCtx(db, conflictReq), "stable-asset-42", makeAuth(adminPrincipal));
  assert.equal(conflictRes.status, 400);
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
      file: { sha256: "sha-vintage" },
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
          file: { sha256: "sha-cat" },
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
          file: { sha256: "sha-nash" },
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

  // Dedicated MediaLibraryPanel contracts
  assert.match(panelSource, /export function MediaLibraryPanel/);
  assert.match(panelSource, /api\.getAdminMedia/);
  assert.match(panelSource, /api\.getAdminMediaItem/);
  assert.match(panelSource, /api\.replaceAdminMediaVersion/);
  assert.match(panelSource, /api\.createAdminMedia/);
  assert.match(panelSource, /api\.retireAdminMedia/);
  assert.match(panelSource, /replaceTarget/);
  assert.match(panelSource, /createOpen/);
  assert.match(panelSource, /Stable media identity preserved/);

  // Dashboard host registration
  assert.match(hostSource, /media:\s*MediaLibraryPanel/);
});

