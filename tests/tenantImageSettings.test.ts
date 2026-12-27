// COW-207: tenant image settings provisioning.
// New tenants receive neutral platform defaults (storage and delivery "none");
// Urban Cowboy's explicit Squarespace selection (slug='urban-cowboy') and any
// tenant override survive migration replay and backfill. All other tenants get
// neutral defaults and cannot upload to Squarespace.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const migrationFiles = readdirSync(new URL("migrations/", root))
  .filter((name) => name.endsWith(".sql"))
  .sort();

const EXPECTED_DEFAULTS: ReadonlyArray<readonly [string, string]> = [
  ["images.cloudinary_cloud_name", '""'],
  ["images.provider", '"none"'],
  ["images.quality", "80"],
  ["images.storage_provider", '"none"'],
  ["images.widths", "[300,500,750,1000,1500]"],
];

function migrate(db: DatabaseSync, options: { urbanCowboy?: boolean } = {}): void {
  for (const file of migrationFiles) {
    if (file === "0036_seed_tenant_image_settings.sql" && options.urbanCowboy) {
      db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)")
        .run("urban-cowboy", "urban-cowboy", "Urban Cowboy");
    }
    db.exec(read(`migrations/${file}`));
  }
}

function imageSettings(db: DatabaseSync, tenantId: string) {
  return db.prepare(
    "SELECT setting_key, value, enabled, is_global FROM app_settings WHERE tenant_id = ? AND setting_key LIKE 'images.%' ORDER BY setting_key",
  ).all(tenantId) as Array<{
    setting_key: string;
    value: string | null;
    enabled: number;
    is_global: number;
  }>;
}

test("new tenants are provisioned with neutral platform image defaults", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)")
    .run("new-tenant", "new", "New Tenant");

  const rows = imageSettings(db, "new-tenant");
  assert.deepEqual(
    rows.map((row) => [row.setting_key, row.value]),
    EXPECTED_DEFAULTS,
  );
  for (const row of rows) {
    assert.equal(row.enabled, 1);
    assert.equal(row.is_global, 1);
  }
  db.close();
});

test("Urban Cowboy's Squarespace selection survives provisioning and replay", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db, { urbanCowboy: true });

  const expected: ReadonlyArray<readonly [string, string]> = [
    ["images.cloudinary_cloud_name", '""'],
    ["images.provider", '"squarespace"'],
    ["images.quality", "80"],
    ["images.storage_provider", '"squarespace"'],
    ["images.widths", "[300,500,750,1000,1500]"],
  ];
  assert.deepEqual(
    imageSettings(db, "urban-cowboy").map((row) => [row.setting_key, row.value]),
    expected,
  );

  // Replaying the provisioning migration never overwrites existing values.
  db.exec(read("migrations/0045_tenant_image_settings_provisioning.sql"));
  assert.deepEqual(
    imageSettings(db, "urban-cowboy").map((row) => [row.setting_key, row.value]),
    expected,
  );
  assert.equal(imageSettings(db, "urban-cowboy").length, 5);
  db.close();
});

test("tenants without rows are backfilled without touching existing overrides", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db, { urbanCowboy: true });

  // Simulate a tenant created after 0036 and before the provisioning trigger.
  db.exec("DROP TRIGGER tenant_image_settings_defaults");
  db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)")
    .run("legacy-tenant", "legacy", "Legacy Tenant");
  assert.equal(imageSettings(db, "legacy-tenant").length, 0);

  // An existing tenant override must be preserved by the backfill.
  db.prepare("UPDATE app_settings SET value = ? WHERE tenant_id = ? AND setting_key = 'images.quality'")
    .run("90", "urban-cowboy");
  db.exec(read("migrations/0045_tenant_image_settings_provisioning.sql"));

  assert.deepEqual(
    imageSettings(db, "legacy-tenant").map((row) => [row.setting_key, row.value]),
    EXPECTED_DEFAULTS,
  );
  assert.equal(
    (db.prepare("SELECT value FROM app_settings WHERE tenant_id = ? AND setting_key = 'images.quality'")
      .get("urban-cowboy") as { value: string }).value,
    "90",
  );
  assert.equal(imageSettings(db, "urban-cowboy").length, 5);
  db.close();
});

test("urban-cowboy slug provisioned after migrations selects Squarespace", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  // Fresh environment: the tenant is created after 0036/0045 have run.
  db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)")
    .run("fresh-uc", "urban-cowboy", "Urban Cowboy");

  const rows = imageSettings(db, "fresh-uc");
  assert.equal(
    rows.find((row) => row.setting_key === "images.storage_provider")?.value,
    '"squarespace"',
  );
  assert.equal(
    rows.find((row) => row.setting_key === "images.provider")?.value,
    '"squarespace"',
  );
  assert.equal(
    rows.find((row) => row.setting_key === "images.quality")?.value,
    "80",
  );
  db.close();
});

test("urban-cowboy slug backfilled after migrations selects Squarespace", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  db.exec("DROP TRIGGER tenant_image_settings_defaults");
  db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)")
    .run("fresh-uc-2", "urban-cowboy", "Urban Cowboy");
  assert.equal(imageSettings(db, "fresh-uc-2").length, 0);

  db.exec(read("migrations/0045_tenant_image_settings_provisioning.sql"));
  const rows = imageSettings(db, "fresh-uc-2");
  assert.equal(
    rows.find((row) => row.setting_key === "images.storage_provider")?.value,
    '"squarespace"',
  );
  assert.equal(
    rows.find((row) => row.setting_key === "images.provider")?.value,
    '"squarespace"',
  );
  db.close();
});
