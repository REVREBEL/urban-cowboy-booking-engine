import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import worker from "../../../worker/src/index.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const TENANT_ID = "urban-cowboy";
const LOCATION_ID = "loc-catskills";
const OTHER_LOCATION_ID = "loc-nashville";
const HOTEL_ID = "mews-hotel-catskills";
const CONFIG_ID = "mews-config-catskills";
const MEWS_PRODUCT_ID = "cad13cb9-752d-49e8-b5d3-b124016d3aa8";
const REGISTRY_URL = "https://cdn.prod.website-files.com/extras/wine-registry.jpg";

function createD1Adapter(sqliteDb) {
  return {
    prepare(sql) {
      let params = [];
      const stmt = {
        bind(...values) {
          params = values.map((v) => (v === undefined ? null : v));
          return stmt;
        },
        async first() {
          const row = sqliteDb.prepare(sql).get(...params);
          return row ?? null;
        },
        async all() {
          const results = sqliteDb.prepare(sql).all(...params);
          return { results, success: true };
        },
        async run() {
          const info = sqliteDb.prepare(sql).run(...params);
          return { success: true, meta: { changes: Number(info.changes) } };
        },
      };
      return stmt;
    },
  };
}

let sqlite;
let db;
const ctx = { waitUntil() {}, passThroughOnException() {} };

function baseEnv(extra = {}) {
  return {
    DB: db,
    TENANT_ID,
    MEWS_HOTEL_ID: HOTEL_ID,
    MEWS_CONFIG_ID: CONFIG_ID,
    ...extra,
  };
}

