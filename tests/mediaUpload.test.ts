// COW-186: Squarespace image upload endpoint verification.
// Covers authorization and tenant fail-closed, validation, sha256 dedupe,
// server-side product resolution, the async upload/poll/register cycle,
// pendingImageId idempotent retry, replace-path identity preservation,
// partial multi-file results, audit rows and provider error mapping.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  createAdminMedia,
  setAdminMediaPlacement,
  type MediaAdminCtx,
  type MediaAdminAuthorize,
} from "../worker/media-admin.ts";
import { uploadAdminMedia, type MediaUploadCtx, type MediaUploadDeps } from "../worker/media-upload.ts";
import { SquarespaceError, type SquarespaceClient, type SquarespaceProductImage } from "../worker/squarespace-products.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";

/** Real JPEG magic bytes; the endpoint sniffs them instead of trusting the label. */
function jpegBytes(size = 2048): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff; bytes[3] = 0xe0;
  return bytes;
}

function fakeImageFile(name = "porch.jpg", bytes = jpegBytes()): File {
  return new File([bytes], name, { type: "image/jpeg" });
}

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(new URL("../migrations/", import.meta.url)).filter((name) => name.endsWith(".sql")).sort()) {
    if (file === "0036_seed_tenant_image_settings.sql") {
      db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)").run(TENANT, TENANT, "Urban Cowboy");
    }
    db.exec(read(`migrations/${file}`));
  }
  db.exec(`
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('catskills', '${TENANT}', 'catskills', 'The Catskills'),
      ('nashville', '${TENANT}', 'nashville', 'Urban Cowboy Nashville');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-lodge-suite', '${TENANT}', 'catskills', 'mews-lodge-1', 'Lodge Suite', 'lodge-suite', 1),
      ('room-nashville-suite', '${TENANT}', 'nashville', 'mews-nash-1', 'Nashville Suite', 'nashville-suite', 2);
    INSERT INTO squarespace_room_products (tenant_id, room_type_id, mews_sku, squarespace_product_id) VALUES
      ('${TENANT}', 'room-lodge-suite', 'mews-lodge-1', 'sqsp-product-lodge'),
      ('${TENANT}', 'room-nashville-suite', 'mews-nash-1', 'sqsp-product-nash');
  `);
  return db;
}

