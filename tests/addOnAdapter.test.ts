// COW-217 canonical D1 add-ons adapter: full fields and explicit completeness.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { addOnsRead, loadAddOnsFromD1 } from "../worker/add-on-adapter.ts";
import type { Env } from "../worker/mews/_lib.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "contracts-fixture";
const LOCATION = "fixture-location"; // catskills
const SECOND_LOCATION = "second-location"; // denver

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "migration-history/0001-0031/0001_init.sql",
    "migration-history/0001-0031/0002_module_list_indexes.sql",
    "migration-history/0001-0031/0003_property_scoped_contracts.sql",
    "migration-history/0001-0031/0004_published_snapshots.sql",
    "migration-history/0001-0031/0005_media_registry.sql",
    "migration-history/0001-0031/0009_media_placement_flags.sql",
    "tests/fixtures/d1-contracts-fixture.sql",
  ]) db.exec(read(file));
  // COW-158 canonical extras surface used by the guest add-on enrichment.
  db.exec(`
    CREATE TABLE extras (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL,
      item_name TEXT, short_description TEXT, long_description TEXT, slug TEXT,
      mews_product_id TEXT, icon_media_asset_id TEXT, quantity_cap INTEGER,
      enable_quantity INTEGER, sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft', created_at TEXT, updated_at TEXT
    );
    CREATE TABLE location_extras (
      tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, extra_id TEXT NOT NULL
    );
    CREATE TABLE editorial_entity_links (
      tenant_id TEXT NOT NULL, content_item_id TEXT NOT NULL, kind TEXT NOT NULL,
      group_location_id TEXT, location_id TEXT, building_id TEXT, room_type_id TEXT,
      room_type_group_id TEXT, amenity_id TEXT, policy_definition_id TEXT, rate_id TEXT,
      extra_id TEXT, outlet_id TEXT, event_id TEXT, upgrade_id TEXT, icon_id TEXT,
      rate_theme_id TEXT, setting_id TEXT, copy_id TEXT, updated_at TEXT,
      PRIMARY KEY (tenant_id, content_item_id)
    );
  `);
  return db;
}

function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let boundParams: unknown[] = [];
      return {
        bind(...values: unknown[]) {
          boundParams = values;
          return this;
        },
        async all(...args: unknown[]) {
          const params = args.length > 0 ? args : boundParams;
      const result = db.prepare(sql).all(...params);
      return { results: result };
        },
        async first(...args: unknown[]) {
          const params = args.length > 0 ? args : boundParams;
          return db.prepare(sql).get(...params) ?? null;
        },
        async run(...args: unknown[]) {
          const params = args.length > 0 ? args : boundParams;
          return db.prepare(sql).run(...params);
        },
      };
    },
  };
}

interface Seed {
  id: string;
  kind: string;
  slug: string;
  payload: Record<string, unknown>;
  status?: "published" | "draft";
  location?: string | null;
  tenant?: string;
}

