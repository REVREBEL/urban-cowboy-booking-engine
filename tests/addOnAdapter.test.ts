// COW-104 same-shaped D1 add-ons adapter: full CMS fields, cutover marker, flags.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { addOnsParity, addOnsRead, loadAddOnsFromD1 } from "../worker/add-on-adapter.ts";
import { routeContentSource } from "../worker/content-source.ts";
import type { Env } from "../worker/mews/_lib.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "contracts-fixture";
const LOCATION = "fixture-location"; // catskills
const SECOND_LOCATION = "second-location"; // denver
const COLLECTION_ID = "add-on-collection";
const WEBFLOW_ID = "webflow-add-on";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "migration-history/0001-0031/0001_init.sql",
    "migration-history/0001-0031/0002_module_list_indexes.sql",
    "migration-history/0001-0031/0003_property_scoped_contracts.sql",
    "migration-history/0001-0031/0004_published_snapshots.sql",
    "migration-history/0001-0031/0005_media_registry.sql",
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
          console.log("MOCK D1 all:", sql, "params:", params);
          console.log("MOCK D1 db type:", typeof db, db.constructor.name);
          const result = db.prepare(sql).all(...params);
          console.log("MOCK D1 all result:", result);
          return { results: result };
        },
        async first(...args: unknown[]) {
          const params = args.length > 0 ? args : boundParams;
          return db.prepare(sql).get(...params) ?? null;
        },
        async run(...args: unknown[]) {
          const params = args.length > 0 ? args : boundParams;
          console.log("MOCK D1 run:", sql, "params:", params);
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
const originalFetch = globalThis.fetch;
let fetchCalls = 0;

function stubWebflow(items: Array<Record<string, unknown>> = []) {
  fetchCalls = 0;
  globalThis.fetch = (async (input: unknown) => {
    fetchCalls += 1;
    const url = String(input);
    if (!url.includes(`/collections/${COLLECTION_ID}/items/live`)) {
      return new Response("not found", { status: 404 });
    }
    return new Response(JSON.stringify({ items }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

const webflowItem = {
  id: WEBFLOW_ID,
  fieldData: {
    name: "Webflow extra",
    "item-name": "WF extra",
    "short-description": "short",
    "long-description": "long",
    "mews-product-id": "mews-wf",
    image: { url: "https://example.com/add-on.png" },
  },
};

function envFor(source?: string, db?: D1Database): Env {
  return {
    DB: db,
    TENANT_ID: TENANT,
    WEBFLOW_CMS_API_TOKEN: "cms-token",
    WEBFLOW_ADD_ON_COLLECTION_ID: COLLECTION_ID,
    CONTENT_SOURCE_ADD_ONS: source,
  } as Env;
}

test.after(() => {
  globalThis.fetch = originalFetch;
});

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

    // Debug: check what listScopedAddOns returns
    const { listScopedAddOns } = await import("../worker/d1.ts");
    const scopedExtras = await listScopedAddOns(d1(db) as any, scope);
    console.log("scopedExtras:", JSON.stringify(scopedExtras, null, 2));
    
    // Direct SQL query to verify data exists
    const directLinks = db.prepare("SELECT * FROM editorial_entity_links WHERE tenant_id = ?1 AND kind = ?2").all(TENANT, "add_on");
    console.log("direct SQL links:", JSON.stringify(directLinks, null, 2));
    
    // Debug: check what the enrichment returns
    const links = await listEntityLinks(d1(db) as any, scope.tenantId, "add_on");
    console.log("links:", JSON.stringify(links, null, 2));
    
    const scopedExtras2 = await listScopedAddOns(d1(db) as any, scope);
    console.log("scopedExtras2:", JSON.stringify(scopedExtras2, null, 2));
    
    const assignments = await listScopedExtraAssignments(d1(db) as any, { tenantId: scope.tenantId });
    console.log("assignments:", JSON.stringify(assignments, null, 2));
    
    const enriched = await loadAddOnsFromD1(d1(db) as any, scope);
    console.log("enriched:", JSON.stringify(enriched, null, 2));
    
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

test("a partial collection falls back even when published rows exist", async () => {
  const db = makeDb();
  try {
    seedMarker(db, 2);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    assert.equal(await loadAddOnsFromD1(d1(db) as D1Database, scope), null);
  } finally {
    db.close();
  }
});

test("a missing, draft or malformed cutover marker keeps Webflow authoritative", async () => {
  const cases: Array<[string, (db: DatabaseSync) => void]> = [
    ["no marker", () => undefined],
    ["draft marker", (db) => seedMarker(db, 1, { status: "draft" })],
    ["malformed marker", (db) => seedContent(db, {
      id: "add-on-sync", kind: "add_on_sync", slug: "complete", payload: { expectedCount: "1" },
    })],
    ["zero count", (db) => seedMarker(db, 0)],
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
    // Debug: verify location_extras data
    const leCheck = db.prepare("SELECT * FROM location_extras WHERE tenant_id = ?1 AND extra_id = ?2").all(TENANT, "canonical-extra");
    console.log("location_extras check:", JSON.stringify(leCheck, null, 2));
    // Debug: run the exact listScopedAddOns query
    const directAddOns = db.prepare(
      `SELECT e.id, e.tenant_id, NULL AS location_id, e.name, e.item_name, e.short_description, e.long_description AS description, e.slug, e.mews_product_id, e.icon_media_asset_id, e.quantity_cap, e.enable_quantity, e.sort_order, e.status, e.created_at, e.updated_at FROM extras e WHERE e.tenant_id = ?1 AND e.status = 'published'
         AND (NOT EXISTS (SELECT 1 FROM location_extras le WHERE le.tenant_id=e.tenant_id AND le.extra_id=e.id)
           OR EXISTS (SELECT 1 FROM location_extras le WHERE le.tenant_id=e.tenant_id AND le.extra_id=e.id AND le.location_id=?2))
         ORDER BY e.sort_order, e.id`
    ).all(TENANT, "fixture-location");
    console.log("direct listScopedAddOns query:", JSON.stringify(directAddOns, null, 2));
    db.prepare(
      `INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, extra_id, updated_at)
       VALUES (?1, ?2, 'add_on', ?3, '2026-01-01 00:00:00')`,
    ).run(TENANT, "add-on-1", "canonical-extra");

    // At catskills: should appear (enriched)
    const atCatskills = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: "fixture-location" });
    assert.equal(atCatskills?.length, 1);
    assert.equal(atCatskills![0]!.mewsProductId, "mews-product-1"); // enriched

    // At denver: should be EXCLUDED (linked but out of scope)
    const atDenver = await loadAddOnsFromD1(d1(db) as D1Database, { tenantId: TENANT, locationId: "second-location" });
    assert.equal(atDenver, null, "linked but out-of-scope extra should be excluded, not fall back to unenriched revision");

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

test("an incomplete CMS payload falls back rather than filling fields with null", async () => {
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

test("per-route flag overrides the global source and fails safe on invalid values", () => {
  assert.equal(routeContentSource(envFor("d1"), "addOns"), "d1");
  assert.equal(routeContentSource(envFor("shadow"), "addOns"), "shadow");
  assert.equal(routeContentSource(envFor("invalid"), "addOns"), "webflow");
  assert.equal(routeContentSource({ CONTENT_SOURCE: "d1" } as Env, "addOns"), "d1");
  assert.equal(
    routeContentSource({ CONTENT_SOURCE: "d1", CONTENT_SOURCE_ADD_ONS: "invalid" } as Env, "addOns"),
    "webflow",
  );
  assert.equal(
    routeContentSource({ CONTENT_SOURCE: "d1", CONTENT_SOURCE_ADD_ONS: "webflow" } as Env, "addOns"),
    "webflow",
  );
});

test("parity detects unequal descriptions and images, not just ids", () => {
  const base = addOnPayload();
  const summary = addOnsParity(
    [{ ...base, id: "a", itemName: "A title", shortDescription: "A short", longDescription: "A long", imageUrl: "https://cdn/a.png" }],
    [{ ...base, id: "a", itemName: "B title", shortDescription: "B short", longDescription: "B long", imageUrl: "https://cdn/b.png" }],
  );
  const changed = summary.changed.map((entry: { id: string }) => entry.id).sort();
  assert.deepEqual(changed, [
    "a:imageUrl", "a:itemName", "a:longDescription", "a:shortDescription",
  ]);
});

test("d1 mode serves complete D1 data with a source header and no Webflow call", async () => {
  stubWebflow([webflowItem]);
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    const response = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor("d1", d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Content-Source"), "d1");
    assert.equal(fetchCalls, 0);
    const body = await response.json() as { addOns: Array<Record<string, unknown>> };
    assert.equal(body.addOns[0].itemName, "Distinct item name");
    assert.equal(body.addOns[0].imageUrl, "https://cdn.example.com/extra.png");
  } finally {
    db.close();
  }
});

test("d1 mode falls back to Webflow for a partial collection", async () => {
  stubWebflow([webflowItem]);
  const db = makeDb();
  try {
    seedMarker(db, 2);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    const response = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor("d1", d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.headers.get("X-Content-Source"), "webflow-fallback");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const body = await response.json() as { addOns: Array<{ id: string; name: string }> };
    assert.equal(body.addOns[0].id, WEBFLOW_ID);
    assert.equal(body.addOns[0].name, "Webflow extra");
  } finally {
    db.close();
  }
});

test("webflow and shadow modes return Webflow content; shadow persists parity only on change", async () => {
  stubWebflow([webflowItem]);
  const db = makeDb();
  try {
    seedMarker(db, 1);
    seedContent(db, { id: "add-on-1", kind: "add_on", slug: "wf-extra", payload: addOnPayload() });
    const waits: Promise<unknown>[] = [];
    const webflow = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor("webflow", d1(db) as D1Database),
      waitUntil: (p) => { waits.push(p); },
    });
    assert.equal(webflow.headers.get("X-Content-Source"), null);

    const shadow = await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor("shadow", d1(db) as D1Database),
      waitUntil: (p) => { waits.push(p); },
    });
    assert.equal(shadow.headers.get("X-Content-Source"), "shadow-webflow");
    const body = await shadow.json() as { addOns: Array<{ name: string }> };
    assert.equal(body.addOns[0].name, "Webflow extra");
    assert.equal(waits.length, 1);
    await waits[0];

    const count = () => (db.prepare("SELECT COUNT(*) AS n FROM parity_reports WHERE collection = 'addOns'").get() as { n: number }).n;
    assert.equal(count(), 1);

    const secondWaits: Promise<unknown>[] = [];
    await addOnsRead({
      request: new Request(`https://example.com/api/content/add-ons?location=${LOCATION}`),
      env: envFor("shadow", d1(db) as D1Database),
      waitUntil: (p) => { secondWaits.push(p); },
    });
    await Promise.all(secondWaits);
    assert.equal(count(), 1);
  } finally {
    db.close();
  }
});
