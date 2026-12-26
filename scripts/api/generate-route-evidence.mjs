#!/usr/bin/env node
// Generate docs/api/route-evidence.md by actually exercising every inventory
// operation against the bundled Worker and a migrated SQLite fixture.
//
//   node scripts/api/generate-route-evidence.mjs [--check]
//
// This is runtime evidence, not a static table: each row records the observed
// status and response shape of a representative valid request (or the explicit
// fail-closed/unsupported-environment outcome). External HTTP is mocked; no
// real network call is made.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanupAuditHarness, identityLabel, inventoryOperations, materializePath, responseShape,
  restoreFetchMock, runRequest,
} from "../../tests/lib/apiRouteAudit.mjs";
import {
  expectedOutcome, requestSummary, specFor, EXPECTED_FAILURES,
} from "../../tests/lib/apiRouteCatalog.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT = resolve(root, "docs/api/route-evidence.md");
const check = process.argv.includes("--check");

function noteFor(operation, spec, result, expected, route) {
  const key = `${operation.method} ${operation.path}`;
  const notes = [];
  if (EXPECTED_FAILURES[key]) notes.push(EXPECTED_FAILURES[key].note);
  if (operation.path.startsWith("/api/mews/")) {
    notes.push("Admin proxy: no. Studio Referer is rejected with 403 studio_live_api_disabled.");
  }
  if (operation.path === "/api/icons/{iconId}.svg") {
    notes.push("Admin proxy: GET/HEAD only for a UUID-shaped id; other methods return 405 method_not_allowed.");
  }
  if (operation.path === "/api/theme.css") notes.push("Admin proxy: no (public hostname-resolved CSS asset).");
  if (operation.path === "/api/studio/config") notes.push("Admin proxy: no (public read-only studio config).");
  if (operation.path.startsWith("/assets/")) notes.push("Admin proxy: no (static asset binding).");
  if (operation.path.startsWith("/api/d1/")) {
    notes.push("Cloudflare Access viewer required; local-preview marker works only on loopback with LOCAL_DEV_PREVIEW=1.");
  }
  if (operation.path === "/api/recovery") notes.push("Cloudflare Access admin required; not a public token read.");
  if (operation.path === "/api/admin/app-copy") {
    notes.push("Observed fields include definitions (groupId/subgroup/contentSlot metadata), groups (sys_app_copy_groups catalog), locations and selectedLocationId. End-to-end database -> API -> adapter -> component -> write -> database -> reload coverage lives in tests/wordsmithCatalogIntegration.test.ts (COW-218).");
  }
  if (operation.path === "/api/content/app-copy") notes.push("Dispatch/status/shape only; guest UI consumption is covered separately.");
  if (!route.adminProxy) notes.push("Not exposed through the admin proxy allowlist.");
  if (expected.error) notes.push(`Explicit error: ${expected.error}.`);
  return notes.join(" ");
}