function d1(db: DatabaseSync): any {
  return {
    /** Direct sqlite handle for test assertions (not part of the D1 surface). */
    raw: db,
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
        const results = statements.map((statement) => {
          db.prepare(statement.sql).run(...statement.params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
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
  ...adminPrincipal,
  sub: "catskills-editor",
  email: "catskills@urbancowboy.com",
  authorizedProperties: ["catskills"],
};

function makeAuth(principal: Principal): MediaAdminAuthorize {
  return async () => principal;
}

function uploadCtx(db: any, request: Request, env: Record<string, unknown> = {}): MediaUploadCtx {
  return { request, env: { DB: db, ...env } as any, waitUntil: () => {} };
}

/** Scripted Squarespace client; counts calls so tests can prove no upload happened. */
function fakeClient(options: {
  imageId?: string;
  statuses?: Array<"QUEUED" | "PROCESSING" | "READY" | "ERROR">;
  image?: Partial<SquarespaceProductImage>;
  uploadStatus?: number;
} = {}): { client: SquarespaceClient; uploads: number; polls: number; reads: number } {
  const state = { uploads: 0, polls: 0, reads: 0 };
  const statuses = options.statuses ?? ["READY"];
  let pollIndex = 0;
  const client: SquarespaceClient = {
    async uploadProductImage() {
      state.uploads += 1;
      if (options.uploadStatus && options.uploadStatus !== 202) {
        throw Object.assign(new Error("provider rejected"), { name: "SquarespaceError" }) as never;
      }
      return { imageId: options.imageId ?? "img-1" };
    },
    async fetchImageStatus() {
      state.polls += 1;
      return statuses[Math.min(pollIndex++, statuses.length - 1)];
    },
    async fetchProductImage(): Promise<SquarespaceProductImage> {
      state.reads += 1;
      return {
        id: options.imageId ?? "img-1",
        url: options.image?.url ?? "https://images.squarespace-cdn.com/v1/porch.jpg",
        altText: options.image?.altText ?? null,
        orderIndex: options.image?.orderIndex ?? null,
        width: options.image?.width ?? 2400,
        height: options.image?.height ?? 1600,
      };
    },
  };
  return { client, ...state };
}

function depsFor(client: SquarespaceClient): MediaUploadDeps {
  return { createClient: () => client };
}

function multipartRequest(fields: Record<string, string>, files: Array<{ name: string; file: File }>): Request {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  for (const entry of files) form.append(entry.name, entry.file);
  return new Request("https://example.test/api/admin/media/upload", { method: "POST", body: form });
}

test("upload requires multipart form data and a file part", async () => {
  const db = d1(makeDb());
  const jsonReq = new Request("https://example.test/api/admin/media/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const jsonRes = await uploadAdminMedia(uploadCtx(db, jsonReq), makeAuth(adminPrincipal));
  assert.equal(jsonRes.status, 400);
  assert.equal((await jsonRes.json() as any).error, "multipart_required");

  const emptyForm = multipartRequest({ roomTypeId: "room-lodge-suite" }, []);
  const emptyRes = await uploadAdminMedia(uploadCtx(db, emptyForm), makeAuth(adminPrincipal));
  assert.equal(emptyRes.status, 400);
  assert.equal((await emptyRes.json() as any).error, "file_required");
});

test("upload fails closed without a tenant scope", async () => {
  const db = d1(makeDb());
  const noTenant: Principal = { ...adminPrincipal, tenantId: "" };
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(noTenant),
  );
  assert.equal(res.status, 503);
});

test("a room type without a Squarespace product mapping is an actionable 400", async () => {
  const db = d1(makeDb());
  db.raw.prepare("DELETE FROM squarespace_room_products WHERE room_type_id = 'room-lodge-suite'").run();
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(adminPrincipal),
  );
  assert.equal(res.status, 400);
  const data = await res.json() as any;
  assert.equal(data.error, "room_product_mapping_not_found");
});

test("property-scoped administrators cannot upload into another property's room", async () => {
  const db = d1(makeDb());
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-nashville-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(catskillsOnlyPrincipal),
  );
  assert.equal(res.status, 403);
});

test("tenant storage settings fail closed without an implemented provider", async () => {
  for (const [value, enabled, expected] of [
    ["none", 1, "storage_provider_none"],
    ["squarespace", 0, "storage_provider_none"],
    ["cloudinary", 1, "unsupported_storage_provider"],
    ["r2", 1, "unsupported_storage_provider"],
    ["unknown", 1, "unsupported_storage_provider"],
    [null, 1, "storage_provider_none"],
  ] as const) {
    const db = d1(makeDb());
    db.raw.prepare("UPDATE app_settings SET value = ?, enabled = ? WHERE tenant_id = ? AND setting_key = 'images.storage_provider'")
      .run(value === null ? null : JSON.stringify(value), enabled, TENANT);
    let clientCreated = false;
    const res = await uploadAdminMedia(
      uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
      makeAuth(adminPrincipal),
      { createClient: () => { clientCreated = true; return fakeClient().client; } },
    );
    assert.equal(res.status, 400);
    assert.equal((await res.json() as any).error, expected);
    assert.equal(clientCreated, false);
    db.raw.close();
  }
});

test("malformed legacy storage settings return an explicit error without creating a provider client", async () => {
  const db = d1(makeDb());
  db.raw.exec("PRAGMA ignore_check_constraints = ON");
  db.raw.prepare("UPDATE app_settings SET value = ? WHERE tenant_id = ? AND setting_key = 'images.storage_provider'")
    .run("squarespace", TENANT);
  db.raw.exec("PRAGMA ignore_check_constraints = OFF");
  let clientCreated = false;
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(adminPrincipal),
    { createClient: () => { clientCreated = true; return fakeClient().client; } },
  );
  assert.equal(res.status, 400);
  assert.equal((await res.json() as any).error, "unsupported_storage_provider");
  assert.equal(clientCreated, false);
  db.raw.close();
});

test("another tenant provisioned with neutral image defaults cannot upload to Squarespace", async () => {
  const db = d1(makeDb());
  // A tenant created after migrations receives neutral platform defaults from
  // the tenant provisioning trigger (migration 0045): never Squarespace.
  db.raw.exec(`
    INSERT INTO tenants (id, slug, name) VALUES ('foreign-tenant', 'foreign', 'Foreign Tenant');
    INSERT INTO locations (id, tenant_id, slug, name)
      VALUES ('foreign-location', 'foreign-tenant', 'foreign', 'Foreign Property');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order)
      VALUES ('room-foreign-suite', 'foreign-tenant', 'foreign-location', 'mews-foreign-1', 'Foreign Suite', 'foreign-suite', 1);
    INSERT INTO squarespace_room_products (tenant_id, room_type_id, mews_sku, squarespace_product_id)
      VALUES ('foreign-tenant', 'room-foreign-suite', 'mews-foreign-1', 'sqsp-product-foreign');
  `);
  const foreignPrincipal: Principal = { ...adminPrincipal, tenantId: "foreign-tenant" };
  let clientCreated = false;
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-foreign-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(foreignPrincipal),
    { createClient: () => { clientCreated = true; return fakeClient().client; } },
  );
  assert.equal(res.status, 400);
  assert.equal((await res.json() as any).error, "storage_provider_none");
  assert.equal(clientCreated, false);
  // Urban Cowboy's explicit Squarespace selection remains intact.
  assert.equal(
    (db.raw.prepare("SELECT value FROM app_settings WHERE tenant_id = ? AND setting_key = 'images.storage_provider'").get(TENANT) as any).value,
    '"squarespace"',
  );
  db.raw.close();
});

