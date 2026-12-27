// COW-214: runtime audit and reconciliation of every API route and HTTP method.
//
// Independent of the static OpenAPI/inventory generators, this suite bundles the
// real Worker entrypoint, replays every migration into a fresh SQLite fixture,
// and exercises:
//   - every supported operation with a representative valid request and identity
//   - every unsupported path/method pair (explicit 404/405, never ASSETS fallback)
//   - handler-enforced method guards and the nested system-admin router
//   - the Mews ROUTES table method guard and studio Referer block
//   - admin proxy allowlist exposure for every discovered route

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  cleanupAuditHarness, identityLabel, inventoryOperations, materializePath, readInventory,
  resolveJwtForSpec, responseShape, restoreFetchMock, runRequest, TOKENS, getRejectedWebflowRequests,
  isWebflowHost,
} from "./lib/apiRouteAudit.mjs";
import {
  expectedOutcome, EXPECTED_FAILURES, requestSummary, specFor,
} from "./lib/apiRouteCatalog.mjs";
import { BOOKING_API_ORIGIN } from "../admin-app/lib/env.ts";
import { isAllowedDashboardApiPath, proxyDashboardRequest } from "../admin-app/lib/api-proxy.ts";

const ALL_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const NON_JSON_SUCCESS = new Set([
  "GET /api/event-images/{imageId}",
  "HEAD /api/event-images/{imageId}",
  "GET /api/admin/rate-cards/artwork/{file}",
  "HEAD /api/admin/rate-cards/artwork/{file}",
  "GET /api/admin/themes/fonts/file",
  "GET /api/icons/{iconId}.svg",
  "HEAD /api/icons/{iconId}.svg",
  "GET /api/theme.css",
  "GET /assets/rate-cards/{rateCardId}",
  "HEAD /assets/rate-cards/{rateCardId}",
]);

test.after(async () => {
  try {
    await cleanupAuditHarness();
  } finally {
    restoreFetchMock();
  }
});

test("every inventory operation is catalogued and matches a real Worker dispatch", async () => {
  const operations = inventoryOperations();
  assert.equal(operations.length, 245, "inventory operation count");
  assert.equal(new Set(operations.map((op) => `${op.method} ${op.path}`)).size, 245, "operations are unique");

  for (const operation of operations) {
    const key = `${operation.method} ${operation.path}`;
    const spec = specFor(operation);
    const expected = expectedOutcome(operation);
    const result = await runRequest(spec);
    const shape = responseShape(result);

    assert.equal(result.thrown, null, `${key} threw: ${result.thrown}`);
    assert.equal(result.assetsFetches, 0, `${key} fell through to ASSETS`);
    assert.equal(result.status, expected.status, `${key}: expected ${expected.status}, observed ${result.status} (${shape})`);
    assert.ok(!result.text.includes("ASSET_FALLBACK"), `${key} returned the static fallback`);
    assert.ok(!result.contentType.includes("text/html"), `${key} returned HTML`);

    if (EXPECTED_FAILURES[key]) {
      assert.equal(result.json?.error, expected.error, `${key} error code`);
      assert.equal(shape, `error:${expected.error}`, `${key} shape`);
      continue;
    }

    if (NON_JSON_SUCCESS.has(key)) {
      assert.ok(!result.contentType.includes("json"), `${key} expected a non-JSON body, got ${result.contentType}`);
      if (operation.method !== "HEAD") assert.ok(result.text.length > 0 || result.status === 200, `${key} returned an empty body`);
    } else {
      assert.ok(result.contentType.includes("json"), `${key} expected JSON, got ${result.contentType}`);
      assert.ok(result.json !== null && typeof result.json === "object", `${key} did not return a JSON object/array`);
      assert.equal(result.json.error, undefined, `${key} returned an error field on success (${shape})`);
    }
  }
});

test("cutover guest routes never attempt Webflow requests without Webflow credentials", async () => {
  const cutoverPaths = new Set([
    "/api/content/add-ons",
    "/api/content/buildings",
    "/api/content/locations",
    "/api/content/policy-language",
    "/api/content/rate-cards",
    "/api/content/room-type-reviews",
    "/api/content/site-settings",
    "/api/studio/config",
  ]);
  const operations = inventoryOperations().filter(
    (operation) => operation.method === "GET" && cutoverPaths.has(operation.path),
  );
  assert.equal(operations.length, cutoverPaths.size, "all cutover GET routes exist in the inventory");
  for (const operation of operations) {
    const result = await runRequest(specFor(operation));
    assert.equal(result.thrown, null, `${operation.path} threw`);
    assert.deepEqual(getRejectedWebflowRequests(), [], `${operation.path} attempted Webflow network access`);
  }
});