function escapeCell(value) {
  return String(value ?? "—").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

async function main() {
const operations = inventoryOperations();
const results = [];
let assetsHits = 0;
let thrown = 0;
const statusCounts = new Map();

try {
for (const operation of operations) {
  const spec = specFor(operation);
  const result = await runRequest(spec);
  const expected = expectedOutcome(operation);
  const shape = responseShape(result);
  if (result.status !== expected.status) {
    throw new Error(`${operation.method} ${operation.path}: expected status ${expected.status}, observed ${result.status} (${shape})`);
  }
  if (expected.error) {
    const observed = result.json?.error ?? result.json?.error?.message ?? "";
    if (observed !== expected.error) {
      throw new Error(`${operation.method} ${operation.path}: expected error ${expected.error}, observed ${observed || shape}`);
    }
  }
  if (result.thrown) thrown += 1;
  if (result.assetsFetches) assetsHits += 1;
  statusCounts.set(result.status, (statusCounts.get(result.status) ?? 0) + 1);
  results.push({ operation, spec, result, expected, shape });
}

const lines = [];
lines.push("# API route evidence matrix");
lines.push("");
lines.push("> GENERATED FILE — do not edit by hand. Regenerate with `node scripts/api/generate-route-evidence.mjs`.");
lines.push("> Runtime evidence, not a static claim: each row below comes from loading the bundled `worker/index.ts`, replaying every migration into a fresh SQLite copy, and issuing a representative request with the recorded identity.");
lines.push("");
lines.push("Canonical contract: [`openapi.yaml`](./openapi.yaml) · inventory: [`route-inventory.json`](./route-inventory.json) · matrix: [`route-matrix.md`](./route-matrix.md) · usage: [`README.md`](./README.md).");
lines.push("");
lines.push("## Scope and limits (read before using this matrix)");
lines.push("");
lines.push("This matrix is **dispatch/status/response-shape evidence only**. It does not certify domain correctness, persistence, configured external-provider behavior, or frontend data binding, and must not be represented as exhaustive functional certification.");
lines.push("");
lines.push("- **D1 domain reads, mutations and persistence** are structurally audited endpoint by endpoint under COW-215 (`Verify API reads and mutations against canonical D1 data`); see [`d1-audit-evidence.md`](./d1-audit-evidence.md), `tests/d1ApiAudit.test.ts` and the domain-specific tests listed there. COW-215 remains open for remaining field-level coverage.");
lines.push("- **Runtime parity and false-success elimination across environments** remain open under COW-216 (`Enforce API runtime parity and eliminate false-success responses`).");
lines.push("- **External-provider operations** (including configured Squarespace uploads and live Mews redemption validation) remain open under COW-217 (`Validate external-provider API operations end to end`). `POST /api/admin/recovery/redeem` cannot currently succeed through the Worker route because no live Mews cart validator is wired; the 409 fail-closed row documents that gap.");
lines.push("- **Wordsmith catalog metadata and reusable-content binding** are verified under COW-218 (`Complete Wordsmith group catalog and reusable content data binding`): `GET /api/admin/app-copy` returns the `sys_app_copy_groups` catalog (`groups`) alongside `definitions`, `locations` and `selectedLocationId`; the adapter and reusable component trace database -> API -> adapter -> component -> write -> database -> reload is covered by `tests/appCopyMapper.test.ts` and `tests/wordsmithCatalogIntegration.test.ts`. This matrix itself still records dispatch/status/shape only.");
lines.push("- **Nested system-admin routing** is exercised for every overlay operation and independently scanned against `worker/system-admin.ts` literal path/method guards; its reviewed overlay and source hash still pin dynamic handler dispatch beyond those literals.");
lines.push("");
lines.push("## How this evidence was produced");
lines.push("");
lines.push("- **Worker:** the real `worker/index.ts` entrypoint bundled with esbuild and invoked through `fetch(request, env, ctx)`.");
lines.push("- **Database:** all migrations from `migrations/manifest.json` replayed into a fresh SQLite template, seeded with a deterministic tenant/property fixture; each operation runs against its own copy so mutations never leak.");
lines.push("- **Identity:** `cf-access-jwt-assertion` signed with a test RSA key and verified against a mocked Cloudflare Access JWKS; the admin fixture also maps to an active `system_admin` directory row for the nested system-administration router. Public operations send no credential.");
lines.push("- **Mocked external HTTP:** Mews distributor endpoints, webhooks and Cloudflare Access JWKS. Requests to Webflow CMS hosts are rejected by the fetch mock; no production data or credentials are used.");
lines.push("- **Assertions:** status and response shape are checked during generation; unsupported methods (912 path/method pairs), unknown `/api/*` paths, handler method guards, nested-router authorization and admin-proxy exposure are covered by `tests/apiRouteAudit.test.ts`.");
lines.push("");
lines.push(`**${operations.length} operations across ${new Set(operations.map((o) => o.path)).size} paths** — observed statuses: ${[...statusCounts].sort(([a], [b]) => a - b).map(([status, count]) => `${status} × ${count}`).join(", ")}. Fail-closed explicit errors are counted in that total; ASSETS fallthrough hits: ${assetsHits}; uncaught exceptions: ${thrown}.`);
lines.push("");
lines.push("## Unsupported environments and explicit failure boundaries");
lines.push("");
lines.push("- **Admin proxy allowlist:** only `ALLOWED_PREFIXES` (`/api/admin/`, `/api/content/`, `/api/d1/`, `/api/analytics/`, `/api/themes/`), `ALLOWED_EXACT_PATHS` (`/api/recovery`, `/api/engine-options/flags`, `/api/themes`) and the UUID-shaped `/api/icons/{uuid}.svg` GET/HEAD route are reachable. `/api/mews/*`, `/api/studio/config`, `/api/theme.css` and `/assets/*` are explicitly rejected with `404 not_found`, never forwarded.");
lines.push("- **Admin proxy methods and origin:** `OPTIONS` and unknown methods return `405 method_not_allowed`; mutations require a same-origin `Origin` (otherwise `403 origin_not_allowed`); a missing Access assertion returns `401 unauthorized`. Public icon routes accept only GET/HEAD (other methods return `405` with `Allow: GET, HEAD`).");
lines.push("- **Local preview:** loopback only (`127.0.0.1:8787`), requires `LOCAL_DEV_PREVIEW=1` and `x-local-preview: 1`; it never forwards an Access assertion, cookie or `authorization` header and targets a constant loopback upstream. Browser credentials are never forwarded.");
lines.push("- **Mews proxy:** public guest routes, but a `Referer` of `/booking/studio` returns `403 studio_live_api_disabled`; unknown Mews routes and unsupported methods return `404 not_found`.");
lines.push("- **Public icons:** proxy exposes only UUID-shaped GET/HEAD; non-UUID ids and other methods fail explicitly. SVG bytes are never accepted by `/api/admin/media/upload` (JPEG/PNG/WebP only).");
lines.push("- **`POST /api/admin/media/upload`:** local/credential-less environments fail closed with `503 squarespace_not_configured` before any storage write; no mocked success is returned. This probe does not verify a configured upload path (tracked under COW-217).");
lines.push("- **`POST /api/admin/recovery/redeem`:** the Worker route does not inject a live Mews cart validator, so redemption cannot currently succeed and fails closed with `409 mews_revalidation_failed` and `authority=unverified`; it refuses to trust stale D1 availability instead of succeeding. Live-provider redemption wiring is tracked under COW-217.");
lines.push("- **Unknown and unsupported paths:** unmatched `/api/*` paths and unsupported methods on registered paths return `404 not_found` (or `405` where the handler owns the guard), never an SPA fallback or fabricated success.");
lines.push("");
lines.push("## Per-operation evidence");
lines.push("");
lines.push("`Admin proxy` reflects the exposure flag in the canonical inventory and is verified against `isAllowedDashboardApiPath()` in `tests/apiRouteAudit.test.ts`.");
lines.push("");
lines.push("| Method | Path | Identity | Admin proxy | Representative request | Status | Observed response shape | Source | Notes / unsupported environment |");
lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");

for (const { operation, spec, result, expected, shape } of results) {
  const concretePath = materializePath(operation.path, spec.params);
  const identity = identityLabel(spec, concretePath);
  const route = operation.route;
  lines.push(`| ${operation.method} | \`${operation.path}\` | ${escapeCell(identity)} | ${route.adminProxy ? "yes" : "no"} | ${escapeCell(requestSummary(spec))} | ${result.status} | \`${escapeCell(shape)}\` | \`${route.source}\` | ${escapeCell(noteFor(operation, spec, result, expected, route))} |`);
}

lines.push("");
const output = lines.join("\n");

if (check) {
  let current = "";
  try { current = readFileSync(OUTPUT, "utf8"); } catch { current = ""; }
  if (current !== output) {
    console.error("Route evidence matrix is stale. Run: node scripts/api/generate-route-evidence.mjs");
    process.exitCode = 1;
    return;
  }
  console.log(`Route evidence matrix is current (${operations.length} operations).`);
  return;
}

writeFileSync(OUTPUT, output);
console.log(`Wrote ${OUTPUT} (${operations.length} operations).`);
} finally {
  try {
    await cleanupAuditHarness();
  } finally {
    restoreFetchMock();
  }
}
}

await main();