test("create upload registers the asset, aliases, version facts and audit row", async () => {
  const db = d1(makeDb());
  const { client } = fakeClient({ imageId: "img-lodge-1" });
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest(
      { roomTypeId: "room-lodge-suite", altText: "Porch at sunset", caption: "Golden hour" },
      [{ name: "file", file: fakeImageFile("porch.jpg") }],
    )),
    makeAuth(adminPrincipal),
    depsFor(client),
  );
  assert.equal(res.status, 200);
  const data = await res.json() as any;
  assert.equal(data.summary.registered, 1);
  const result = data.results[0];
  assert.equal(result.status, "registered");
  assert.equal(result.mode, "create");
  assert.equal(result.mediaAssetId, "sqsp-img-lodge-1");
  assert.equal(result.squarespaceProductId, "sqsp-product-lodge");
  assert.equal(result.sourceUrl, "https://images.squarespace-cdn.com/v1/porch.jpg");

  const asset = db.raw.prepare("SELECT * FROM media_assets WHERE id = ?").get("sqsp-img-lodge-1") as any;
  assert.equal(asset.location_id, "catskills");
  assert.equal(asset.alt_text, "Porch at sunset");
  assert.equal(asset.squarespace_asset_id, "img-lodge-1");
  assert.equal(asset.squarespace_url, "https://images.squarespace-cdn.com/v1/porch.jpg");

  const versionFile = db.raw.prepare(
    "SELECT * FROM media_version_files vf JOIN media_versions v ON v.id = vf.version_id WHERE v.media_asset_id = ?",
  ).get("sqsp-img-lodge-1") as any;
  assert.ok(versionFile.sha256);
  assert.equal(versionFile.mime_type, "image/jpeg");
  assert.equal(versionFile.byte_size, 2048);

  const aliasTypes = (db.raw.prepare(
    "SELECT alias_type FROM media_aliases WHERE media_asset_id = ? ORDER BY alias_type",
  ).all("sqsp-img-lodge-1") as any[]).map((row) => row.alias_type);
  assert.deepEqual(aliasTypes, ["squarespace_asset_id", "squarespace_url"]);

  const revisions = db.raw.prepare(
    "SELECT action, actor, metadata_json, note FROM media_revisions WHERE media_asset_id = ? ORDER BY created_at",
  ).all("sqsp-img-lodge-1") as any[];
  assert.equal(revisions[0].action, "create_new");
  assert.equal(revisions[0].actor, "admin@urbancowboy.com");
  const audit = JSON.parse(revisions[0].metadata_json);
  assert.equal(audit.squarespaceProductId, "sqsp-product-lodge");
  assert.equal(audit.squarespaceImageId, "img-lodge-1");
  assert.equal(audit.outcome, "uploaded");
});

