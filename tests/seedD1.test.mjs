// Verifies the generated Webflow -> D1 seed against the real schema, with
// SQLite foreign-key enforcement enabled. Run with: npm run test:seed
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const CATSKILLS_ID = "6abc9142d98b325b2821ca23";
const TENANT = "urban-cowboy";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(read("migration-history/0001-0031/0001_init.sql"));
  // 0003 creates the provenance/alias tables that the regenerated seed fills.
  db.exec(read("migration-history/0001-0031/0003_property_scoped_contracts.sql"));
  // COW-73: seed.sql now imports published amenity editorial values.
  db.exec(read("migration-history/0001-0031/0007_amenity_editorial.sql"));
  // COW-97: publication state for room types and locations.
  db.exec(read("migration-history/0001-0031/0012_editorial_publication_state.sql"));
  db.exec(read("seed.sql"));
  return db;
}
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test("seed applies cleanly to schema with FK enforcement", () => {
  const db = makeDb();
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  db.close();
});

test("per-table counts match the reconciliation plan", () => {
  const db = makeDb();
  const expected = {
    tenants: 1,
    locations: 4,
    location_publications: 4,
    buildings: 9,
    room_types: 22,
    room_type_publications: 22,
    amenities: 76,
    amenity_editorial: 76,
    events: 8,
    offers: 8,
    add_ons: 9,
    room_type_amenities: 253,
    rate_merchandising: 5,
    content_items: 25,
    content_revisions: 25,
    media_assets: 0,
    media_versions: 0,
    photo_hotspots: 0,
  };
  for (const [table, n] of Object.entries(expected)) {
    assert.equal(count(db, table), n, `${table} row count`);
  }
  db.close();
});

test("location and Mews mappings are populated, not NULL", () => {
  const db = makeDb();
  for (const table of ["buildings", "room_types"]) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE location_id IS NULL`).get().n, 0);
    assert.equal(
      db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE location_id != ?`).get(CATSKILLS_ID).n,
      0,
      `${table} should be scoped to Catskills`,
    );
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM room_types WHERE mews_room_category_id IS NULL OR mews_room_category_id = ''").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM add_ons WHERE mews_product_id IS NULL OR mews_product_id = ''").get().n, 0);
  db.close();
});

test("only the documented Catskills Mews hotel ID is mapped", () => {
  const db = makeDb();
  assert.equal(
    db.prepare("SELECT mews_hotel_id FROM locations WHERE slug='catskills'").get().mews_hotel_id,
    "8bd38131-c371-4625-9c29-b10600705d34",
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM locations WHERE mews_hotel_id IS NOT NULL AND slug != 'catskills'").get().n,
    0,
  );
  db.close();
});

