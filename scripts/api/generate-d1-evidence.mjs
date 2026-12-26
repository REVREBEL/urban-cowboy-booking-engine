#!/usr/bin/env node
// Generate docs/api/d1-audit-evidence.md by running every D1-backed operation
// against a migrated SQLite fixture and asserting canonical read/mutation
// behaviour (COW-215).
//
//   node scripts/api/generate-d1-evidence.mjs [--check]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanupAuditHarness, restoreFetchMock } from "../../tests/lib/apiRouteAudit.mjs";
import { NON_PERSISTING_WRITES, runD1Audit } from "../../tests/lib/d1ApiAudit.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT = resolve(root, "docs/api/d1-audit-evidence.md");
const check = process.argv.includes("--check");

let rows = [];
let auditError = null;
try {
  rows = await runD1Audit();
} catch (error) {
  auditError = error;
} finally {
  cleanupAuditHarness();
  restoreFetchMock();
}
if (auditError) {
  console.error("D1 audit failed before producing rows:", auditError);
  process.exit(1);
}

const failures = rows.filter((row) => !row.ok);
const reads = rows.filter((row) => row.kind === "read");
const writes = rows.filter((row) => row.kind === "write");

function escapeCell(value) {
  return String(value ?? "—").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

const lines = [];
lines.push("# D1 read and mutation audit evidence");
lines.push("");
lines.push("> GENERATED FILE — do not edit by hand. Regenerate with `node scripts/api/generate-d1-evidence.mjs`.");
lines.push("> Endpoint-level proof from the bundled `worker/index.ts` and a migrated, seeded SQLite fixture. External HTTP is mocked.");
lines.push("");
lines.push("Canonical contract: [`openapi.yaml`](./openapi.yaml) · inventory: [`route-inventory.json`](./route-inventory.json) · route dispatch evidence: [`route-evidence.md`](./route-evidence.md).");
lines.push("");
lines.push("## Method");
lines.push("");
lines.push("- **Database:** every migration in `migrations/manifest.json` is replayed into a fresh SQLite template and seeded with deterministic tenant/property fixtures. Each operation runs against its own copy so writes never leak between operations.");
lines.push("- **Reads (structural):** verify seeded string values appear somewhere in the payload returned by the actual read path. Reads with no seeded rows are listed as `documented empty fixture` and assert the documented envelope with the named collections empty. Field-level path/record correspondence is covered by the domain-specific tests listed below, not by this generic harness.");
lines.push("- **Mutations (structural):** capture a pre-write baseline read, snapshot the full database before and after the request, assert a non-bookkeeping table changed (audit/migration/trigger-counter tables excluded), then issue a second independent GET request against the same database. The read-back must differ from the pre-write baseline (ignoring `updated_at` touch timestamps), DELETE 404s require a 200 pre-write baseline, and a fresh GET must not mutate domain tables. Exact target table/key/value assertions remain in the domain-specific tests below.");
lines.push("- **No false success:** fail-closed operations (`media/upload` without provider credentials, `recovery/redeem` without live Mews validation) must exit with their explicit error and persist nothing.");
lines.push("");
lines.push(`**${rows.length} D1-backed operations** — ${reads.length} reads, ${writes.length} writes. Structural audit failures: ${failures.length}.`);
lines.push("");
lines.push("> **Partial coverage notice:** this generated matrix is a broad structural regression harness. It does not by itself certify field-level canonical correctness for every operation; COW-215 remains open for remaining field-level coverage. Exact SQL/field assertions are maintained in the domain-specific tests listed below.");
lines.push("");
lines.push("### Non-persisting write exceptions");
lines.push("");
lines.push("These write-method operations are either read-only previews or fixture no-ops. Each is asserted to leave canonical domain tables unchanged:");
lines.push("");
for (const [key, reason] of Object.entries(NON_PERSISTING_WRITES).sort(([a], [b]) => a.localeCompare(b))) {
  lines.push(`- \`${key}\` — ${reason}`);
}
lines.push("");
lines.push("## Read verification");
lines.push("");
lines.push("| Method | Path | Seeded fixture expectation | Status | Result |");
lines.push("| --- | --- | --- | --- | --- |");
for (const row of reads) {
  const [method, ...rest] = row.key.split(" ");
  const path = rest.join(" ");
  let expectation;
  let outcome;
  if (row.emptyFixture) {
    expectation = `empty fixture — ${row.emptyFixture.reason}`;
    outcome = row.ok ? "documented empty envelope" : `FAILED${row.missing?.length ? `: ${row.missing.join(", ")}` : ""}`;
  } else if (row.expectations.length) {
    expectation = row.expectations.map((v) => `\`${v}\``).join(", ");
    outcome = row.ok ? "canonical fixture surfaced" : `FAILED${row.missing?.length ? `: missing ${row.missing.join(", ")}` : ""}`;
  } else {
    expectation = "binary response";
    outcome = row.ok ? "bytes/headers returned" : `FAILED (status ${row.status})`;
  }
  lines.push(`| ${method} | \`${path}\` | ${escapeCell(expectation)} | ${row.status} | ${escapeCell(outcome)} |`);
}
lines.push("");
lines.push("## Mutation verification");
lines.push("");
lines.push("| Method | Path | Status | Canonical tables changed | Independent read-back | Read-back proof | Persistence | Notes |");
lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
for (const row of writes) {
  const [method, ...rest] = row.key.split(" ");
  const path = rest.join(" ");
  const tables = row.tables.length ? row.tables.map((v) => `\`${v}\``).join(", ") : "—";
  const readback = row.readback ? `${row.readback.path} (${row.readback.status})` : "—";
  const persistence = row.persisted === null
    ? "not run (fail-closed)"
    : row.persisted ? "stable after read-back" : "NOT STABLE";
  let proof = "";
  if (row.failClosed) proof = "fail-closed, nothing persisted";
  else if (row.nonPersistingReason) proof = "asserted no domain change";
  else if (row.readbackChanged === true) proof = "read-back differs from pre-write baseline";
  else if (row.readbackChanged === false) proof = "NOT CHANGED";
  else proof = "status only (no JSON read path)";
  let note = "";
  if (row.failClosed) note = `Explicit fail-closed: ${row.error}`;
  else if (row.nonPersistingReason) note = row.nonPersistingReason;
  lines.push(`| ${method} | \`${path}\` | ${row.status} | ${tables} | ${escapeCell(readback)} | ${proof} | ${persistence} | ${escapeCell(note)} |`);
}
lines.push("");
lines.push("## Failure atomicity and cross-boundary checks");
lines.push("");
lines.push("Failure atomicity, cross-tenant reads/writes and published/draft isolation are asserted in `tests/d1ApiAudit.test.ts`. Malformed or unauthorized requests leave canonical tables unchanged, cross-tenant rows are neither read nor written, and an injected mid-batch trigger failure rolls back earlier statements in the same batch.");
lines.push("");
lines.push("## Exact domain-specific evidence");
lines.push("");
lines.push("These suites carry exact target table/key/value and field-level read/write assertions that complement this structural matrix:");
lines.push("");
for (const [suite, coverage] of [
  ["tests/d1ApiAudit.test.ts", "icon/feature persistence, Wordsmith tenant/property overrides and inherit clearing, failure atomicity, injected mid-batch rollback, cross-tenant read/write denial, draft/publish isolation"],
  ["tests/iconRegistry.test.ts, tests/iconRegistryPanel.test.ts", "icon registry status/scope/links and SVG replacement"],
  ["tests/appCopy.test.ts, tests/wordsmithCatalogIntegration.test.ts", "Wordsmith catalog metadata, inheritance, limits, write/read-back"],
  ["tests/roomAmenitiesAdmin.test.ts, tests/roomsEditorLifecycle.test.ts", "room amenities/policies replacement, ordering, exclusion and atomic rollback"],
  ["tests/outletsEventsActivitiesLifecycle.test.ts", "outlets, activities, events, assignments, slug conflicts and scoping"],
  ["tests/ratesAndRateCardsLifecycle.test.ts, tests/themesTypographyLifecycle.test.ts", "rates, rate cards, themes/typography persistence"],
  ["tests/mediaLibraryLifecycle.test.ts, tests/publishedHotspots.test.ts, tests/publishedGalleriesGuest.test.ts", "media registry lifecycle and published gallery/hotspot reads"],
  ["tests/contentEditorPublishing.test.ts, tests/editorialPublicationState.test.ts", "editorial drafts, publication and rollback state"],
]) {
  lines.push(`- \`${suite}\` — ${coverage}`);
}
lines.push("");
lines.push("## Known gaps");
lines.push("");
lines.push("- **Field-level coverage remains partial.** The generic mutation audit proves a domain table changed and a baseline GET changed, but does not require an explicit target key/value mapping for every operation. The summary string reads are presence checks, not path/field correspondence. COW-215 stays open until remaining field-level assertions are migrated or added.");
lines.push("- External-provider operations (configured Squarespace uploads, live Mews redemption validation) remain tracked under COW-217; this matrix records their credential-less fail-closed behaviour only.");
lines.push("- `POST /api/admin/site-settings` does not exist as a standalone route; site settings are written through `PUT /api/admin/app-settings/{settingKey}` and `PATCH /api/content/editor/items/{itemId}`.");
lines.push("");

const output = lines.join("\n");
if (check) {
  const current = readFileSync(OUTPUT, "utf8");
  const stale = current !== output;
  if (failures.length) {
    for (const row of failures) console.error(`FAILED ${row.key}: ${JSON.stringify(row)}`);
  }
  if (stale) {
    console.error("D1 audit evidence is stale. Run: node scripts/api/generate-d1-evidence.mjs");
  }
  if (failures.length || stale) process.exit(1);
  console.log(`D1 audit evidence is current (${rows.length} operations)`);
  process.exit(0);
}

writeFileSync(OUTPUT, output);
console.log(`Wrote ${OUTPUT} (${rows.length} operations, ${failures.length} failures)`);
for (const row of failures) console.log(`FAILED ${row.key}: ${JSON.stringify(row)}`);
process.exit(failures.length ? 1 : 0);