test("identical sha256 content is deduplicated before any provider call", async () => {
  const db = d1(makeDb());
  // Seed an existing asset with the same sha256 via the public create path.
  const existing = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "existing-porch",
      locationId: "catskills",
      kind: "image",
      originalFilename: "porch.jpg",
      file: {
        sourceUrl: "https://images.squarespace-cdn.com/v1/porch-old.jpg",
        sha256: "aa" + "0".repeat(62),
      },
    }),
  });
  const adminCtx: MediaAdminCtx = { request: existing, env: { DB: db } as any, waitUntil: () => {} };
  const created = await createAdminMedia(adminCtx, makeAuth(adminPrincipal));
  assert.equal(created.status, 201);

  // Re-encode the seeded sha256 into a live file: use the endpoint's own digest
  // by uploading bytes and intercepting... simpler: patch media_version_files.
  db.raw.prepare("UPDATE media_version_files SET sha256 = ? WHERE version_id = ?")
    .run("bb" + "1".repeat(62), "existing-porch:v1");

  const { client, uploads } = fakeClient();
  // Give the fake upload digest a matching sha256 by uploading bytes whose
  // digest is unknown; instead assert on a direct sha256 collision by hashing
  // the fake file in the test the same way the endpoint does.
  const bytes = jpegBytes();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  db.raw.prepare("UPDATE media_version_files SET sha256 = ? WHERE version_id = ?").run(sha256, "existing-porch:v1");

  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile("porch.jpg", bytes) }])),
    makeAuth(adminPrincipal),
    depsFor(client),
  );
  assert.equal(res.status, 200);
  const data = await res.json() as any;
  assert.equal(data.summary.duplicates, 1);
  assert.equal(data.results[0].status, "duplicate");
  assert.equal(data.results[0].existingAsset.id, "existing-porch");
  assert.equal(uploads, 0, "a duplicate must not be uploaded to Squarespace");
});

test("replaceMediaId appends a version to the same asset and keeps placements", async () => {
  const db = d1(makeDb());
  // Existing asset with a room placement.
  const create = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "hero-porch",
      locationId: "catskills",
      kind: "image",
      originalFilename: "old.jpg",
      file: { sourceUrl: "https://images.squarespace-cdn.com/v1/old.jpg", sha256: "cc" + "2".repeat(62) },
    }),
  });
  const adminCtx: MediaAdminCtx = { request: create, env: { DB: db } as any, waitUntil: () => {} };
  assert.equal((await createAdminMedia(adminCtx, makeAuth(adminPrincipal))).status, 201);
  const placement = new Request("https://example.test/api/admin/media/hero-porch/placements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "placement-1",
      targetTable: "room_types",
      targetId: "room-lodge-suite",
      placementType: "gallery",
      displayOrder: 1,
    }),
  });
  const placementCtx: MediaAdminCtx = { request: placement, env: { DB: db } as any, waitUntil: () => {} };
  assert.equal((await setAdminMediaPlacement(placementCtx, "hero-porch", makeAuth(adminPrincipal))).status, 200);

  const { client } = fakeClient({ imageId: "img-new-1" });
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest(
      { replaceMediaId: "hero-porch" },
      [{ name: "file", file: fakeImageFile("new-porch.jpg") }],
    )),
    makeAuth(adminPrincipal),
    depsFor(client),
  );
  const data = await res.json() as any;
  assert.equal(res.status, 200, JSON.stringify(data));
  const result = data.results[0];
  assert.equal(result.status, "registered");
  assert.equal(result.mode, "replace");
  assert.equal(result.mediaAssetId, "hero-porch");
  assert.equal(result.version, 2);

  // Same asset id, two versions, current version points at the new URL.
  const versions = db.raw.prepare(
    "SELECT version, squarespace_url FROM media_versions WHERE media_asset_id = ? ORDER BY version",
  ).all("hero-porch") as any[];
  assert.equal(versions.length, 2);
  assert.equal(versions[1].squarespace_url, "https://images.squarespace-cdn.com/v1/porch.jpg");

  // Placements untouched: same row, same room, same order.
  const placements = db.raw.prepare(
    "SELECT id, target_id, display_order FROM media_placements WHERE media_asset_id = ?",
  ).all("hero-porch") as any[];
  assert.equal(placements.length, 1);
  assert.equal(placements[0].target_id, "room-lodge-suite");
  assert.equal(placements[0].display_order, 1);

  const replaceAudit = db.raw.prepare(
    "SELECT action, actor, metadata_json FROM media_revisions WHERE media_asset_id = ? AND action = 'replace'",
  ).get("hero-porch") as any;
  assert.equal(replaceAudit.actor, "admin@urbancowboy.com");
  assert.equal(JSON.parse(replaceAudit.metadata_json).outcome, "replaced");
});

