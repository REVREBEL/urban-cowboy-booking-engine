import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const exists = (path: string) => existsSync(new URL(path, root));

const version = "v2.9";
const base = `docs/admin-blueprint/${version}/`;

test("blueprint artifacts are present and versioned", () => {
  for (const file of [
    "README.md",
    `${base}registry.json`,
    `${base}control-matrix.json`,
    `${base}control-matrix.md`,
    `${base}migration-inventory.json`,
    `${base}migration-inventory.md`,
    `${base}schema-reference.md`,
    `${base}evidence/deployed-schema.json`,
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
  const matrix = JSON.parse(read(`${base}control-matrix.json`));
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
  const inventory = JSON.parse(read(`${base}migration-inventory.json`));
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
  const evidence = JSON.parse(read(`${base}evidence/deployed-schema.json`));
  const reference = read(`${base}schema-reference.md`);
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

test("approved-target guard rejects a foreign account before any query", async () => {
  const { approvedEnv, assertIdentifier } = await import(
    new URL("../scripts/admin-blueprint/lib/d1-capture.mjs", import.meta.url)
  );
  // A conflicting shell account must abort before Wrangler is invoked.
  const previous = process.env.CLOUDFLARE_ACCOUNT_ID;
  process.env.CLOUDFLARE_ACCOUNT_ID = "00000000000000000000000000000000";
  try {
    assert.throws(() => approvedEnv(), /does not own Urban Cowboy D1|conflicts/);
  } finally {
    if (previous === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = previous;
  }
  // Identifiers that could carry SQL are refused outright.
  assert.throws(() => assertIdentifier("rooms; DROP TABLE tenants"), /not a plain SQL identifier/);
  assert.throws(() => assertIdentifier("rooms`--"), /not a plain SQL identifier/);
  assert.equal(assertIdentifier("room_types"), "room_types");
});

test("blueprint artifacts carry no credentials or local paths", () => {
  for (const file of [
    `${base}registry.json`,
    `${base}control-matrix.json`,
    `${base}migration-inventory.json`,
    `${base}evidence/deployed-schema.json`,
  ]) {
    const body = read(file);
    assert.doesNotMatch(body, /\/Users\/|\/home\//, `${file} leaks a local path`);
    assert.doesNotMatch(body, /CLOUDFLARE_API_TOKEN|WEBFLOW_CMS_API_TOKEN|BEGIN [A-Z ]*PRIVATE KEY/);
  }
});