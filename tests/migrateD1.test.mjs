// D1 migration runner contract: ordering, checksum drift and idempotency gate.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { allocateD1Backup, d1ExecutionSql, writeD1ExecutionMigrations } from "../scripts/lib/d1-migration-compat.mjs";
import { D1_TARGET, D1_STAGING_TARGET } from "../scripts/lib/d1-target.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const runner = join(root, "scripts", "migrate-d1.mjs");
const committed = JSON.parse(readFileSync(new URL("../migrations/manifest.json", import.meta.url), "utf8"));

const historical = JSON.parse(readFileSync(new URL("../migration-history/0001-0048/manifest.json", import.meta.url), "utf8"));

function migrate(dir, ...args) {
  return spawnSync(process.execPath, [runner, ...args, "--dir", dir], {
    cwd: root, encoding: "utf8",
  });
}

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "d1-migrate-test-"));
  for (const [name, sql] of Object.entries(files)) {
    writeFileSync(join(dir, name), sql);
  }
  return dir;
}

const first = "CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY);\n";
const second = "CREATE INDEX IF NOT EXISTS idx_t ON t (id);\n";

test("committed migrations pass the check gate", () => {
  const result = spawnSync(process.execPath, [runner, "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`Applied ${committed.migrations.length} migration\\(s\\); replayed idempotent migrations`));
  assert.match(result.stdout, /FK and integrity checks passed/);
});

test("plan records and lists migrations in order without changing the manifest", () => {
  const dir = fixture({ "0001_first.sql": first, "0002_second.sql": second });
  try {
    assert.equal(migrate(dir, "--record").status, 0);
    const before = readFileSync(join(dir, "manifest.json"), "utf8");
    const result = migrate(dir, "--plan");
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.indexOf("0001_first.sql") < result.stdout.indexOf("0002_second.sql"));
    assert.match(result.stdout, /0001_first\.sql\s+\w+\s+recorded/);
    assert.equal(readFileSync(join(dir, "manifest.json"), "utf8"), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check applies migrations idempotently", () => {
  const dir = fixture({ "0001_first.sql": first, "0002_second.sql": second });
  try {
    assert.equal(migrate(dir, "--record").status, 0);
    const result = migrate(dir, "--check");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /replayed idempotent migrations/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("editing an applied migration is rejected as checksum drift", () => {
  const dir = fixture({ "0001_first.sql": first });
  try {
    assert.equal(migrate(dir, "--record").status, 0);
    writeFileSync(join(dir, "0001_first.sql"), first + "-- edited after apply\n");
    const result = migrate(dir, "--check");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Checksum drift in 0001_first\.sql/);
    assert.match(result.stderr, /add a new numbered migration instead/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sequence gaps and conflict markers are rejected before the manifest check", () => {
  const gap = fixture({ "0002_second.sql": second });
  const markers = fixture({ "0001_bad.sql": "<<<<<<< HEAD\n" + first + ">>>>>>> other\n" });
  try {
    const gapResult = migrate(gap, "--check");
    assert.notEqual(gapResult.status, 0);
    assert.match(gapResult.stderr, /sequence gap/);

    const markerResult = migrate(markers, "--check");
    assert.notEqual(markerResult.status, 0);
    assert.match(markerResult.stderr, /Unresolved conflict markers in 0001_bad\.sql/);
  } finally {
    rmSync(gap, { recursive: true, force: true });
    rmSync(markers, { recursive: true, force: true });
  }
});

test("explicit apply-once migrations may add SQLite columns", () => {
  const dir = fixture({ "0001_first.sql": first, "0002_columns.sql": "-- d1-migration: apply-once\nALTER TABLE t ADD COLUMN title TEXT;\n" });
  try {
    assert.equal(migrate(dir, "--record").status, 0);
    const result = migrate(dir, "--check");
    assert.equal(result.status, 0, result.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("redesign migrates seeded data while retaining existing readers and relationships", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readdirSync } = await import("node:fs");
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  try {
    const paths = readdirSync(join(root, "migration-history/0001-0031")).filter(n => /^\d{4}_.*\.sql$/.test(n)).sort();
    for (const name of paths.filter(n => n < "0014_")) db.exec(readFileSync(join(root, "migration-history/0001-0031", name), "utf8"));
    db.exec(readFileSync(join(root, "seed.sql"), "utf8"));
    db.exec(`INSERT INTO content_items(id,tenant_id,kind,slug,status,current_revision_id)
      SELECT 'test-extra-content',tenant_id,'add_on',id,'published','test-extra-revision' FROM add_ons LIMIT 1;
      INSERT INTO content_revisions(id,content_item_id,revision,payload_json)
      VALUES ('test-extra-revision','test-extra-content',1,'{"imageUrl":"https://example.com/image.svg","itemName":"Example"}');`);
    for (const name of paths.filter(n => n >= "0014_")) {
      const sql = readFileSync(join(root, "migration-history/0001-0031", name), "utf8");
      if (/^-- d1-migration: transaction-required$/m.test(sql)) {
        db.exec("BEGIN IMMEDIATE");
        try { db.exec(sql); db.exec("COMMIT"); }
        catch (error) { db.exec("ROLLBACK"); throw error; }
      } else db.exec(sql);
    }
    const count = table => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
    for (const [table,n] of Object.entries({ amenities:76, amenities_features:76, room_types:22, buildings:9, rates:8, extras:9, outlets:3, policies:4, rate_policies:4, room_type_reviews:11, content_sections:1, content_section_items:3 })) {
      assert.equal(count(table), n, table);
    }
    for (const name of ["offers", "add_ons", "rate_content", "extra_content"]) {
      assert.equal(db.prepare("SELECT type FROM sqlite_master WHERE name=?").get(name), undefined, name);
    }
    for (const name of ["rates", "extras"]) {
      assert.equal(db.prepare("SELECT type FROM sqlite_master WHERE name=?").get(name)?.type, "table", name);
    }
    for (const [name, parent] of [["rate_policies", "rates"], ["rate_card_configuration", "rates"], ["location_extras", "extras"]]) {
      const parents = db.prepare(`PRAGMA foreign_key_list(${name})`).all().map((row) => row.table);
      assert.ok(parents.includes(parent), `${name} references ${parent}`);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rates WHERE eyebrow IS NOT NULL").get().n > 0, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM extras WHERE item_name IS NOT NULL").get().n > 0, true);
    assert.equal(db.prepare("SELECT type FROM sqlite_master WHERE name='amenity_editorial'").get(), undefined);
    const amenityFks = db.prepare("PRAGMA foreign_key_list(amenities_features)").all().map((r) => r.table);
    assert.ok(amenityFks.includes("amenity_types"));
    assert.ok(amenityFks.includes("amenity_categories"));
    assert.equal(db.prepare("SELECT count(*) AS n FROM room_types WHERE building_id IS NOT NULL").get().n,22);
    assert.equal(db.prepare("SELECT count(*) AS n FROM media_placements WHERE target_table='extras'").get().n,1);
    const media = db.prepare("SELECT media_asset_id FROM media_placements WHERE target_table='extras'").get().media_asset_id;
    assert.equal(db.prepare("SELECT status FROM media_asset_metadata WHERE media_asset_id=?").get(media).status, "active");
    db.prepare("INSERT INTO media_versions(id,media_asset_id,version,squarespace_asset_id,squarespace_url) VALUES (?,?,1,?,?)").run(`${media}:v1`, media, `${media}:v1`, `urn:media:${media}:v1`);
    db.prepare("UPDATE media_asset_metadata SET current_version_id=? WHERE media_asset_id=?").run(`${media}:v1`, media);
    assert.equal(db.prepare("SELECT current_version_id FROM media_asset_metadata WHERE media_asset_id=?").get(media).current_version_id, `${media}:v1`);
    db.prepare("UPDATE media_asset_metadata SET status='retired' WHERE media_asset_id=?").run(media);
    assert.equal(db.prepare("SELECT status FROM media_asset_metadata WHERE media_asset_id=?").get(media).status, "retired");
    assert.throws(() => db.exec("UPDATE outlets SET outlet_type_id='invalid'"));
    assert.throws(() => db.exec("UPDATE rate_card_geographic_settings SET mode='invalid'"));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  } finally { db.close(); }
});

test("baseline creates the production schema and no production content", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    db.exec(readFileSync(join(root, "migration-history", "0001-0048", "0001_baseline.sql"), "utf8"));
    const count = type => db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type=? AND name NOT LIKE 'sqlite_%'").get(type).n;
    assert.equal(count("table"), 78);
    assert.equal(count("index"), 79);
    assert.equal(count("trigger"), 71);
    assert.equal(db.prepare("SELECT count(*) AS n FROM tenants").get().n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM room_types").get().n, 0);
    assert.equal(db.prepare("SELECT type FROM sqlite_schema WHERE name='idx_amenity_feature_slug'").get().type, "index");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='d1_migrations'").get().n, 0);
  } finally { db.close(); }
});

test("migration validator rejects unconstrained Boolean fields", () => {
  const dir = fixture({ "0001_flags.sql": "CREATE TABLE IF NOT EXISTS flags (id INTEGER PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 0);" });
  try {
    assert.equal(migrate(dir, "--record").status, 0);
    const result = migrate(dir, "--check");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Unconstrained Boolean column: flags.is_active/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("legacy Boolean guards reject invalid inserts and updates while preserving nullable imports", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    for (const name of ["events","media_placement_flags","rates","room_type_amenities","room_types"]) {
      const cols = {events:["display_flag"],media_placement_flags:["excluded"],rates:["member_only"],room_type_amenities:["excluded"],room_types:["is_suite","is_room","component_room","active"]}[name];
      db.exec("CREATE TABLE "+name+" (id INTEGER PRIMARY KEY,"+cols.map(c=>c+" INTEGER").join(",")+")");
    }
    db.exec("CREATE TABLE amenity_registry_assertions(valid INTEGER CHECK(valid=1));");
    db.exec(readFileSync(join(root, "migration-history", "0001-0048","0005_boolean_constraints.sql"),"utf8"));
    for (const [table,cols] of Object.entries({events:["display_flag"],media_placement_flags:["excluded"],rates:["member_only"],room_type_amenities:["excluded"],room_types:["is_suite","is_room","component_room","active"]})) {
      db.exec("INSERT INTO "+table+"(id) VALUES(1)");
      for (const col of cols) {
        for (const val of [2,-1,0.5,"true"]) {
          assert.throws(()=>db.prepare("INSERT INTO "+table+"("+col+") VALUES(?)").run(val),/invalid_boolean_value/);
          assert.throws(()=>db.prepare("UPDATE "+table+" SET "+col+"=? WHERE id=1").run(val),/invalid_boolean_value/);
        }
        for (const val of [0,1,null]) db.prepare("UPDATE "+table+" SET "+col+"=? WHERE id=1").run(val);
      }
    }
  } finally { db.close(); }
});

test("schema coverage preserves new fields and rejects cross-tenant hotspot links", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const migration of historical.migrations) db.exec(readFileSync(join(root, "migration-history", "0001-0048", migration.file), "utf8"));
    for (const [table, fields] of Object.entries({ locations: ["full_name", "postal_code", "privacy_policy"], amenities_features: ["full_name", "marketing_headline", "marketing_subheadline"], events: ["slug", "adults_only_21"], rates: ["slug"] })) {
      const actual = db.prepare(`PRAGMA table_xinfo(${table})`).all().map(row => row.name);
      for (const field of fields) assert.ok(actual.includes(field), `${table}.${field}`);
    }
    for (const tenant of ["a", "b"]) {
      db.prepare("INSERT INTO tenants(id,slug,name) VALUES (?,?,?)").run(tenant, tenant, tenant);
      db.prepare("INSERT INTO amenities_features(id,tenant_id,name) VALUES (?,?,?)").run(`amenity-${tenant}`, tenant, tenant);
      db.prepare("INSERT INTO media_assets(id,tenant_id,kind) VALUES (?,?,?)").run(`asset-${tenant}`, tenant, "photo");
      db.prepare("INSERT INTO media_versions(id,media_asset_id,version,squarespace_asset_id,squarespace_url) VALUES (?,?,?,?,?)").run(`version-${tenant}`, `asset-${tenant}`, 1, tenant, `https://example.invalid/${tenant}`);
    }
    const insert = "INSERT INTO photo_hotspot_mappings(id,tenant_id,media_asset_id,amenity_id,source_x,source_y,source_version_id,derived_from,duplicate_of,placement_id) VALUES (?,?,?,?,?,?,?,?,?,?)";
    const row = (id, tenant = "a", amenity = `amenity-${tenant}`, version = `version-${tenant}`, derived = null, duplicate = null, placement = null) => [id, tenant, `asset-${tenant}`, amenity, .2, .3, version, derived, duplicate, placement];
    db.prepare(insert).run(...row("valid-a")); db.prepare(insert).run(...row("valid-b", "b"));
    for (const invalid of [row("bad1", "a", "amenity-b"), row("bad2", "a", "amenity-a", "version-b"), row("bad3", "a", "amenity-a", "version-a", "valid-b"), row("bad4", "a", "amenity-a", "version-a", null, "valid-b"), row("bad5", "a", "amenity-a", "version-a", null, null, "missing")]) {
      assert.throws(() => db.prepare(insert).run(...invalid), /invalid_hotspot_relationship/);
    }
    assert.throws(() => db.prepare("UPDATE photo_hotspot_mappings SET amenity_id=? WHERE id=?").run("amenity-b", "valid-a"), /invalid_hotspot_relationship/);
    assert.throws(() => db.prepare(insert + " ON CONFLICT(id) DO UPDATE SET amenity_id=excluded.amenity_id").run(...row("valid-a", "a", "amenity-b")), /invalid_hotspot_relationship/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("accommodation and source reconciliation migrations enforce scoped inventory and preserve source identity", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const tenant = "urban-cowboy";
  const location = "6abc9142d98b325b2821ca23";
  const room = "6abd3f70ebcab0ea7e3e68a5";
  const building = "6abd3c6b94314e57daf2e472";
  const amenity = "6acfadbc62dec1d97b6312a4";
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const m of historical.migrations.filter(m => m.id <= 6)) db.exec(readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8"));
    db.prepare("INSERT INTO tenants(id,slug,name) VALUES(?,?,?)").run(tenant,tenant,"Test");
    db.prepare("INSERT INTO locations(id,tenant_id,slug,name) VALUES(?,?,?,?)").run(location,tenant,"catskills","Catskills");
    db.prepare("INSERT INTO buildings(id,tenant_id,location_id,name) VALUES(?,?,?,?)").run(building,tenant,location,"Alpine");
    db.prepare("INSERT INTO room_types(id,tenant_id,location_id,building_id,mews_room_category_id,name,square_feet) VALUES(?,?,?,?,?,?,?)").run(room,tenant,location,building,"9cbb022a-742f-4abe-9586-b10600706caf","Alpine Bathing Suite","350-500");
    db.prepare("INSERT INTO amenities_features(id,tenant_id,name) VALUES(?,?,?)").run(amenity,tenant,"Fixture");
    db.prepare("INSERT INTO media_assets(id,tenant_id,kind) VALUES(?,?,?)").run("asset",tenant,"image");
    db.prepare("INSERT INTO media_aliases(id,tenant_id,media_asset_id,alias_type,alias_value) VALUES(?,?,?,?,?)").run("alias",tenant,"asset","webflow_file_id","6ae94d2439acede301414630");
    for (const m of historical.migrations.filter(m => m.id > 6)) db.exec(readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8"));
    assert.equal(db.prepare("SELECT group_id FROM room_type_group_memberships WHERE room_type_id=?").get(room).group_id,"alpine");
    assert.equal(db.prepare("SELECT dog_policy FROM room_match_profiles WHERE room_type_id=?").get(room).dog_policy,"allowed");
    assert.equal(db.prepare("SELECT count(*) AS n FROM room_match_party_scores WHERE room_type_id=?").get(room).n,4);
    assert.equal(db.prepare("SELECT count(*) AS n FROM match_interests WHERE tenant_id=?").get(tenant).n,8);
    assert.equal(db.prepare("SELECT count(*) AS n FROM room_type_bed_configurations WHERE room_type_id=?").get(room).n,1);
    const hotspot=db.prepare("SELECT candidate_media_asset_id,review_state FROM photo_hotspot_import_queue WHERE source_id=?").get("6ae9b740ec84612e528b7d73");
    assert.equal(hotspot.candidate_media_asset_id,"asset"); assert.equal(hotspot.review_state,"asset_identity_matched");
    assert.equal(db.prepare("SELECT count(*) AS n FROM photo_hotspot_mappings").get().n,0);
    const newRoom=db.prepare("INSERT INTO rooms(tenant_id,location_id,id,room_type_id,name,inventory_kind) VALUES(?,?,?,?,?,?)");
    for(const [id,kind] of [["virtual-a","component-room"],["virtual-b","component-room"],["physical","physical-room"]]) newRoom.run(tenant,location,id,room,id,kind);
    const link=db.prepare("INSERT INTO room_components VALUES(?,?,?,?)");
    link.run(tenant,location,"virtual-a","virtual-b"); link.run(tenant,location,"virtual-b","physical");
    assert.throws(()=>link.run(tenant,location,"virtual-b","virtual-a"),/invalid_room_component/);
    assert.throws(()=>link.run(tenant,location,"physical","virtual-a"),/invalid_room_component/);
    assert.throws(()=>link.run(tenant,location,"virtual-a","virtual-a"),/invalid_room_component/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});

test("0013 D1 execution preserves immutable history and seeded results", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const migrations = historical.migrations.map(m => ({ ...m, sql: readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8") }));
  const original = migrations.find(m => m.id === 13);
  const compatible = d1ExecutionSql(original);
  assert.equal(createHash("sha256").update(original.sql).digest("hex"), original.sha256);
  assert.notEqual(compatible, original.sql);
  assert.equal((compatible.match(/UNION ALL/g) ?? []).length, 0);
  assert.throws(() => d1ExecutionSql({ ...original, sql: original.sql + "-- edit" }), /Unsupported migration 0013 source checksum/);
  for (const m of migrations.filter(m => m.id !== 13 && m.id !== 21)) assert.equal(d1ExecutionSql(m), m.sql);
  const snapshots = [];
  for (const seed of [false, true]) {
    for (const sql of [original.sql, compatible]) {
      const db = new DatabaseSync(":memory:");
      try {
        db.exec("PRAGMA foreign_keys=ON");
        for (const m of migrations.filter(m => m.id < 13)) db.exec(m.sql);
        if (seed) {
          db.exec("INSERT INTO tenants(id,slug,name) VALUES ('urban-cowboy','urban-cowboy','Cowboy'),('other','other','Other')");
          db.exec("INSERT INTO amenities_features(id,tenant_id,name) VALUES ('test-amenity','urban-cowboy','copper clawfoot soaking tub'),('other-amenity','other','copper clawfoot soaking tub')");
        }
        db.exec("BEGIN");
        db.exec(sql);
        db.exec("COMMIT");
        const definitions = db.prepare("SELECT * FROM match_feature_definitions ORDER BY tenant_id,feature_key").all();
        const mappings = db.prepare("SELECT * FROM match_feature_amenities ORDER BY tenant_id,feature_key,amenity_id").all();
        assert.equal(definitions.length, seed ? 10 : 0);
        assert.equal(mappings.length, seed ? 1 : 0);
        assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
        snapshots.push({ definitions, mappings, schema: db.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name").all() });
      } finally { db.close(); }
    }
  }
  assert.deepEqual(snapshots[0], snapshots[1]);
  assert.deepEqual(snapshots[2], snapshots[3]);
});

test("CF execution migration directory preserves compatible SQL and immutable filenames", () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-compat-test-"));
  const migrations = historical.migrations.map(m => ({ ...m, sql: readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8") }));
  try {
    for (const target of [D1_TARGET, D1_STAGING_TARGET]) {
      const targetDir = join(dir, target.dbName);
      mkdirSync(targetDir);
      const migrationDir = writeD1ExecutionMigrations(targetDir, migrations);
      assert.equal(migrationDir, join(targetDir, "migrations"));
      for (const m of migrations) {
        assert.equal(readFileSync(join(targetDir, "migrations", m.file), "utf8"), d1ExecutionSql(m));
        assert.equal(readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8"), m.sql);
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("same-millisecond backups never share an export destination", () => {
  const dir = mkdtempSync(join(tmpdir(), "d1-backup-test-"));
  try {
    const now = new Date("2026-12-14T21:32:53.000Z");
    const paths = Array.from({ length: 32 }, () => allocateD1Backup(dir, D1_TARGET, now));
    assert.equal(new Set(paths).size, paths.length);
    paths.forEach((path, index) => writeFileSync(path, String(index), { flag: "wx" }));
    paths.forEach((path, index) => assert.equal(readFileSync(path, "utf8"), String(index)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("0021 D1 compatibility preserves the guard and immutable checksum", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const m = historical.migrations.find(m => m.id === 21);
  const sql = readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8");
  const compatible = d1ExecutionSql({ ...m, sql });
  assert.equal(createHash("sha256").update(sql).digest("hex"), m.sha256);
  assert.equal(compatible, sql.replace("CREATE TEMP TABLE _cow159_guard (", "CREATE TABLE _cow159_guard ("));
  assert.throws(() => d1ExecutionSql({ ...m, sql: sql + "-- drift" }), /Unsupported migration 0021 source checksum/);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const migration of historical.migrations.filter(m => m.id < 21)) {
      db.exec(readFileSync(join(root, "migration-history", "0001-0048", migration.file), "utf8"));
    }
    db.exec("BEGIN");
    db.exec(compatible);
    db.exec("COMMIT");
    assert.equal(db.prepare("SELECT count(*) AS n FROM sys_app_copy").get().n, 19);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='_cow159_guard'").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("event venue migration preserves existing events and enforces property-scoped place identity", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const m of historical.migrations.filter(m => m.id < 47)) {
      db.exec(readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8"));
    }
    db.exec(`INSERT INTO tenants(id, slug, name) VALUES ('venue-test-a', 'venue-test-a', 'A'), ('venue-test-b', 'venue-test-b', 'B');
      INSERT INTO locations(id, tenant_id, slug, name) VALUES
        ('venue-test-l1', 'venue-test-a', 'l1', 'L1'),
        ('venue-test-l2', 'venue-test-a', 'l2', 'L2'),
        ('venue-test-l3', 'venue-test-b', 'l3', 'L3');
      INSERT INTO events(id, tenant_id, location_id, title, venue_type, venue_name, venue_address, starts_at, status)
      VALUES ('venue-test-event', 'venue-test-a', 'venue-test-l1', 'Existing event', 'offsite', 'Existing venue', 'Existing address', '2027-01-01T12:00:00Z', 'published');`);
    const migration = historical.migrations.find(m => m.id === 47);
    db.exec(readFileSync(join(root, "migration-history", "0001-0048", migration.file), "utf8"));
    const existing = db.prepare("SELECT venue_id, venue_name, venue_address, status FROM events WHERE id='venue-test-event'").get();
    assert.deepEqual({ ...existing }, { venue_id: null, venue_name: "Existing venue", venue_address: "Existing address", status: "published" });

    const addVenue = db.prepare(`INSERT INTO event_venues
      (id, tenant_id, location_id, venue_name, venue_address, latitude, longitude, distance_miles, proximity_tier, google_place_id)
      VALUES (?, ?, ?, 'Test venue', 'Test address', 42, -74, ?, ?, ?)`);
    addVenue.run("venue-test-v1", "venue-test-a", "venue-test-l1", 12, "Short Drive", "test-place");
    addVenue.run("venue-test-v2", "venue-test-a", "venue-test-l2", 25, "Regional Day Trip", "test-place");
    addVenue.run("venue-test-v3", "venue-test-b", "venue-test-l3", 12, "Short Drive", "test-place");
    assert.throws(() => addVenue.run("venue-test-dup", "venue-test-a", "venue-test-l1", 12, "Short Drive", "test-place"), /UNIQUE constraint failed/);
    assert.throws(() => addVenue.run("venue-test-cross", "venue-test-b", "venue-test-l1", 12, "Short Drive", "other-place"), /FOREIGN KEY constraint failed/);
    assert.throws(() => addVenue.run("venue-test-negative", "venue-test-a", "venue-test-l1", -1, null, "other-place"), /CHECK constraint failed/);
    db.exec("UPDATE events SET venue_id='venue-test-v1' WHERE id='venue-test-event'");
    const result = db.prepare(`SELECT v.venue_name, v.venue_address, v.latitude, v.longitude, v.distance_miles, v.proximity_tier, v.google_place_id
      FROM events e JOIN event_venues v ON v.id=e.venue_id WHERE e.id='venue-test-event'`).get();
    assert.deepEqual({ ...result }, { venue_name: "Test venue", venue_address: "Test address", latitude: 42, longitude: -74, distance_miles: 12, proximity_tier: "Short Drive", google_place_id: "test-place" });
    for (const venue of ["venue-test-v2", "venue-test-v3"]) {
      assert.throws(() => db.prepare("UPDATE events SET venue_id=? WHERE id='venue-test-event'").run(venue), /event_venue_scope_mismatch/);
      assert.throws(() => db.prepare(`INSERT INTO events(id,tenant_id,location_id,title,starts_at,venue_id)
        VALUES ('venue-test-invalid','venue-test-a','venue-test-l1','Invalid','2027-01-01T12:00:00Z',?)`).run(venue), /event_venue_scope_mismatch/);
    }
    assert.throws(() => db.exec("UPDATE events SET location_id='venue-test-l2' WHERE id='venue-test-event'"), /event_venue_scope_mismatch/);
    assert.throws(() => db.exec("UPDATE event_venues SET location_id='venue-test-l2' WHERE id='venue-test-v1'"), /event_venue_identity_immutable/);
    assert.throws(() => db.exec("DELETE FROM event_venues WHERE id='venue-test-v1'"), /FOREIGN KEY constraint failed/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("event status migration keeps operational state independent of publication", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const m of historical.migrations.filter(m => m.id < 48)) {
      db.exec(readFileSync(join(root, "migration-history", "0001-0048", m.file), "utf8"));
    }
    db.exec(`INSERT INTO tenants(id,slug,name) VALUES ('status-test','status-test','Status test');
      INSERT INTO locations(id,tenant_id,slug,name) VALUES ('status-location','status-test','status-location','Property');
      INSERT INTO events(id,tenant_id,location_id,title,starts_at,status)
      VALUES ('status-existing','status-test','status-location','Existing','2027-01-01T12:00:00Z','published');`);
    const migration = historical.migrations.find(m => m.id === 48);
    db.exec(readFileSync(join(root, "migration-history", "0001-0048", migration.file), "utf8"));
    const read = id => ({ ...db.prepare("SELECT status,event_status FROM events WHERE id=?").get(id) });
    assert.deepEqual(read("status-existing"), { status: "published", event_status: "scheduled" });
    for (const eventStatus of ["postponed", "sold_out", "canceled", "scheduled"]) {
      db.prepare("UPDATE events SET event_status=? WHERE id='status-existing'").run(eventStatus);
      assert.deepEqual(read("status-existing"), { status: "published", event_status: eventStatus });
    }
    assert.throws(() => db.exec("UPDATE events SET event_status='published' WHERE id='status-existing'"), /CHECK constraint failed/);
    assert.throws(() => db.exec("UPDATE events SET event_status=NULL WHERE id='status-existing'"), /NOT NULL constraint failed/);
    const insert = db.prepare(`INSERT INTO events(id,tenant_id,location_id,title,starts_at,source,external_key,event_status)
      VALUES (?,'status-test','status-location','Imported','2027-01-01T12:00:00Z','feed',?,?)`);
    insert.run("status-draft", "draft-key", "postponed");
    assert.deepEqual(read("status-draft"), { status: "draft", event_status: "postponed" });
    db.exec(`INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,value_type,value,enabled,is_global)
      VALUES ('status-auto-publish','status-test','events.auto_publish','Auto Publish Events','boolean','true',1,1)`);
    insert.run("status-published", "published-key", "sold_out");
    assert.deepEqual(read("status-published"), { status: "published", event_status: "sold_out" });
    assert.deepEqual(read("status-draft"), { status: "draft", event_status: "postponed" });
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("rebased database contains only REVREBEL and tenant-owned event reference defaults", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(readFileSync(join(root, "migrations", "0001_baseline.sql"), "utf8"));
    assert.deepEqual(db.prepare("SELECT id FROM tenants").all().map(row => row.id), ["revrebel"]);
    for (const [table, expected] of [
      ["ref_event_status", ["scheduled", "postponed", "sold_out", "canceled"]],
      ["ref_status", ["draft", "published", "archived"]],
      ["ref_recurrence_type", ["one_time", "daily", "weekly", "monthly"]],
    ]) {
      assert.deepEqual(db.prepare("SELECT code FROM " + table + " WHERE tenant_id='revrebel' AND is_system_owned=1 ORDER BY sort_order").all().map(row => row.code), expected);
      db.exec("INSERT OR IGNORE INTO tenants(id,slug,name) VALUES('test-tenant','test-tenant','Test Tenant')");
      db.exec("INSERT INTO " + table + "(tenant_id,code,name,sort_order,is_system_owned) SELECT 'test-tenant',code,name,sort_order,0 FROM " + table + " WHERE tenant_id='revrebel'");
      db.exec("UPDATE " + table + " SET name='Customized' WHERE tenant_id='test-tenant' AND code='" + expected[0] + "'");
      assert.equal(db.prepare("SELECT count(*) AS n FROM " + table + " WHERE tenant_id='revrebel' AND name='Customized'").get().n, 0);
    }
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("Local Insights catalogs preserve content, property assignments and tenant isolation", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const counts = {
    ref_activity_distribution: 4,
    ref_activity_categories: 5,
    ref_activity_guest_types: 7,
    ref_activity_best_fit: 5,
    ref_activity_outreach_triggers: 4,
  };
  try {
    db.exec(readFileSync(join(root,"migrations","0001_baseline.sql"),"utf8"));
    db.exec(`INSERT INTO tenants(id,slug,name) VALUES('tenant-a','tenant-a','Tenant A'),('tenant-b','tenant-b','Tenant B');
      INSERT INTO locations(id,tenant_id,slug,name) VALUES('loc-a','tenant-a','lodge','Lodge');
      INSERT INTO activities(id,tenant_id,name,slug,active,short_description) VALUES('activity-a','tenant-a','Swimming','swimming',1,'Cool water'),('inactive-a','tenant-a','Trail','trail',0,NULL);
      INSERT INTO activity_locations(tenant_id,activity_id,location_id,enabled,overrides_json) VALUES('tenant-a','activity-a','loc-a',0,'{"summary":"Local"}');`);
    db.exec(readFileSync(join(root,"migrations","0002_local_insights.sql"),"utf8"));
    assert.equal(db.prepare("SELECT status FROM activities WHERE id='activity-a'").get().status,"published");
    assert.equal(db.prepare("SELECT status FROM activities WHERE id='inactive-a'").get().status,"draft");
    assert.equal(db.prepare("SELECT short_description FROM activities WHERE id='activity-a'").get().short_description,"Cool water");
    assert.equal(db.prepare("SELECT overrides_json FROM activity_locations WHERE activity_id='activity-a'").get().overrides_json,'{"summary":"Local"}');
    assert.equal(db.prepare("SELECT enabled FROM activity_locations WHERE activity_id='activity-a'").get().enabled,0);
    for (const [table,count] of Object.entries(counts)) {
      assert.equal(db.prepare("SELECT count(*) n FROM "+table+" WHERE tenant_id='revrebel' AND is_system_owned=1").get().n,count);
      assert.equal(db.prepare("SELECT count(*) n FROM "+table+" WHERE tenant_id='tenant-a' AND is_system_owned=0").get().n,count);
    }
    db.exec(`UPDATE activities SET category_code='swimming-hole',drive_time=15,status='published' WHERE id='activity-a';
      INSERT INTO activity_distribution(tenant_id,activity_id,distribution_code) VALUES('tenant-a','activity-a','property-guide'),('tenant-a','activity-a','guest-portal');
      INSERT INTO activity_guest_types(tenant_id,activity_id,guest_type_code) VALUES('tenant-a','activity-a','cold-plunge-wellness');
      INSERT INTO activity_best_fit(tenant_id,activity_id,best_fit_code) VALUES('tenant-a','activity-a','morning-reset');
      INSERT INTO activity_outreach_triggers(tenant_id,activity_id,outreach_trigger_code) VALUES('tenant-a','activity-a','pre-arrival-3d');
      INSERT INTO ref_activity_categories(tenant_id,code,name) VALUES('tenant-b','custom','Custom');
      INSERT INTO ref_activity_guest_types(tenant_id,code,name) VALUES('tenant-b','custom','Custom');`);
    assert.throws(()=>db.exec("UPDATE activities SET category_code='custom' WHERE id='activity-a'"),/FOREIGN KEY/);
    assert.throws(()=>db.exec("UPDATE activities SET drive_time=-1 WHERE id='activity-a'"),/CHECK/);
    assert.throws(()=>db.exec("UPDATE activities SET status='invalid' WHERE id='activity-a'"),/FOREIGN KEY/);
    assert.throws(()=>db.exec("INSERT INTO activity_guest_types(tenant_id,activity_id,guest_type_code) VALUES('tenant-a','activity-a','custom')"),/FOREIGN KEY/);
    assert.throws(()=>db.exec("INSERT INTO activity_distribution(tenant_id,activity_id,distribution_code) VALUES('tenant-b','activity-a','property-guide')"),/FOREIGN KEY/);
    assert.throws(()=>db.exec("DELETE FROM ref_activity_categories WHERE tenant_id='tenant-a' AND code='swimming-hole'"),/FOREIGN KEY/);
    // Provisioning targets the complete current schema.
    db.exec(readFileSync(join(root,"migrations","0003_event_contact_and_attachments.sql"),"utf8"));
    const provision = spawnSync(process.execPath,[join(root,"scripts","provision-tenant.mjs"),"tenant-c","Tenant C","--sql"],{encoding:"utf8",cwd:root});
    assert.equal(provision.status,0,provision.stderr);
    db.exec(provision.stdout);
    db.exec("UPDATE ref_activity_categories SET name='Customized' WHERE tenant_id='tenant-c' AND code='trailhead'");
    db.exec(provision.stdout);
    assert.equal(db.prepare("SELECT name FROM ref_activity_categories WHERE tenant_id='tenant-c' AND code='trailhead'").get().name,"Customized");
    for(const [table,count] of Object.entries(counts)) assert.equal(db.prepare("SELECT count(*) n FROM "+table+" WHERE tenant_id='tenant-c'").get().n,count);
    db.exec("DELETE FROM activities WHERE id='activity-a'");
    for(const table of ["activity_locations","activity_distribution","activity_guest_types","activity_best_fit","activity_outreach_triggers"]) assert.equal(db.prepare("SELECT count(*) n FROM "+table+" WHERE activity_id='activity-a'").get().n,0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});

test("Event contact fields, socials and attachment metadata preserve existing events and tenant scope", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    for(const name of ["0001_baseline.sql","0002_local_insights.sql"]) db.exec(readFileSync(join(root,"migrations",name),"utf8"));
    db.exec(`INSERT INTO tenants(id,slug,name) VALUES('test-a','test-a','Tenant A'),('test-b','test-b','Tenant B');
      INSERT INTO locations(id,tenant_id,slug,name) VALUES('loc-a','test-a','lodge','Lodge');
      INSERT INTO event_venues(id,tenant_id,location_id,venue_name,venue_address) VALUES('venue-a','test-a','loc-a','Venue','Original address');
      INSERT INTO events(id,tenant_id,location_id,title,starts_at,venue_id,venue_address) VALUES('event-a','test-a','loc-a','Event','2027-01-01T12:00:00Z','venue-a','Original address');
      INSERT INTO event_recurrence_weekdays(tenant_id,event_id,weekday) VALUES('test-a','event-a',2);`);
    db.exec(readFileSync(join(root,"migrations","0003_event_contact_and_attachments.sql"),"utf8"));
    assert.equal(db.prepare("SELECT venue_address FROM events WHERE id='event-a'").get().venue_address,"Original address");
    assert.equal(db.prepare("SELECT venue_address FROM event_venues WHERE id='venue-a'").get().venue_address,"Original address");
    assert.equal(db.prepare("SELECT count(*) n FROM event_recurrence_weekdays WHERE event_id='event-a'").get().n,1);
    assert.equal(db.prepare("SELECT count(*) n FROM ref_socials WHERE tenant_id='revrebel' AND is_system_owned=1").get().n,6);
    const social = db.prepare("SELECT id FROM ref_socials WHERE tenant_id=? AND code='instagram'");
    const own=social.get("test-a").id, foreign=social.get("test-b").id;
    db.prepare("UPDATE events SET address_line_1=?,address_line_2=?,city=?,state=?,postal_code=?,phone=?,website=?,social_channel_1=?,social_handle_1=?,additional_info=?,additional_url=? WHERE id='event-a'").run("123 Road","Suite 2","Big Indian","NY","12410","555-0100","https://example.com",own,"@example","More info","https://example.com/info");
    assert.equal(db.prepare("SELECT social_handle_1 FROM events WHERE id='event-a'").get().social_handle_1,"@example");
    assert.throws(()=>db.prepare("UPDATE events SET social_channel_2=? WHERE id='event-a'").run(foreign),/event_social_scope_mismatch/);
    assert.throws(()=>db.prepare("INSERT INTO events(id,tenant_id,title,starts_at,social_channel_1) VALUES('event-b','test-a','Invalid','2027-01-01',?)").run(foreign),/event_social_scope_mismatch/);
    assert.throws(()=>db.prepare("DELETE FROM ref_socials WHERE id=?").run(own),/FOREIGN KEY/);
    assert.throws(()=>db.prepare("UPDATE ref_socials SET tenant_id='test-b' WHERE id=?").run(own),/social_reference_identity_immutable/);
    const upload=db.prepare("INSERT INTO event_content_uploads(tenant_id,event_id,name,file_name,mime_type,file_size,storage_key,sort_order) VALUES(?,?,?,?,?,?,?,?)");
    upload.run("test-a","event-a","Guide","guide.pdf","application/pdf",100,"test-a/events/event-a/guide.pdf",10);
    upload.run("test-a","event-a","Badge","badge.svg","image/svg+xml",200,"test-a/events/event-a/badge.svg",20);
    assert.throws(()=>upload.run("test-b","event-a","Foreign","file.pdf","application/pdf",100,"test-b/events/event-a/file.pdf",30),/FOREIGN KEY/);
    assert.equal(db.prepare("SELECT count(*) n FROM event_content_uploads WHERE event_id='event-a'").get().n,2);
    const provision=spawnSync(process.execPath,[join(root,"scripts","provision-tenant.mjs"),"test-c","Test C","--sql"],{encoding:"utf8",cwd:root});
    assert.equal(provision.status,0,provision.stderr);
    db.exec(provision.stdout);
    db.exec("UPDATE ref_socials SET name='Custom Instagram' WHERE tenant_id='test-c' AND code='instagram'");
    db.exec(provision.stdout);
    assert.equal(db.prepare("SELECT name FROM ref_socials WHERE tenant_id='test-c' AND code='instagram'").get().name,"Custom Instagram");
    assert.equal(db.prepare("SELECT count(*) n FROM ref_socials WHERE tenant_id='test-c' AND is_system_owned=0").get().n,6);
    db.exec("DELETE FROM events WHERE id='event-a'");
    assert.equal(db.prepare("SELECT count(*) n FROM event_content_uploads WHERE event_id='event-a'").get().n,0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});