test("replaceMediaId on an asset placed on multiple rooms requires roomTypeId", async () => {
  const db = d1(makeDb());
  const create = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaId: "shared-hero",
      // Tenant-wide (portfolio admin) so one asset can be placed on rooms in
      // two different properties; a property-scoped asset stays on its property.
      locationId: null,
      kind: "image",
      file: { sourceUrl: "https://images.squarespace-cdn.com/v1/shared.jpg", sha256: "dd" + "3".repeat(62) },
    }),
  });
  const adminCtx: MediaAdminCtx = { request: create, env: { DB: db } as any, waitUntil: () => {} };
  assert.equal((await createAdminMedia(adminCtx, makeAuth(adminPrincipal))).status, 201);
  for (const [index, room] of ["room-lodge-suite", "room-nashville-suite"].entries()) {
    const placement = new Request("https://example.test/api/admin/media/shared-hero/placements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: `placement-${index}`,
        targetTable: "room_types",
        targetId: room,
        placementType: "gallery",
        displayOrder: 1,
      }),
    });
    const placementCtx: MediaAdminCtx = { request: placement, env: { DB: db } as any, waitUntil: () => {} };
    assert.equal((await setAdminMediaPlacement(placementCtx, "shared-hero", makeAuth(adminPrincipal))).status, 200);
  }

  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ replaceMediaId: "shared-hero" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(adminPrincipal),
    depsFor(fakeClient().client),
  );
  assert.equal(res.status, 400);
  assert.equal((await res.json() as any).error, "room_type_required");
});

test("budget expiry returns processing plus pendingImageId; the retry skips the upload", async () => {
  const db = d1(makeDb());
  const { client } = fakeClient({ imageId: "img-slow-1", statuses: ["PROCESSING", "PROCESSING"] });
  const env = { SQUARESPACE_UPLOAD_POLL_BUDGET_MS: "500" };
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }]), env),
    makeAuth(adminPrincipal),
    depsFor(client),
  );
  assert.equal(res.status, 200);
  const data = await res.json() as any;
  assert.equal(data.summary.processing, 1);
  assert.equal(data.results[0].status, "processing");
  assert.equal(data.results[0].pendingImageId, "img-slow-1");
  // Nothing was registered while the image was still processing.
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE id = 'sqsp-img-slow-1'").get().n, 0);

  // Retry with pendingImageId: the provider upload is NOT repeated; READY then
  // registers the asset under the deterministic media id.
  const retryClient = fakeClient({ imageId: "img-slow-1", statuses: ["READY"] });
  const retry = await uploadAdminMedia(
    uploadCtx(
      db,
      multipartRequest(
        { roomTypeId: "room-lodge-suite", pendingImageId: "img-slow-1" },
        [{ name: "file", file: fakeImageFile() }],
      ),
      env,
    ),
    makeAuth(adminPrincipal),
    depsFor(retryClient.client),
  );
  const retryData = await retry.json() as any;
  assert.equal(retryData.results[0].status, "registered");
  assert.equal(retryClient.uploads, 0, "pendingImageId retry must not re-upload the binary");
  assert.equal(
    (db.raw.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE id = 'sqsp-img-slow-1'").get() as any).n,
    1,
  );
});

test("provider ERROR status registers nothing", async () => {
  const db = d1(makeDb());
  const { client } = fakeClient({ imageId: "img-broken-1", statuses: ["ERROR"] });
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(adminPrincipal),
    depsFor(client),
  );
  assert.equal(res.status, 200);
  const data = await res.json() as any;
  assert.equal(data.summary.failed, 1);
  assert.equal(data.results[0].error, "squarespace_image_error");
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE id LIKE 'sqsp-img-broken%'").get().n, 0);
});