test("field mapping report classifies every exported field", () => {
  const map = JSON.parse(read("docs/generated/cms-field-mapping.json"));
  assert.equal(map.snapshotDate, "2026-11-15");
  assert.equal(map.collections.length, 12);
  for (const collection of map.collections) {
    assert.ok(collection.fields.length > 0, `${collection.sourceCollection} has fields`);
    for (const field of collection.fields) {
      assert.ok(["mapped", "metadata", "unmapped"].includes(field.status), `${field.field} status`);
      if (field.status === "mapped") assert.ok(field.targets.length > 0, `${field.field} has a target`);
      if (field.status === "unmapped") assert.ok(field.reason, `${field.field} has a reason`);
    }
  }
  const locations = map.collections.find((c) => c.sourceCollection === "locations");
  assert.equal(locations.fields.find((f) => f.field === "id").targets[0], "locations.id");
  const hotspots = map.collections.find((c) => c.sourceCollection === "photoHotspots");
  assert.deepEqual(hotspots.d1Targets, []);
  assert.ok(hotspots.fields.every((f) => f.status !== "mapped"));

  // A claimed payload target must actually be present in the generated seed.
  const db = makeDb();
  const payloads = db.prepare(
    "SELECT cr.payload_json, ci.kind FROM content_revisions cr JOIN content_items ci ON ci.id = cr.content_item_id",
  ).all().map((row) => ({ kind: row.kind, keys: new Set(Object.keys(JSON.parse(row.payload_json))) }));
  const siteSettings = payloads.find((p) => p.kind === "site_settings");
  assert.ok(siteSettings, "site_settings revision exists");
  const allKeys = new Set(payloads.flatMap((p) => [...p.keys]));
  for (const collection of map.collections) {
    for (const field of collection.fields) {
      const target = field.targets.find((t) => t.includes("payload_json"));
      if (!target) continue;
      const siteKey = target.match(/site_settings\.([A-Za-z]+)\)/)?.[1];
      if (siteKey) {
        assert.ok(siteSettings.keys.has(siteKey), `${field.field} maps to site_settings.${siteKey}`);
      } else {
        assert.ok(allKeys.has(field.field), `${collection.sourceCollection}.${field.field} is a payload key`);
      }
    }
  }
  for (const field of [
    "feature-headline-1", "feature-paragraph-1", "feature-headline-2",
    "feature-paragraph-2", "feature-headline-3", "feature-paragraph-3",
  ]) {
    assert.equal(siteSettings.keys.has(field), false, `${field} is not in the site_settings payload`);
  }
  assert.deepEqual(
    [...siteSettings.keys].sort(),
    [
      "demoLayout", "enableDemoEngine", "enableEventDatesQuickSelection",
      "enableFeatureSection", "productionLayout",
    ],
    "site_settings contains exactly the five published behavior controls",
  );
  assert.ok(locations.d1Targets.includes("content_provenance"));
  db.close();
});

test("events satisfy NOT NULL starts_at and publication flags", () => {
  const db = makeDb();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events WHERE starts_at IS NULL").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events WHERE display_flag = 1").get().n, 8);
  db.close();
});

test("editorial status and field-level fixes are present", () => {
  const db = makeDb();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM offers WHERE status = 'published'").get().n, 5);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM offers WHERE status = 'draft'").get().n, 3);
  const cake = db.prepare("SELECT description FROM add_ons WHERE id = '6ac3657002f7d9d8f917db42'").get();
  assert.match(cake.description, /^Mark a birthday/);
  assert.equal(db.prepare("SELECT image_name, image_path FROM amenities WHERE image_name IS NOT NULL OR image_path IS NOT NULL").all().length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM room_type_amenities WHERE excluded = 1").get().n, 21);
  db.close();
});

test("versioned content model carries the three collections with correct publication", () => {
  const db = makeDb();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items WHERE kind = 'instagram'").get().n, 20);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items WHERE kind = 'outlet'").get().n, 3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_items WHERE kind = 'policy'").get().n, 1);
  assert.equal(db.prepare("SELECT status FROM content_items WHERE kind = 'policy'").get().status, "draft");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_revisions WHERE payload_json IS NULL OR payload_json = ''").get().n, 0);
  db.close();
});

test("every imported record carries source provenance", () => {
  const db = makeDb();
  const report = JSON.parse(read("docs/generated/d1-reconciliation.json"));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_provenance").get().n, report.provenanceRows);
  assert.ok(report.provenanceRows >= 160, "at least the represented source records have provenance");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_provenance WHERE source_snapshot_date IS NULL OR source_hash IS NULL").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM content_provenance WHERE source_system != 'webflow_cms'").get().n, 0);
  const roomType = db.prepare("SELECT source_id, source_collection, location_id FROM content_provenance WHERE target_table='room_types' LIMIT 1").get();
  assert.equal(roomType.source_collection, "roomTypes");
  assert.ok(roomType.source_id && roomType.location_id);
  db.close();
});