function seedContent(db: DatabaseSync, row: Seed) {
  const revision = `${row.id}-r1`;
  db.prepare(
    `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  ).run(row.id, row.tenant ?? TENANT, row.location === undefined ? LOCATION : row.location,
    row.kind, row.slug, row.status ?? "published", revision);
  db.prepare(
    `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by)
     VALUES (?1, ?2, 1, ?3, 'test')`,
  ).run(revision, row.id, JSON.stringify(row.payload));
}

const addOnPayload = (overrides: Record<string, unknown> = {}) => ({
  id: "wf-extra",
  name: "Display name",
  itemName: "Distinct item name",
  shortDescription: "Short card copy",
  longDescription: "Longer description that differs from short copy",
  mewsProductId: "mews-product-1",
  imageUrl: "https://cdn.example.com/extra.png",
  ...overrides,
});

function seedMarker(db: DatabaseSync, expectedCount: number, overrides: Partial<Seed> = {}) {
  seedContent(db, {
    id: "add-on-sync", kind: "add_on_sync", slug: "complete",
    payload: { expectedCount }, ...overrides,
  });
}

const scope = { tenantId: TENANT, locationId: LOCATION };

function envFor(db?: D1Database): Env {
  return {
    DB: db,
    TENANT_ID: TENANT,
    MEWS_HOTEL_ID: "hotel-identity",
    MEWS_CONFIG_ID: "hotel-config",
  } as Env;
}

test("a complete published CMS collection preserves every distinct display field", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    const result = await loadAddOnsFromD1(d1(db) as D1Database, scope);
    assert.deepEqual(result, [{
      id: "wf-extra",
      name: "Display name",
      itemName: "Distinct item name",
      shortDescription: "Short card copy",
      longDescription: "Longer description that differs from short copy",
      mewsProductId: "mews-product-1",
      imageUrl: "https://cdn.example.com/extra.png",
    }]);
  } finally {
    db.close();
  }
});

test("a linked canonical extras row supplies order, quantity and assignments without replacing revision copy", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    db.prepare(
      `INSERT INTO extras (id, tenant_id, name, item_name, short_description, long_description,
         mews_product_id, quantity_cap, enable_quantity, sort_order, status, created_at, updated_at)
       VALUES ('canonical-extra', ?1, 'Canonical name', 'Canonical menu', 'Canonical short',
         'Canonical long', 'mews-canonical', 4, 1, 7, 'published', 'now', 'now')`,
    ).run(TENANT);
    db.prepare("INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?1, ?2, ?3)")
      .run(TENANT, LOCATION, "canonical-extra");
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, extra_id, updated_at)
       VALUES (?1, ?2, 'add_on', ?3, '2026-01-01 00:00:00')`,
    ).run(TENANT, "add-on-1", "canonical-extra");

    
    const result = await loadAddOnsFromD1(d1(db) as D1Database, scope);
    assert.equal(result?.length, 1);
    const item = result![0]!;
    // Revision copy stays authoritative for guest-facing text.
    assert.equal(item.itemName, "Distinct item name");
    assert.equal(item.longDescription, "Longer description that differs from short copy");
    // Canonical structure is filled in.
    assert.equal(item.mewsProductId, "mews-canonical");
    assert.equal(item.sortOrder, 7);
    assert.equal(item.quantityCap, 4);
    assert.equal(item.enableQuantity, true);
    assert.deepEqual(item.locationIds, [LOCATION]);
  } finally {
    db.close();
  }
});

test("a partial collection is incomplete even when published rows exist", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 2);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    assert.equal(await loadAddOnsFromD1(d1(db) as D1Database, scope), null);
  } finally {
    db.close();
  }
});

test("a missing, draft or malformed completion marker is explicitly incomplete", async () => {
  const cases: Array<[string, (db: DatabaseSync) => void]> = [
    ["no marker", () => undefined],
    ["draft marker", (db) => seedMarker(db, 1, { status: "draft" })],
    ["malformed marker", (db) => seedContent(db, {
      id: "add-on-sync", kind: "add_on_sync", slug: "complete", payload: { expectedCount: "1" },
    })],
  ];
  for (const [name, setup] of cases) {
    const db = makeDb();
    try {
      setup(db);
      seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
      assert.equal(await loadAddOnsFromD1(d1(db) as D1Database, scope), null, name);
    } finally {
      db.close();
    }
  }
});

test("a valid zero-count completion marker returns a canonical empty collection", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 0);
    assert.deepEqual(await loadAddOnsFromD1(d1(db) as D1Database, scope), []);
  } finally {
    db.close();
  }
});