test("Webflow egress guard rejects API, site, and asset hosts without matching lookalikes", () => {
  for (const host of [
    "https://api.webflow.com/v2/sites",
    "https://api-cdn.webflow.com/v2/collections",
    "https://uploads-ssl.webflow.com/image.jpg",
    "https://preview.webflow.io",
    "https://cdn.prod.website-files.com/image.jpg",
  ]) assert.equal(isWebflowHost(host), true, host);
  for (const host of [
    "https://notwebflow.com/path",
    "https://webflow.com.attacker.test/path",
    "https://example.com/image.jpg",
  ]) assert.equal(isWebflowHost(host), false, host);
});

test("public guest routes validate tenant/property selectors before reading content", async () => {
  const paths = [
    "/api/content/add-ons",
    "/api/content/buildings",
    "/api/content/locations",
    "/api/content/policy-language",
    "/api/content/rate-cards",
    "/api/content/room-type-reviews",
    "/api/content/site-settings",
    "/api/studio/config",
  ];
  for (const path of paths) {
    const conflicting = await runRequest({
      method: "GET",
      path,
      query: { location: "catskills", property: "hotel" },
    });
    assert.equal(conflicting.status, 400, `${path} conflicting selectors`);
    assert.deepEqual(conflicting.json, { error: "invalid_property_scope" }, `${path} conflicting selectors`);

    const duplicateSelector = await runRequest({
      method: "GET",
      path,
      query: { property: ["hotel", "hotel"] },
    });
    assert.equal(duplicateSelector.status, 400, `${path} duplicate selector`);
    assert.deepEqual(duplicateSelector.json, { error: "invalid_property_scope" }, `${path} duplicate selector`);

    const foreignLocation = await runRequest({
      method: "GET",
      path,
      query: { location: "foreign" },
    });
    const locationError = path === "/api/studio/config"
      ? { status: 400, body: { error: "invalid_property_scope" } }
      : { status: 404, body: { error: "property_not_found" } };
    assert.equal(foreignLocation.status, locationError.status, `${path} cross-tenant location`);
    assert.deepEqual(foreignLocation.json, locationError.body, `${path} cross-tenant location`);

    const unknownProperty = await runRequest({
      method: "GET",
      path,
      query: { property: "unknown-property" },
    });
    assert.equal(unknownProperty.status, 404, `${path} unknown property`);
    assert.deepEqual(unknownProperty.json, { error: "property_not_found" }, `${path} unknown property`);
    assert.deepEqual(getRejectedWebflowRequests(), [], `${path} attempted Webflow network access`);
  }
});

test("every unsupported path/method pair and every unknown /api path fails explicitly", async () => {
  const routes = new Map<string, Set<string>>();
  for (const operation of inventoryOperations()) {
    if (!routes.has(operation.path)) routes.set(operation.path, new Set());
    routes.get(operation.path).add(operation.method);
  }

  let unsupportedCount = 0;
  for (const [path, allowed] of routes) {
    const base = specFor({ method: "GET", path });
    for (const method of ALL_METHODS) {
      if (allowed.has(method)) continue;
      unsupportedCount += 1;
      const result = await runRequest({
        method,
        path,
        params: base.params,
        query: base.query,
        body: ALL_METHODS.includes(method) && ["POST", "PUT", "PATCH", "DELETE"].includes(method) ? {} : undefined,
      });
      assert.ok(result.status === 404 || result.status === 405, `${method} ${path} must fail explicitly, got ${result.status} (${responseShape(result)})`);
      if (method !== "HEAD") assert.ok(responseShape(result).startsWith("error:"), `${method} ${path} must return an error envelope (${responseShape(result)})`);
      assert.equal(result.assetsFetches, 0, `${method} ${path} fell through to ASSETS`);
      assert.equal(result.thrown, null, `${method} ${path} threw`);
    }
  }
  assert.equal(unsupportedCount, 917, "all non-supported path/method pairs are exercised");

  for (const path of [
    "/api", "/api/nope", "/api/admin/nope", "/api/admin/system-nope", "/api/content/nope",
    "/api/content/editor/nope/deeper", "/api/mews/nope", "/api/recovery/nope",
    "/api/icons/nope.svg", "/api/studio/nope", "/api/themes/nope/deeper",
    "/api%2Ffoo", "/api%2ffoo", "/api%2",
  ]) {
    for (const method of ["GET", "POST", "DELETE"]) {
      const result = await runRequest({ method, path, body: method === "POST" ? {} : undefined });
      assert.equal(result.status, 404, `${method} ${path} must return explicit 404`);
      assert.equal(responseShape(result), "error:not_found", `${method} ${path} shape`);
      assert.equal(result.assetsFetches, 0, `${method} ${path} fell through to ASSETS`);
    }
  }
});

