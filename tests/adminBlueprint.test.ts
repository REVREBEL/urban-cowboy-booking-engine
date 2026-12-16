import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  assert.ok(["cow.admin-blueprint.deployed-schema.v2", "cow.admin-blueprint.deployed-schema.v3"].includes(evidence.schema));
  assert.equal(evidence.counts.tables, 95);
  assert.ok(evidence.counts.columns >= 843);
  assert.equal(evidence.migrations.length, 8);
  assert.match(reference, /\| Tables \| 95 \|/);
  assert.ok(reference.includes("| Columns | " + evidence.counts.columns + " |"));
  if (evidence.schema === "cow.admin-blueprint.deployed-schema.v3") {
    assert.equal(evidence.rowCountsCaptured, false);
    for (const [table, body] of Object.entries(evidence.tables)) {
      for (const column of body.columns) {
        assert.equal(typeof column.hidden, "boolean", table + "." + column.name + " hidden metadata");
        assert.equal(typeof column.generated, "boolean", table + "." + column.name + " generated metadata");
      }
    }
  }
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
test("schema capture is one read-only SQL statement and includes table_xinfo metadata", async () => {
  const { buildSchemaSnapshotSql } = await import(
    new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url)
  );
  const sql = buildSchemaSnapshotSql();
  assert.equal(sql.split(";").filter((part) => part.trim().length > 0).length, 1);
  assert.match(sql, /pragma_table_xinfo/);
  assert.match(sql, /pragma_foreign_key_list/);
  assert.match(sql, /FROM d1_migrations/);
  assert.equal((sql.match(/SELECT /g) ?? []).length, 4);
  const generator = read("scripts/admin-blueprint/build-schema-reference.mjs");
  assert.equal((generator.match(/captureReadOnly\(/g) ?? []).length, 1);
});

test("generated columns are distinguished from ordinary and hidden virtual-table columns", async () => {
  const { parseSchemaSnapshotRows } = await import(
    new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url)
  );
  const parsed = parseSchemaSnapshotRows([
    { kind: "column", payload: JSON.stringify({ table: "sample", name: "plain", hidden: 0 }) },
    { kind: "column", payload: JSON.stringify({ table: "sample", name: "virtual_value", hidden: 2 }) },
    { kind: "column", payload: JSON.stringify({ table: "sample", name: "stored_value", hidden: 3 }) },
    { kind: "column", payload: JSON.stringify({ table: "sample", name: "virtual_table_hidden", hidden: 1 }) },
    { kind: "migration", payload: JSON.stringify({ id: 1, name: "0001_test.sql", applied_at: "2026-12-08" }) },
  ]);
  assert.deepEqual(parsed.migrations, [{ id: 1, name: "0001_test.sql", applied_at: "2026-12-08" }]);
  assert.deepEqual(parsed.columns.map((column) => [column.name, column.hidden, column.generated]), [
    ["plain", false, false],
    ["virtual_value", true, true],
    ["stored_value", true, true],
    ["virtual_table_hidden", true, false],
  ]);
});

test("report publication keeps the prior complete pair when a staged generation fails", async () => {
  const { publishReportSet } = await import(
    new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url)
  );
  const dir = mkdtempSync(join(tmpdir(), "cow141-publication-"));
  const current = join(dir, "reports", "schema-reference", "current");
  try {
    publishReportSet(dir, "schema-reference", () => {
      assert.ok(existsSync(join(dir, "reports", "schema-reference", ".publish.lock")));
      return {
        "schema-reference.md": "first markdown",
        "evidence/deployed-schema.json": '{"generation":1}',
      };
    }, "generation-one");
    assert.equal(readFileSync(join(current, "schema-reference.md"), "utf8"), "first markdown");
    assert.equal(readFileSync(join(current, "evidence", "deployed-schema.json"), "utf8"), '{"generation":1}');

    assert.throws(() => publishReportSet(dir, "schema-reference", {
      "schema-reference.md": "second markdown",
      "evidence/deployed-schema.json": undefined as unknown as string,
    }, "generation-failed"));
    assert.equal(readFileSync(join(current, "schema-reference.md"), "utf8"), "first markdown");
    assert.equal(readFileSync(join(current, "evidence", "deployed-schema.json"), "utf8"), '{"generation":1}');

    publishReportSet(dir, "schema-reference", {
      "schema-reference.md": "third markdown",
      "evidence/deployed-schema.json": '{"generation":3}',
    }, "generation-three");
    assert.equal(readFileSync(join(current, "schema-reference.md"), "utf8"), "third markdown");
    assert.equal(readFileSync(join(current, "evidence", "deployed-schema.json"), "utf8"), '{"generation":3}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("async report publication serializes capture and keeps one complete generation", async () => {
  const { publishReportSetAsync } = await import(new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "cow141-async-publication-"));
  const current = join(dir, "reports", "schema-reference", "current");
  try {
    await publishReportSetAsync(dir, "schema-reference", async () => {
      assert.ok(existsSync(join(dir, "reports", "schema-reference", ".publish.lock")));
      await Promise.resolve();
      return { "schema-reference.md": "captured while locked", "evidence/deployed-schema.json": "{}" };
    }, "async-generation");
    assert.equal(readFileSync(join(current, "schema-reference.md"), "utf8"), "captured while locked");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