test("published Catskills site settings are imported with exact Webflow semantics", () => {
  const db = makeDb();
  const item = db.prepare("SELECT id, status, location_id, current_revision_id FROM content_items WHERE kind='site_settings'").get();
  assert.ok(item);
  assert.equal(item.status, "published");
  assert.equal(item.location_id, CATSKILLS_ID);
  const payload = JSON.parse(db.prepare("SELECT payload_json FROM content_revisions WHERE id=?").get(item.current_revision_id).payload_json);
  assert.equal(payload.productionLayout, "photo");
  assert.equal(payload.demoLayout, "photo");
  assert.equal(payload.enableDemoEngine, false);
  assert.equal(payload.enableEventDatesQuickSelection, false);
  assert.equal(payload.enableFeatureSection, false);
  db.close();
});

test("no fake foreign keys or placeholder media were introduced", () => {
  const seed = read("seed.sql");
  assert.doesNotMatch(seed, /placeholder-media/i);
  assert.doesNotMatch(seed, /PRAGMA\s+foreign_keys\s*=\s*(OFF|0)/i);
  assert.doesNotMatch(seed, /INSERT\s+OR\s+IGNORE/i);
});

test("publication state marks the single Webflow draft room type", () => {
  const db = makeDb();
  const drafts = db.prepare(
    "SELECT room_type_id FROM room_type_publications WHERE status = 'draft'",
  ).all().map((r) => r.room_type_id);
  assert.deepEqual(drafts, ["6abd4a1debcab0ea7e461c9a"]);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM location_publications WHERE status = 'published'").get().n,
    4,
  );
  db.close();
});

test("seed is idempotent", () => {
  const db = makeDb();
  const before = Object.fromEntries(
    ["tenants", "locations", "location_publications", "buildings", "room_types", "room_type_publications", "amenities", "amenity_editorial", "events", "offers", "add_ons", "room_type_amenities", "content_items", "content_revisions"]
      .map((t) => [t, count(db, t)]),
  );
  db.exec(read("seed.sql"));
  const after = Object.fromEntries(Object.keys(before).map((t) => [t, count(db, t)]));
  assert.deepEqual(after, before);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("reseeding preserves editor-published amenity values", () => {
  const db = makeDb();
  const id = db.prepare("SELECT amenity_id FROM amenity_editorial LIMIT 1").get().amenity_id;
  db.prepare("UPDATE amenity_editorial SET short_name = 'Editor owned', long_description = 'Published by an editor' WHERE amenity_id = ?").run(id);
  db.exec(read("seed.sql"));
  const row = db.prepare("SELECT short_name, long_description FROM amenity_editorial WHERE amenity_id = ?").get(id);
  assert.equal(row.short_name, "Editor owned");
  assert.equal(row.long_description, "Published by an editor");
  db.close();
});

test("reconciliation report matches generated SQL and source scope", () => {
  const report = JSON.parse(read("docs/generated/d1-reconciliation.json"));
  assert.equal(report.totalSourceRecords, 398);
  assert.equal(report.structurallyRepresentedSourceRecords, 136);
  assert.ok(report.provenanceRows > 0);
  assert.ok(report.files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256)));
  assert.equal(report.relationships.roomAmenityRows, 253);
  assert.equal(report.relationships.hotspotsExcluded, 238);
  assert.equal(report.tenantId, TENANT);
  assert.deepEqual(report.destinationRows.room_type_amenities, 253);
  assert.equal(report.destinationRows.room_type_publications, 22);
  assert.equal(report.destinationRows.location_publications, 4);
  assert.equal(
    Object.values(report.destinationRows).reduce((a, b) => a + b, 0),
    547,
  );
});

test("each location has its actual IANA time zone", () => {
  const db = makeDb();
  const zones = {
    catskills: "America/New_York",
    denver: "America/Denver",
    "nashville-east": "America/Chicago",
    "nashville-downtown": "America/Chicago",
  };
  const query = db.prepare("SELECT time_zone FROM locations WHERE slug = ?");
  for (const [slug, zone] of Object.entries(zones)) {
    assert.equal(query.get(slug)?.time_zone, zone, slug);
  }
  db.close();
});