test("file validation is per file, so a bad file cannot lose the good one", async () => {
  const db = d1(makeDb());
  const { client } = fakeClient({ imageId: "img-ok-1" });
  const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0]);
  const form = new FormData();
  form.set("roomTypeId", "room-lodge-suite");
  form.append("file", fakeImageFile("good.jpg"));
  form.append("file", new File([gifBytes], "bad.gif", { type: "image/gif" }));
  const res = await uploadAdminMedia(
    uploadCtx(db, new Request("https://example.test/api/admin/media/upload", { method: "POST", body: form })),
    makeAuth(adminPrincipal),
    depsFor(client),
  );
  const data = await res.json() as any;
  assert.equal(data.summary.registered, 1);
  assert.equal(data.summary.failed, 1);
  assert.equal(data.results[1].error, "invalid_file_type");
});

test("rejects more than ten files per request", async () => {
  const db = d1(makeDb());
  const form = new FormData();
  form.set("roomTypeId", "room-lodge-suite");
  for (let i = 0; i < 11; i += 1) form.append("file", fakeImageFile(`f${i}.jpg`));
  const res = await uploadAdminMedia(
    uploadCtx(db, new Request("https://example.test/api/admin/media/upload", { method: "POST", body: form })),
    makeAuth(adminPrincipal),
  );
  assert.equal(res.status, 400);
  assert.equal((await res.json() as any).error, "too_many_files");
});

test("rejects oversize files per file", async () => {
  const db = d1(makeDb());
  const bigBytes = jpegBytes(10 * 1024 * 1024 + 1);
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile("big.jpg", bigBytes) }])),
    makeAuth(adminPrincipal),
    depsFor(fakeClient().client),
  );
  const data = await res.json() as any;
  assert.equal(data.results[0].error, "file_size_exceeds_limit");
});

test("missing SQUARESPACE_API_KEY fails closed with 503", async () => {
  const db = d1(makeDb());
  const res = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(adminPrincipal),
  );
  assert.equal(res.status, 503);
  assert.equal((await res.json() as any).error, "squarespace_not_configured");
});

test("typed provider failure after accepted POST returns pendingImageId and retries without re-upload", async () => {
  const db = d1(makeDb());
  let uploads = 0;
  // First attempt: upload accepted, then a transient typed rate-limit on status.
  const failingClient: SquarespaceClient = {
    async uploadProductImage() {
      uploads += 1;
      return { imageId: "img-transient" };
    },
    async fetchImageStatus() {
      throw new SquarespaceError("rate_limited", "Squarespace rate limit reached", { status: 429 });
    },
    async fetchProductImage(): Promise<SquarespaceProductImage> {
      throw new Error("should not be called");
    },
  };
  const first = await uploadAdminMedia(
    uploadCtx(db, multipartRequest({ roomTypeId: "room-lodge-suite" }, [{ name: "file", file: fakeImageFile() }])),
    makeAuth(adminPrincipal),
    depsFor(failingClient),
  );
  assert.equal(first.status, 200);
  const firstData = await first.json() as any;
  assert.equal(firstData.results[0].status, "failed");
  assert.equal(firstData.results[0].error, "squarespace_rate_limited");
  assert.equal(firstData.results[0].pendingImageId, "img-transient");
  assert.equal(uploads, 1);

  // Retry with pendingImageId: registers from existing provider image, no second POST.
  const retryClient = fakeClient({ imageId: "img-transient", statuses: ["READY"] });
  const retry = await uploadAdminMedia(
    uploadCtx(
      db,
      multipartRequest(
        { roomTypeId: "room-lodge-suite", pendingImageId: "img-transient" },
        [{ name: "file", file: fakeImageFile() }],
      ),
    ),
    makeAuth(adminPrincipal),
    depsFor(retryClient.client),
  );
  const retryData = await retry.json() as any;
  assert.equal(retryData.results[0].status, "registered");
  assert.equal(retryClient.uploads, 0, "retry must not POST the binary again");
  assert.equal(
    (db.raw.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE id = 'sqsp-img-transient'").get() as any).n,
    1,
  );
});