test("a linked extra assigned to one property is excluded from another property", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    // Add canonical extra assigned ONLY to catskills (fixture-location)
    db.prepare(
      `INSERT INTO extras (id, tenant_id, name, mews_product_id, status, created_at, updated_at) VALUES ('canonical-extra', ?1, 'Canonical', 'mews-canonical', 'published', 'now', 'now')`,
    ).run(TENANT);
    // Use the location ID "fixture-location" (not the slug "catskills")
    db.prepare("INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES (?1, ?2, ?3)")
      .run(TENANT, "fixture-location", "canonical-extra");
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, extra_id, updated_at)
       VALUES (?1, ?2, 'add_on', ?3, '2026-01-01 00:00:00')`,
    ).run(TENANT, "add-on-1", "canonical-extra");

    // At catskills: should appear (enriched)
    const atCatskills = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: "fixture-location" });
    assert.equal(atCatskills?.length, 1, JSON.stringify(atCatskills));
    assert.equal(atCatskills![0]!.mewsProductId, "mews-canonical"); // canonical reference is authoritative

    // At denver: should be EXCLUDED (linked but out of scope)
    const atDenver = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: "second-location" });
    assert.equal(atDenver, null, "linked but out-of-scope extra makes the published count incomplete");

    // Tenant-wide (no location): should appear
    const tenantWide = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT });
    assert.equal(tenantWide?.length, 1);
  } finally {
    db.close();
  }
});

test("an unlinked legacy item (tenant-wide) is returned only when no location is scoped", async () => {
  const db = makeDb();
  try {
    // Create a tenant-wide (NULL location) sync marker for the legacy add-on
    seedMarker(db, 1, { id: "tenant-wide-sync", location: null });
    // Create the legacy add-on as tenant-wide (location_id = NULL)
    seedContent(db, { 
      id: "add-on-legacy", 
      kind: "add_on", 
      slug: "legacy", 
      location: null,  // tenant-wide
      payload: addOnPayload({ id: "legacy-id", mewsProductId: "mews-legacy" }) 
    });
    // No editorial_entity_links entry

    // At catskills: should NOT appear (tenant-wide items filtered out when location is scoped)
    const atCatskills = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: "fixture-location" });
    assert.equal(atCatskills, null);

    // At denver: should NOT appear (tenant-wide items filtered out when location is scoped)
    const atDenver = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: "second-location" });
    assert.equal(atDenver, null);

    // Tenant-wide (no location scope): SHOULD appear
    const tenantWide = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT });
    assert.equal(tenantWide?.length, 1);
    assert.equal(tenantWide![0]!.id, "legacy-id");
    assert.equal(tenantWide![0]!.mewsProductId, "mews-legacy");
  } finally {
    db.close();
  }
});

test("an incomplete published payload is rejected rather than filled with null", async () => {
  const variants: Array<[string, Record<string, unknown>]> = [
    ["missing imageUrl", { imageUrl: undefined }],
    ["missing itemName", { itemName: undefined }],
    ["missing longDescription", { longDescription: undefined }],
    ["wrong image type", { imageUrl: 42 }],
    ["empty name", { name: "   " }],
  ];
  for (const [name, overrides] of variants) {
    const db = makeDb();
    try {
      seedMarker(db, 1);
      seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload(overrides) });
      assert.equal(await loadAddOnsFromD1(d1(db) as D1Database, scope), null, name);
    } finally {
      db.close();
    }
  }
});

test("tenant and location scoping are enforced for the marker and the collection", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    seedMarker(db, 1, { id: "other-sync", location: SECOND_LOCATION });
    assert.equal(await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: SECOND_LOCATION }), null);
    assert.equal(await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: "other-tenant" }), null);
  } finally {
    db.close();
  }
});

test("guest route serves complete D1 content without Webflow credentials", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    const response = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor(d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Content-Source"), "d1");
    const body = await response.json() as { addOns: Array<Record<string, unknown>> };
    assert.equal(body.addOns[0].itemName, "Distinct item name");
    assert.equal(body.addOns[0].imageUrl, "https://cdn.example.com/extra.png");
  } finally {
    db.close();
  }
});

test("guest route fails explicitly on incomplete D1 and does not fall back", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 2);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    const response = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor(d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "d1_content_incomplete" });
  } finally {
    db.close();
  }
});

test("guest route fails explicitly when required enrichment schema is missing", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 0);
    db.exec("DROP TABLE extras");
    const response = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor(d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "d1_read_failed" });
  } finally {
    db.close();
  }
});

test("guest property key resolves only through the configured Mews identity", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    db.prepare("UPDATE locations SET mews_hotel_id='hotel-identity' WHERE tenant_id=?1 AND id=?2")
      .run(TENANT, LOCATION);
    const response = await addOnsRead({
      request: new Request("https://example.com/api/content/add-ons?property=hotel"),
      env: envFor(d1(db)),
      waitUntil: () => undefined,
    });
    assert.equal(response.headers.get("X-Content-Source"), "d1");
    const body = await response.json() as { addOns: Array<{ id: string }> };
    assert.equal(body.addOns[0].id, "wf-extra");
    const invalid = await addOnsRead({
      request: new Request("https://example.com/api/content/add-ons?property=unknown"),
      env: envFor(d1(db)),
      waitUntil: () => undefined,
    });
    assert.equal(invalid.status, 404);
    assert.deepEqual(await invalid.json(), { error: "property_not_found" });
  } finally { db.close(); }
});