test("handler-enforced method guards return 405 with an Allow header", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const audit = await runRequest({ method, path: "/api/admin/audit-logs", body: method === "OPTIONS" ? undefined : {} });
    assert.equal(audit.status, 405, `audit-logs ${method}`);
    assert.equal(audit.json?.error, "audit_log_read_only");
    assert.equal(audit.headers.allow, "GET");
    assert.equal(audit.assetsFetches, 0);
  }
  for (const method of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const sync = await runRequest({ method, path: "/api/admin/data-sync/mews-references", body: method === "OPTIONS" ? undefined : {} });
    assert.equal(sync.status, 405, `mews-references ${method}`);
    assert.equal(sync.json?.error, "method_not_allowed");
    assert.equal(sync.headers.allow, "POST");
    assert.equal(sync.assetsFetches, 0);
  }
});

test("nested system-admin router method table is complete and authorization-gated", async () => {
  const nested = inventoryOperations().filter((op) => op.route.methodGuard === "nested-router");
  assert.ok(nested.length >= 8, "nested router operations discovered");

  for (const operation of nested) {
    const key = `${operation.method} ${operation.path}`;
    const spec = specFor(operation);
    const authorized = await runRequest(spec);
    const expected = expectedOutcome(operation);
    assert.equal(authorized.status, expected.status, `${key} system_admin status`);
    assert.equal(authorized.assetsFetches, 0, `${key} system_admin assets`);

    const denied = await runRequest({ ...spec, jwt: TOKENS.viewer });
    assert.equal(denied.status, 403, `${key} non-system-admin status`);
    assert.equal(denied.json?.error, "system_admin_required", `${key} non-system-admin error`);

    for (const method of ALL_METHODS) {
      if (operation.route.methods.includes(method)) continue;
      const unsupported = await runRequest({ method, path: operation.path, params: spec.params, body: method === "OPTIONS" ? undefined : {} });
      assert.equal(unsupported.status, 404, `${method} ${key} unsupported nested method`);
      if (method !== "HEAD") {
        assert.equal(typeof unsupported.json?.error, "string", `${method} ${key} unsupported nested error envelope`);
        assert.ok(unsupported.json.error.length > 0, `${method} ${key} unsupported nested error code`);
      }
      assert.equal(unsupported.assetsFetches, 0);
    }
  }

  const wrongPath = await runRequest({ method: "GET", path: "/api/admin/system-users/sys-support" });
  assert.equal(wrongPath.status, 404);
  assert.equal(wrongPath.json?.error, "not_found");
});

test("independent nested-router source scan matches the inventory dispatch table", () => {
  const root = resolve(import.meta.dirname, "..");
  const source = readFileSync(resolve(root, "worker/system-admin.ts"), "utf8");
  const literalPaths = new Set(
    [...source.matchAll(/"(\/api\/admin\/system-[^"{}]+)"/g)]
      .map((match) => match[1].replace(/\/$/, "")),
  );
  // The user item/access route is composed from one regex match; reflect both
  // concrete templates instead of relying on the curated overlay alone.
  const userMatchLine = source.split("\n").find((line) => line.includes("path.match(") && line.includes("system-users"));
  assert.ok(
    userMatchLine && userMatchLine.includes("([^/]+)") && userMatchLine.includes("(\\/access)?$"),
    "system-admin user item/access regex dispatch was not found",
  );
  literalPaths.add("/api/admin/system-users/{id}");
  literalPaths.add("/api/admin/system-users/{id}/access");

  const nested = inventoryOperations().filter((operation) => operation.route.methodGuard === "nested-router");
  const inventoryPaths = new Set(nested.map((operation) => operation.path));
  assert.deepEqual([...literalPaths].sort(), [...inventoryPaths].sort(), "system-admin.ts path dispatch set");

  const sourceMethods = new Set(
    [...source.matchAll(/\bmethod\s*===\s*"(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)"/g)].map((match) => match[1]),
  );
  const inventoryMethods = new Set(nested.flatMap((operation) => operation.route.methods));
  assert.deepEqual([...sourceMethods].sort(), [...inventoryMethods].sort(), "system-admin.ts method dispatch set");
});