before(() => {
  sqlite = new DatabaseSync(":memory:");
  const migrationsDir = resolve(repoRoot, "OLD/migrations");
  const manifest = JSON.parse(readFileSync(resolve(migrationsDir, "manifest.json"), "utf8"));
  for (const migration of manifest.migrations) {
    sqlite.exec(readFileSync(resolve(migrationsDir, migration.file), "utf8"));
  }

  sqlite
    .prepare(`INSERT INTO tenants (id, slug, name) VALUES (?, 'urban-cowboy', 'Urban Cowboy')`)
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO locations (id, tenant_id, slug, name, full_name, city, state, time_zone, mews_hotel_id)
       VALUES (?, ?, 'catskills', 'Catskills', 'Urban Cowboy Lodge Catskills', 'Big Indian', 'NY', 'America/New_York', ?)`,
    )
    .run(LOCATION_ID, TENANT_ID, HOTEL_ID);
  sqlite
    .prepare(
      `INSERT INTO locations (id, tenant_id, slug, name, full_name, city, state, time_zone, mews_hotel_id)
       VALUES (?, ?, 'nashville', 'Nashville', 'Urban Cowboy Nashville', 'Nashville', 'TN', 'America/Chicago', 'mews-hotel-nash')`,
    )
    .run(OTHER_LOCATION_ID, TENANT_ID);

  // Sync marker expecting 3 published add_on items at Catskills.
  sqlite
    .prepare(
      `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
       VALUES ('ci-sync', ?, ?, 'add_on_sync', 'complete', 'published', 'cr-sync-1')`,
    )
    .run(TENANT_ID, LOCATION_ID);
  sqlite
    .prepare(
      `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at)
       VALUES ('cr-sync-1', 'ci-sync', 1, ?, datetime('now'))`,
    )
    .run(JSON.stringify({ expectedCount: 3 }));

  const seedAddonItem = (id, slug, payload) => {
    const revId = `cr-${id}`;
    sqlite
      .prepare(
        `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
         VALUES (?, ?, ?, 'add_on', ?, 'published', ?)`,
      )
      .run(id, TENANT_ID, LOCATION_ID, slug, revId);
    sqlite
      .prepare(
        `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at)
         VALUES (?, ?, 1, ?, datetime('now'))`,
      )
      .run(revId, id, JSON.stringify(payload));
  };

  seedAddonItem("ci-wine", "wine", {
    id: "addon-wine",
    name: "Let's Drink Wine",
    itemName: "Let's Drink Wine",
    shortDescription: "Bottle in room",
    longDescription: null,
    mewsProductId: "stale-id",
    imageUrl: "https://cdn.prod.website-files.com/stale.jpg",
  });
  seedAddonItem("ci-nash-only", "nash-only", {
    id: "addon-nash",
    name: "Nashville Exclusive",
    itemName: "Nashville Exclusive",
    shortDescription: "Only in Nashville",
    longDescription: null,
    mewsProductId: MEWS_PRODUCT_ID,
    imageUrl: "https://cdn.prod.website-files.com/nash.jpg",
  });
  seedAddonItem("ci-legacy", "legacy-unsafe", {
    id: "addon-legacy",
    name: "Unlinked Extra",
    itemName: "Unlinked Extra",
    shortDescription: "Legacy unlinked row",
    longDescription: null,
    mewsProductId: "legacy-mews-id",
    imageUrl: "javascript:alert(1)",
  });

  // Canonical extras rows + links + location scoping + registry media.
  sqlite
    .prepare(
      `INSERT INTO extras (id, tenant_id, name, item_name, short_description, long_description, mews_product_id, quantity_cap, enable_quantity, sort_order, status)
       VALUES ('ex-wine', ?, 'Wine', 'Let''s Drink Wine', 'Short wine', 'Long wine copy', ?, 3, 1, 5, 'published')`,
    )
    .run(TENANT_ID, MEWS_PRODUCT_ID);
  sqlite
    .prepare(
      `INSERT INTO extras (id, tenant_id, name, item_name, short_description, long_description, mews_product_id, sort_order, status)
       VALUES ('ex-nash', ?, 'Nash', 'Nashville Exclusive', 'Short nash', null, ?, 1, 'published')`,
    )
    .run(TENANT_ID, MEWS_PRODUCT_ID);
  sqlite
    .prepare(
      `INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?, ?, 'ex-wine')`,
    )
    .run(TENANT_ID, LOCATION_ID);
  sqlite
    .prepare(
      `INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?, ?, 'ex-nash')`,
    )
    .run(TENANT_ID, OTHER_LOCATION_ID);
  sqlite
    .prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, extra_id)
       VALUES (?, 'ci-wine', 'add_on', 'ex-wine')`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, extra_id)
       VALUES (?, 'ci-nash-only', 'add_on', 'ex-nash')`,
    )
    .run(TENANT_ID);

  sqlite
    .prepare(
      `INSERT INTO media_assets (id, tenant_id, location_id, kind, squarespace_url)
       VALUES ('ma-wine', ?, ?, 'image', ?)`,
    )
    .run(TENANT_ID, LOCATION_ID, REGISTRY_URL);
  sqlite
    .prepare(
      `INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order)
       VALUES ('mp-wine', ?, 'ma-wine', 'extras', 'ex-wine', 'hero', 0)`,
    )
    .run(TENANT_ID);

  db = createD1Adapter(sqlite);
});

after(() => {
  sqlite?.close();
});

test("GET /api/content/add-ons fails closed without DB or sync marker", async () => {
  const noDbRes = await worker.fetch(
    new Request("https://book.example.test/api/content/add-ons"),
    baseEnv({ DB: undefined }),
    ctx,
  );
  assert.equal(noDbRes.status, 503);

  const missingMarkerRes = await worker.fetch(
    new Request(`https://book.example.test/api/content/add-ons?location=${OTHER_LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(missingMarkerRes.status, 503);
  assert.deepEqual(await missingMarkerRes.json(), { error: "d1_content_incomplete" });
});

test("GET /api/content/add-ons enriches canonical extras, scopes locations, and sanitizes URLs", async () => {
  const res = await worker.fetch(
    new Request(`https://book.example.test/api/content/add-ons?location=${LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Content-Source"), "d1");
  const body = await res.json();

  // Nashville-only extra filtered out; Catskills linked wine + legacy unlinked row kept.
  assert.equal(body.addOns.length, 2);

  const wine = body.addOns.find((item) => item.id === "addon-wine");
  assert.ok(wine);
  assert.equal(wine.mewsProductId, MEWS_PRODUCT_ID);
  assert.equal(wine.sortOrder, 5);
  assert.equal(wine.quantityCap, 3);
  assert.equal(wine.enableQuantity, true);
  assert.deepEqual(wine.locationIds, [LOCATION_ID]);
  assert.equal(wine.longDescription, "Long wine copy");
  assert.equal(wine.imageUrl, REGISTRY_URL);

  const legacy = body.addOns.find((item) => item.id === "addon-legacy");
  assert.ok(legacy);
  assert.equal(legacy.imageUrl, null);
});
