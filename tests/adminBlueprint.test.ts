import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const exists = (path: string) => existsSync(new URL(path, root));

const version = "v2.9";
const base = `docs/admin-blueprint/${version}/`;

/**
 * Resolve the published report set the same way the generators do: through the
 * atomic `reports/current` pointer.
 */
const family = (name: string) => `${base}reports/${name}/current/`;
const report = (name: string, file: string) => read(`${family(name)}${file}`);

test("blueprint artifacts are present and versioned", () => {
  for (const file of [
    "README.md",
    `${base}registry.json`,
    `${family("control-matrix")}control-matrix.json`,
    `${family("control-matrix")}control-matrix.md`,
    `${family("migration-inventory")}migration-inventory.json`,
    `${family("migration-inventory")}migration-inventory.md`,
    `${family("schema-reference")}schema-reference.md`,
    `${family("schema-reference")}evidence/deployed-schema.json`,
  ]) {
    assert.ok(exists(file), `${file} missing`);
  }
  assert.match(read(`${base}registry.json`), /"version": "2\.9"/);
});

test("registry covers all 30 blueprint pages", () => {
  const registry = JSON.parse(read(`${base}registry.json`));
  assert.equal(Object.keys(registry.pages).length, 30);
  assert.equal(Object.keys(registry.tables).length, 103);
  // Menu Builder is the one page with no schema; it must still be classified.
  assert.ok(registry.pages["Menu Builder"]);
  assert.deepEqual(registry.pages["Menu Builder"].tables, []);
});

test("control matrix classifies every page exactly once", () => {
  const matrix = JSON.parse(report("control-matrix", "control-matrix.json"));
  const allowed = new Set(["editable", "read-only", "inherited", "system", "backend-only"]);
  assert.equal(matrix.pages.length, 30);
  for (const page of matrix.pages) {
    assert.ok(allowed.has(page.classification), `${page.name}: ${page.classification}`);
    assert.ok(page.classificationMeaning.length > 0);
    assert.ok(page.issue.startsWith("COW-"), `${page.name} has no owning issue`);
  }
  const rollupTotal = Object.values(matrix.rollup).reduce(
    (total: number, value) => total + Number(value),
    0,
  );
  assert.equal(rollupTotal, 30);
});

test("migration inventory reconciles live, historical and deployed sets", () => {
  const inventory = JSON.parse(report("migration-inventory", "migration-inventory.json"));
  assert.equal(inventory.live.count, 8);
  assert.equal(inventory.history.count, 31);
  assert.equal(inventory.deployedLedger.count, 8);
  assert.equal(inventory.deployedLedger.entriesWithoutLiveFile.length, 0);
  for (const migration of inventory.live.migrations) {
    assert.ok(migration.checksumMatches, `${migration.file} checksum drift`);
    assert.ok(migration.applied, `${migration.file} not in deployed ledger`);
  }
});

test("schema reference matches the captured evidence", () => {
  const evidence = JSON.parse(report("schema-reference", "evidence/deployed-schema.json"));
  const reference = report("schema-reference", "schema-reference.md");
  // The evidence shape is versioned so consumers can detect the grouped-key change.
  assert.equal(evidence.schema, "cow.admin-blueprint.deployed-schema.v2");
  assert.equal(evidence.counts.tables, 95);
  assert.equal(evidence.counts.columns, 843);
  assert.equal(evidence.migrations.length, 8);
  assert.match(reference, /\| Tables \| 95 \|/);
  assert.match(reference, /\| Columns \| 843 \|/);
  // No Cloudflare account identifiers or deployment URLs in sanitized artifacts.
  assert.doesNotMatch(reference, /4c154709|revrebel\.workers\.dev/);
  // SQLite bookkeeping tables are not application schema.
  assert.ok(!("sqlite_sequence" in evidence.tables));
  assert.ok(!("_cf_KV" in evidence.tables));
  // Composite keys keep their structure.
  for (const [table, body] of Object.entries(evidence.tables)) {
    assert.ok(Array.isArray(body.primaryKey), `${table} primaryKey`);
    assert.ok(Array.isArray(body.foreignKeys), `${table} foreignKeys`);
    for (const group of body.foreignKeys) {
      assert.ok(Array.isArray(group.columns), `${table} FK ${group.id} columns`);
    }
  }
});

test("read-only gate refuses mutating statements before Wrangler runs", async () => {
  const { assertReadOnly } = await import(
    new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url)
  );
  for (const sql of [
    "DELETE FROM tenants",
    "DROP TABLE tenants",
    "UPDATE tenants SET name = 'x'",
    "INSERT INTO tenants VALUES (1)",
    "ALTER TABLE tenants ADD COLUMN x TEXT",
    "CREATE TABLE evil (id TEXT)",
    "PRAGMA user_version = 5",
  ]) {
    assert.throws(() => assertReadOnly(sql), /non-read-only/);
  }
  assert.equal(assertReadOnly("SELECT 1"), "SELECT 1");
  assert.equal(
    assertReadOnly("SELECT name FROM pragma_table_info('tenants')"),
    "SELECT name FROM pragma_table_info('tenants')",
  );
});

test("approved config must map the approved database name to the approved id", async () => {
  const { verifyConfig } = await import(
    new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url)
  );
  const account = "4c154709ffe87621073f9ecfa86a57dd";
  const good = `account_id = "${account}"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "urban-cowboy-content"\ndatabase_id = "0d09ca5a-74fe-4e83-a058-b8aa5fb21562"\n`;
  assert.equal(verifyConfig(good), true);

  const wrongAccount = good.replace(account, "00000000000000000000000000000000");
  assert.throws(() => verifyConfig(wrongAccount), /approved Cloudflare account/);

  const wrongId = good.replace("0d09ca5a-74fe-4e83-a058-b8aa5fb21562", "11111111-2222-3333-4444-555555555555");
  assert.throws(() => verifyConfig(wrongId), /different id/);

  // The approved id appearing elsewhere must not satisfy the check.
  const decoy =
    `account_id = "${account}"\n[[d1_databases]]\ndatabase_name = "urban-cowboy-content"\ndatabase_id = "11111111-2222-3333-4444-555555555555"\n# 0d09ca5a-74fe-4e83-a058-b8aa5fb21562\n`;
  assert.throws(() => verifyConfig(decoy), /different id/);
});

test("blueprint artifacts carry no credentials or local paths", () => {
  for (const file of [
    `${base}registry.json`,
    `${family("control-matrix")}control-matrix.json`,
    `${family("migration-inventory")}migration-inventory.json`,
    `${family("schema-reference")}evidence/deployed-schema.json`,
  ]) {
    const body = read(file);
    assert.doesNotMatch(body, /\/Users\/|\/home\//, `${file} leaks a local path`);
    assert.doesNotMatch(body, /CLOUDFLARE_API_TOKEN|WEBFLOW_CMS_API_TOKEN|BEGIN [A-Z ]*PRIVATE KEY/);
  }
});