test("Mews ROUTES table rejects unknown routes, unsupported methods and studio referers", async () => {
  const mews = inventoryOperations().filter((op) => op.path.startsWith("/api/mews/"));
  assert.equal(mews.length, 14, "mews operations");

  for (const operation of mews) {
    for (const method of ALL_METHODS) {
      if (operation.route.methods.includes(method)) continue;
      const result = await runRequest({ method, path: operation.path, body: ["POST", "PUT", "PATCH"].includes(method) ? {} : undefined });
      assert.equal(result.status, 404, `${method} ${operation.path} must be explicit 404`);
      if (method !== "HEAD") {
        assert.equal(result.json?.error, "not_found", `${method} ${operation.path} error code`);
      }
      assert.equal(result.assetsFetches, 0);
    }
  }

  const studio = await runRequest({
    method: "GET",
    path: "/api/mews/hotel",
    headers: { referer: "https://book.urbancowboy.revrebel.io/booking/studio" },
  });
  assert.equal(studio.status, 403);
  assert.equal(studio.json?.error, "studio_live_api_disabled");
  assert.equal(studio.assetsFetches, 0);

  const preflight = await runRequest({
    method: "OPTIONS",
    path: "/api/mews/hotel",
    headers: { origin: "https://ais-dev-3egsfzsmrpsyu3k3v4xusq-164220514668.us-east1.run.app" },
  });
  assert.equal(preflight.status, 204);

  const unknownOriginPreflight = await runRequest({
    method: "OPTIONS",
    path: "/api/mews/hotel",
    headers: { origin: "https://evil.example" },
  });
  assert.equal(unknownOriginPreflight.status, 404);
  assert.equal(unknownOriginPreflight.assetsFetches, 0);
});

test("admin proxy exposure matches every discovered route and rejects unsupported combinations", async () => {
  const inventory = readInventory();
  for (const route of inventory.routes) {
    const operation = { method: route.methods[0], path: route.path, route };
    const spec = specFor(operation);
    const concrete = materializePath(route.path, spec.params);
    assert.equal(isAllowedDashboardApiPath(concrete), route.adminProxy, `${route.path} proxy flag is stale`);
  }

  for (const path of [
    "/api/mews/hotel", "/api/studio/config", "/api/theme.css", "/assets/rate-cards/sample.jpg",
    "/api/icons/not-a-uuid.svg", "/api/nope", "/api/auth/session", "/api/admin/../api/mews/hotel",
    "/api/admin/%2e%2e/auth/session", "/api/admin/%2Fauth/session",
  ]) {
    assert.equal(isAllowedDashboardApiPath(path), false, `${path} must not be proxy-reachable`);
  }
  for (const path of [
    "/api/icons/11111111-1111-4111-8111-111111111111.svg",
    "/api/recovery", "/api/engine-options/flags", "/api/themes",
    "/api/admin/rooms", "/api/content/editor/items", "/api/d1/add-ons",
    "/api/analytics/summary", "/api/themes/theme_default/draft",
  ]) {
    assert.equal(isAllowedDashboardApiPath(path), true, `${path} must be proxy-reachable`);
  }

  const previousBase = process.env.API_BASE_URL;
  const previousPreview = process.env.ADMIN_LOCAL_PREVIEW;
  process.env.API_BASE_URL = BOOKING_API_ORIGIN;
  delete process.env.ADMIN_LOCAL_PREVIEW;
  try {
    let fetchCalls = 0;
    const fetchImpl: typeof fetch = async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "content-type": "application/json" } });
    };

    const disallowed = await proxyDashboardRequest(
      new Request("https://admin.example/api/mews/hotel"),
      "verified-token",
      { fetchImpl },
    );
    assert.equal(disallowed.status, 404);
    assert.equal((await disallowed.json()).error, "not_found");

    const preflight = await proxyDashboardRequest(
      new Request("https://admin.example/api/admin/rooms", { method: "OPTIONS" }),
      "verified-token",
      { fetchImpl },
    );
    assert.equal(preflight.status, 405);
    assert.equal((await preflight.json()).error, "method_not_allowed");

    const iconPatch = await proxyDashboardRequest(
      new Request("https://admin.example/api/icons/11111111-1111-4111-8111-111111111111.svg", {
        method: "PATCH",
        headers: { origin: "https://admin.example" },
      }),
      "verified-token",
      { fetchImpl },
    );
    assert.equal(iconPatch.status, 405);
    assert.equal((await iconPatch.json()).error, "method_not_allowed");
    assert.equal(iconPatch.headers.get("allow"), "GET, HEAD");

    const noAssertion = await proxyDashboardRequest(
      new Request("https://admin.example/api/admin/rooms"),
      "",
      { fetchImpl },
    );
    assert.equal(noAssertion.status, 401);
    assert.equal((await noAssertion.json()).error, "unauthorized");

    const foreignOrigin = await proxyDashboardRequest(
      new Request("https://admin.example/api/admin/rooms", {
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: "{}",
      }),
      "verified-token",
      { fetchImpl },
    );
    assert.equal(foreignOrigin.status, 403);
    assert.equal((await foreignOrigin.json()).error, "origin_not_allowed");
    assert.equal(fetchCalls, 0);

    const allowed = await proxyDashboardRequest(
      new Request("https://admin.example/api/admin/rooms"),
      "verified-token",
      { fetchImpl },
    );
    assert.equal(allowed.status, 200);
    assert.equal(fetchCalls, 1);
  } finally {
    if (previousBase === undefined) delete process.env.API_BASE_URL;
    else process.env.API_BASE_URL = previousBase;
    if (previousPreview === undefined) delete process.env.ADMIN_LOCAL_PREVIEW;
    else process.env.ADMIN_LOCAL_PREVIEW = previousPreview;
  }
});

test("checked-in per-operation evidence matrix is reproducible", () => {
  const root = resolve(import.meta.dirname, "..");
  const output = execFileSync(
    process.execPath,
    [resolve(root, "scripts/api/generate-route-evidence.mjs"), "--check"],
    { cwd: root, encoding: "utf8", stdio: "pipe" },
  );
  assert.match(output, /Route evidence matrix is current \(245 operations\)/);
});

test("an independent Worker pathname guard scan finds no unaccounted dispatch", () => {
  const root = resolve(import.meta.dirname, "..");
  const inventory = readInventory();
  const indexedSources = new Set(inventory.routes.flatMap((route) => route.sources));
  const lines = readFileSync(resolve(root, "worker/index.ts"), "utf8").split("\n");
  const unaccounted: string[] = [];
  lines.forEach((line, index) => {
    if (!/url\.pathname\.match\(|url\.pathname ===|\/\.test\(url\.pathname\)/.test(line)) return;
    const source = `worker/index.ts:${index + 1}`;
    if (indexedSources.has(source)) return;
    // Explicit overlays / non-route guards:
    if (/system-\(users\|roles\|permissions\|tenants\)/.test(line)) return;
    if (line.includes("audit-logs") || line.includes("mews-references")) return; // handler-owned guards (audit-sync.ts)
    if (line.includes("\\/api\\/mews\\/")) return; // ROUTES table dispatcher
    if (/decodedPathname\.startsWith\("\/api"\)/.test(line)) return; // explicit unknown API fallback
    unaccounted.push(`${source}: ${line.trim()}`);
  });
  assert.deepEqual(unaccounted, [], "every Worker pathname guard must be accounted for in the canonical inventory or an explicit overlay");
});

test("identity resolution and evidence helpers remain deterministic", () => {
  const admin = specFor({ method: "GET", path: "/api/admin/rooms" });
  assert.equal(identityLabel(admin, "/api/admin/rooms"), "admin Access JWT (system_admin fixture)");
  const guest = specFor({ method: "GET", path: "/api/mews/geo" });
  assert.equal(identityLabel(guest, "/api/mews/geo"), "public (no credential)");
  const viewer = specFor({ method: "GET", path: "/api/mews/hotel" });
  assert.equal(resolveJwtForSpec({ ...viewer, jwt: TOKENS.viewer }, "/api/mews/hotel"), TOKENS.viewer);
  assert.match(requestSummary(specFor({ method: "POST", path: "/api/admin/outlets" })), /^json /);
});
