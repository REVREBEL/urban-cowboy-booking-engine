import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { extractRoutes, normalizePattern, parseProxyAllowlist, isProxyAllowed, readSources, HTTP_METHODS } from "../scripts/api/lib/route-extractor.mjs";
import { stringify, parse } from "../scripts/api/lib/yaml.mjs";
import { wordsmithOpenApi, wordsmithRouter } from "../worker/wordsmith-routes.ts";
import { appCopyOverrideInput } from "../worker/app-copy.ts";
import { detectBreakingChanges } from "../scripts/api/check-openapi-breaking.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const run = (script, args = []) => execFileSync(process.execPath, [resolve(root, script), ...args], { cwd: root, encoding: "utf8" });

const inventory = JSON.parse(read("docs/api/route-inventory.json"));
const { workerSource, proxySource } = readSources();
const { entries, proxy } = extractRoutes(workerSource, proxySource);

test("route discovery produces a stable, non-empty inventory", () => {
  assert.ok(entries.length > 100);
  assert.equal(new Set(entries.map((e) => e.path)).size, entries.length, "paths must be unique");
  assert.equal(entries.length, inventory.counts.paths);
  assert.ok(entries.every((e) => e.path.startsWith("/")));
  assert.ok(entries.every((e) => e.methods.length && e.methods.every((m) => HTTP_METHODS.includes(m))));
  assert.ok(entries.every((e) => e.source && /\.(ts|mjs):\d+$/.test(e.source)));
});

test("normalizePattern turns Worker regexes into OpenAPI path templates", () => {
  assert.deepEqual(normalizePattern("^\\/api\\/admin\\/users\\/([^/]+)\\/locations\\/?$", "let userId: string;"), ["/api/admin/users/{userId}/locations"]);
  assert.deepEqual(normalizePattern("^\\/api\\/admin\\/system-(users|roles)(?:\\/|$)"), ["/api/admin/system-users", "/api/admin/system-roles"]);
  assert.deepEqual(normalizePattern("^\\/api\\/content\\/editor\\/items\\/([^/]+)\\/(publish|rollback)\\/?$"), [
    "/api/content/editor/items/{itemId}/publish",
    "/api/content/editor/items/{itemId}/rollback",
  ]);
});

test("reject-others method guards resolve to the allowed method set", () => {
  const byPath = new Map(entries.map((e) => [e.path, e]));
  // `if (request.method !== "POST") return 404; return handler` -> POST only.
  assert.deepEqual(byPath.get("/api/admin/media/upload")?.methods, ["POST"]);
  // `if (method !== "GET" && method !== "HEAD") return 404` -> GET/HEAD only.
  assert.deepEqual(byPath.get("/api/icons/{iconId}.svg")?.methods, ["GET", "HEAD"]);
  // Mixed === dispatch and a trailing reject-others guard.
  assert.deepEqual(byPath.get("/api/admin/themes")?.methods, ["GET", "POST"]);
});

test("Mews ROUTES table is expanded into concrete callable paths", () => {
  const mews = entries.filter((e) => e.path.startsWith("/api/mews/"));
  assert.equal(mews.length, 13);
  assert.ok(mews.some((e) => e.path === "/api/mews/hotel" && e.methods.includes("GET") && e.methods.includes("POST")));
  assert.ok(mews.some((e) => e.path === "/api/mews/availability" && e.methods.includes("POST")));
  assert.equal(mews.filter((e) => e.methodGuard === "routes-table").length, 13);
});

test("SVG upload/check routes are accounted for with correct methods", () => {
  const byPath = new Map(entries.map((e) => [e.path, e]));
  assert.deepEqual(byPath.get("/api/admin/media/upload")?.methods, ["POST"]);
  assert.deepEqual(byPath.get("/api/admin/icons/check")?.methods, ["POST"]);
  assert.deepEqual(byPath.get("/api/admin/icons")?.methods, ["GET", "POST"]);
  assert.deepEqual(byPath.get("/api/admin/icons/{iconId}/svg")?.methods, ["PUT"]);
  assert.deepEqual(byPath.get("/api/icons/{iconId}.svg")?.methods, ["GET", "HEAD"]);
  assert.equal(byPath.has("/api/admin/icons/upload"), false, "no fabricated upload alias");
});

test("admin proxy allowlist matches the extracted flags", () => {
  const parsed = parseProxyAllowlist(proxySource);
  assert.deepEqual(parsed.prefixes, inventory.proxyAllowlist.prefixes);
  assert.equal(parsed.hasIconPattern, true);
  for (const route of inventory.routes) assert.equal(route.adminProxy, isProxyAllowed(route.path, parsed), route.path);
  assert.equal(isProxyAllowed("/api/mews/hotel", parsed), false, "Mews proxy is not admin-proxy reachable");
  assert.equal(isProxyAllowed("/api/icons/123e4567-e89b-12d3-a456-426614174000.svg", parsed), true);
});

test("a newly added route guard is detected by live route discovery", () => {
  const injected = workerSource.replace(
    "if (url.pathname === \"/api/studio/config\") {",
    "if (url.pathname.match(/^\\/api\\/admin\\/brand\\/new\\/?$/)) {\n      if (request.method !== \"GET\") return json({ error: \"not_found\" }, 404);\n    }\n    if (url.pathname === \"/api/studio/config\") {",
  );
  const discovered = extractRoutes(injected, proxySource).entries;
  const added = discovered.find((e) => e.path === "/api/admin/brand/new");
  assert.ok(added, "new route must be discovered");
  assert.deepEqual(added.methods, ["GET"]);
  assert.equal(added.adminProxy, true);
  assert.equal(inventory.routes.some((r) => r.path === "/api/admin/brand/new"), false, "and therefore be undocumented");
});

test("YAML emitter/parser round-trip", () => {
  const value = {
    openapi: "3.1.0",
    info: { title: "Test: API", description: "line one\nline two" },
    paths: { "/x/{id}": { get: { responses: { 200: { description: "OK" } } }, parameters: [{ name: "id", in: "path", required: true }] } },
    list: [1, true, null, "a: b", "quoted \"value\""],
  };
  const yaml = stringify(value);
  assert.deepEqual(parse(yaml), value);
  assert.equal(stringify(parse(yaml)), yaml);
});

test("canonical openapi.yaml parses and round-trips", () => {
  const body = read("docs/api/openapi.yaml").split("\n").filter((l) => !l.startsWith("#")).join("\n");
  const spec = parse(body);
  assert.equal(spec.openapi, "3.1.0");
  assert.equal(Object.keys(spec.paths).length, inventory.counts.paths);
  assert.equal(stringify(spec), body);
});

test("nested-router dispatch changes are pinned by the contract", () => {
  const source = read("worker/system-admin.ts");
  const digest = createHash("sha256").update(source).digest("hex");
  assert.equal(digest, inventory.nestedRouter.sha256);
  assert.ok(read("docs/api/openapi.yaml").includes(digest), "spec must carry the nested-router fingerprint");
  // Any change to the dispatcher changes the pin, so the verifier's hash gate
  // fails until the NESTED_ROUTERS overlay is reviewed and regenerated.
  assert.notEqual(createHash("sha256").update(source + "\n// dispatch change\n").digest("hex"), inventory.nestedRouter.sha256);
  for (const route of inventory.routes.filter((r) => r.methodGuard === "nested-router")) {
    assert.ok(source.includes(route.path.split("/{")[0]), `${route.path} prefix must exist in system-admin.ts`);
  }
});

test("nested-router dispatch paths and methods are covered by the overlay", () => {
  const source = read("worker/system-admin.ts");
  const overlay = inventory.routes.filter((r) => r.methodGuard === "nested-router");
  const documentedPaths = new Set(overlay.map((r) => r.path));
  for (const match of source.matchAll(/"(\/api\/admin\/system-[^"{}]+)"/g)) {
    assert.ok(documentedPaths.has(match[1].replace(/\/$/, "")), `undocumented nested path ${match[1]}`);
  }
  const documentedMethods = new Set(overlay.flatMap((r) => r.methods));
  for (const match of source.matchAll(/\bmethod\s*===\s*"(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)"/g)) {
    assert.ok(documentedMethods.has(match[1]), `undocumented nested method ${match[1]}`);
  }
});

test("contract records corrected auth tiers and handler-owned snapshot collection parameter", () => {
  const byPath = new Map(inventory.routes.map((route) => [route.path, route]));
  const authOf = (path) => byPath.get(path)?.auth ?? "";
  assert.match(authOf("/api/content/events"), /viewer/);
  assert.match(authOf("/api/content/events/occurrences"), /viewer/);
  assert.match(authOf("/api/content/events/preview"), /admin/);
  assert.match(authOf("/api/content/events/venues"), /admin/);
  assert.match(authOf("/api/content/offers"), /viewer/);
  assert.match(authOf("/api/content/upgrades"), /viewer/);
  assert.match(authOf("/api/content/parity"), /admin/);
  assert.match(authOf("/api/d1/add-ons"), /viewer/);
  assert.match(authOf("/api/recovery"), /admin/);
  assert.deepEqual(byPath.get("/api/content/snapshots/{collection}")?.methods, ["GET"]);
  assert.equal(byPath.has("/api/content/snapshots/{snapshotKey}"), false, "handler parameter is the collection name");
});

test("unmatched /api paths and method-only guards fail explicitly before ASSETS", () => {
  const apiFallback = workerSource.indexOf('if (decodedPathname.startsWith("/api"))');
  const assetsFallback = workerSource.lastIndexOf("return env.ASSETS.fetch(request);");
  assert.ok(workerSource.includes("decodedPathname = decodeURIComponent(url.pathname)"), "encoded API paths are normalized for the fallback guard");
  assert.ok(apiFallback > 0, "explicit decoded /api prefix 404 guard exists");
  assert.ok(assetsFallback > apiFallback, "explicit decoded /api/* 404 guard runs before ASSETS");
  for (const pattern of [
    /if \(url\.pathname === "\/api\/admin\/references"\) \{\s*if \(request\.method !== "GET"\)/,
    /if \(url\.pathname === "\/api\/admin\/property-scope"\) \{\s*if \(request\.method !== "GET"\)/,
    /if \(locationPublishBundle\) \{\s*if \(request\.method !== "POST"\)/,
    /if \(propertyEditorRecord\) \{\s*if \(request\.method !== "GET"\)/,
    /if \(adminInstagramPostStatus\) \{\s*if \(request\.method !== "POST"\)/,
  ]) {
    assert.match(workerSource, pattern);
  }
});

test("production and staging route API paths through the Worker before SPA assets", () => {
  const config = read("cloudflare.config.ts");
  assert.match(config, /runWorkerFirst:\s*\["\/api\*"\]/);

  const wrangler = read("wrangler.toml");
  const productionAssets = wrangler.match(/\[assets\]([\s\S]*?)(?=\n\[|\s*$)/)?.[1] ?? "";
  const stagingAssets = wrangler.match(/\[env\.staging\.assets\]([\s\S]*?)(?=\n\s*\[|\s*$)/)?.[1] ?? "";
  assert.match(productionAssets, /run_worker_first\s*=\s*\["\/api\*"\]/);
  assert.match(stagingAssets, /run_worker_first\s*=\s*\["\/api\*"\]/);

  const deploy = read("scripts/deploy-worker.mjs");
  assert.match(deploy, /worker\.assets\?\.runWorkerFirst\s*\?\?\s*worker\.assets\?\.run_worker_first/);
  assert.match(deploy, /JSON\.stringify\(runWorkerFirst\)\s*!==\s*JSON\.stringify\(\["\/api\*"\]\)/);
});

test("runtime evidence matrix covers every operation", () => {
  const evidence = read("docs/api/route-evidence.md");
  for (const route of inventory.routes) {
    for (const method of route.methods) {
      assert.ok(evidence.includes(`| ${method} | \`${route.path}\` |`), `missing evidence for ${method} ${route.path}`);
    }
  }
  assert.match(evidence, /Unsupported environments and explicit failure boundaries/);
  assert.match(evidence, /912 path\/method pairs/);
  assert.match(evidence, /Scope and limits/);
  assert.match(evidence, /must not be represented as exhaustive functional certification/);
  for (const issue of ["COW-215", "COW-216", "COW-217", "COW-218"]) {
    assert.ok(evidence.includes(issue), `evidence matrix must reference open follow-up ${issue}`);
  }
  assert.match(evidence, /cannot currently succeed through the Worker route/);
  assert.match(evidence, /Wordsmith catalog metadata and reusable-content binding\*\* are verified under COW-218/);
  assert.match(evidence, /wordsmithCatalogIntegration\.test\.ts/);
});

test("generators report current outputs and the verifier passes", () => {
  assert.match(run("scripts/api/generate-route-inventory.mjs", ["--check"]), /current/);
  assert.match(run("scripts/api/generate-openapi.mjs", ["--check"]), /current/);
  assert.match(run("scripts/api/generate-route-matrix.mjs", ["--check"]), /current/);
  assert.match(run("scripts/api/verify-api-contract.mjs"), /verification passed/);
});

test("Wordsmith runtime Zod contracts are the canonical source for all four operations", () => {
  const canonical = parse(read("docs/api/openapi.yaml"));
  const registered = wordsmithOpenApi.schema.paths;
  let count = 0;
  for (const [path, operations] of Object.entries(registered)) {
    for (const [method, operation] of Object.entries(operations)) {
      const actual = canonical.paths[path][method];
      assert.equal(actual["x-contract-source"], "worker/wordsmith-routes.ts");
      assert.deepEqual(actual.responses["200"], operation.responses["200"]);
      assert.deepEqual(actual.parameters, operation.parameters);
      if (operation.requestBody) assert.deepEqual(actual.requestBody, operation.requestBody);
      count++;
    }
  }
  assert.equal(count, 4);
  assert.equal(appCopyOverrideInput.safeParse({ scope: "tenant", unknown: true }).success, false);
  assert.equal(appCopyOverrideInput.safeParse({ scope: "tenant", text: "a".repeat(2001) }).success, false);
});

test("Wordsmith router does not expose generated documentation as an extra API", async () => {
  for (const path of ["/docs", "/redoc", "/openapi.json"]) {
    const response = await wordsmithRouter.fetch(new Request("https://test.invalid" + path), {});
    assert.equal(response.status, 404);
  }
});

test("OpenAPI breaking-change gate detects breaking changes and allows additive/refining updates", () => {
  const sampleBase = {
    openapi: "3.1.0",
    paths: {
      "/api/example": {
        get: {
          operationId: "get_example",
          security: [],
          parameters: [{ name: "filter", in: "query", required: false, schema: { type: "string", maxLength: 100 } }],
          responses: {
            "200": {
              description: "OK",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["id"],
                    properties: {
                      id: { type: "string" },
                      count: { type: "integer" },
                      note: { type: ["string", "null"] },
                      status: { type: "string", enum: ["draft", "published"] },
                      optionalTag: { type: "string" },
                      ratio: { type: "number" },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          operationId: "post_example",
          security: [{ cloudflareAccessAssertion: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    name: { type: "string", minLength: 1, maxLength: 100 },
                    score: { type: "integer", maximum: 100 },
                    mode: { type: "string", enum: ["a", "b"] },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "OK" },
          },
        },
      },
      "/api/opaque": {
        get: {
          operationId: "get_opaque",
          security: [],
          responses: {
            "200": {
              description: "OK",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
    },
  };
  assert.deepEqual(detectBreakingChanges(sampleBase, structuredClone(sampleBase)), []);

  // Breaking: removed path, removed operation, added required query param, removed response prop, tightened security
  const removedPath = structuredClone(sampleBase);
  delete removedPath.paths["/api/opaque"];
  assert.ok(detectBreakingChanges(sampleBase, removedPath).some((f) => f.includes("path removed")));

  const removedOp = structuredClone(sampleBase);
  delete removedOp.paths["/api/example"].get;
  assert.ok(detectBreakingChanges(sampleBase, removedOp).some((f) => f.includes("operation removed")));

  const reqParam = structuredClone(sampleBase);
  reqParam.paths["/api/example"].get.parameters.push({ name: "tenant", in: "query", required: true, schema: { type: "string" } });
  assert.ok(detectBreakingChanges(sampleBase, reqParam).some((f) => f.includes("required parameter added")));

  const removedProp = structuredClone(sampleBase);
  delete removedProp.paths["/api/example"].get.responses["200"].content["application/json"].schema.properties.count;
  assert.ok(detectBreakingChanges(sampleBase, removedProp).some((f) => f.includes("response property removed")));

  const tightenedSec = structuredClone(sampleBase);
  tightenedSec.paths["/api/example"].get.security = [{ cloudflareAccessAssertion: [] }];
  assert.ok(detectBreakingChanges(sampleBase, tightenedSec).some((f) => f.includes("security tightened")));

  // Finding 1 regressions: request contravariance & parameter schemas
  const reqTypeChange = structuredClone(sampleBase);
  reqTypeChange.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.name.type = "integer";
  assert.ok(detectBreakingChanges(sampleBase, reqTypeChange).some((f) => f.includes("request type changed incompatibly")));

  const reqMaxLen = structuredClone(sampleBase);
  reqMaxLen.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.name.maxLength = 10;
  assert.ok(detectBreakingChanges(sampleBase, reqMaxLen).some((f) => f.includes("request maxLength tightened")));

  const reqMinLen = structuredClone(sampleBase);
  reqMinLen.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.name.minLength = 5;
  assert.ok(detectBreakingChanges(sampleBase, reqMinLen).some((f) => f.includes("request minLength tightened")));

  const reqMax = structuredClone(sampleBase);
  reqMax.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.score.maximum = 50;
  assert.ok(detectBreakingChanges(sampleBase, reqMax).some((f) => f.includes("request maximum tightened")));

  const paramTypeChange = structuredClone(sampleBase);
  paramTypeChange.paths["/api/example"].get.parameters[0].schema.type = "integer";
  assert.ok(detectBreakingChanges(sampleBase, paramTypeChange).some((f) => f.includes("param(query filter): request type changed incompatibly")));

  const paramMaxLen = structuredClone(sampleBase);
  paramMaxLen.paths["/api/example"].get.parameters[0].schema.maxLength = 10;
  assert.ok(detectBreakingChanges(sampleBase, paramMaxLen).some((f) => f.includes("param(query filter): request maxLength tightened")));

  // Non-breaking request widening
  const reqWiden = structuredClone(sampleBase);
  reqWiden.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.name.maxLength = 200;
  reqWiden.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.name.type = ["string", "null"];
  reqWiden.paths["/api/example"].post.requestBody.content["application/json"].schema.properties.score.type = "number";
  assert.deepEqual(detectBreakingChanges(sampleBase, reqWiden), []);

  // Finding 2 regressions: response covariance (outputs(head) ⊆ outputs(base))
  const resNullable = structuredClone(sampleBase);
  resNullable.paths["/api/example"].get.responses["200"].content["application/json"].schema.properties.id.type = ["string", "null"];
  assert.ok(detectBreakingChanges(sampleBase, resNullable).some((f) => f.includes("response type widened incompatibly")));

  const resOptionalId = structuredClone(sampleBase);
  resOptionalId.paths["/api/example"].get.responses["200"].content["application/json"].schema.required = [];
  assert.ok(detectBreakingChanges(sampleBase, resOptionalId).some((f) => f.includes("response property became optional (id)")));

  const resIntToNum = structuredClone(sampleBase);
  resIntToNum.paths["/api/example"].get.responses["200"].content["application/json"].schema.properties.count.type = "number";
  assert.ok(detectBreakingChanges(sampleBase, resIntToNum).some((f) => f.includes("response type widened incompatibly")));

  const resEnumAdded = structuredClone(sampleBase);
  resEnumAdded.paths["/api/example"].get.responses["200"].content["application/json"].schema.properties.status.enum.push("archived");
  assert.ok(detectBreakingChanges(sampleBase, resEnumAdded).some((f) => f.includes("response enum value added")));

  // Non-breaking response narrowing: nullable -> non-null, optional -> required, number -> integer
  const resNarrow = structuredClone(sampleBase);
  resNarrow.paths["/api/example"].get.responses["200"].content["application/json"].schema.properties.note.type = "string";
  resNarrow.paths["/api/example"].get.responses["200"].content["application/json"].schema.required.push("optionalTag");
  resNarrow.paths["/api/example"].get.responses["200"].content["application/json"].schema.properties.ratio.type = "integer";
  assert.deepEqual(detectBreakingChanges(sampleBase, resNarrow), []);

  // Non-breaking: additive path, optional parameter, refined GenericObject response
  const additive = structuredClone(sampleBase);
  additive.paths["/api/new"] = { get: { operationId: "get_new", responses: { "200": { description: "OK" } } } };
  additive.paths["/api/example"].get.parameters.push({ name: "limit", in: "query", required: false, schema: { type: "integer" } });
  additive.paths["/api/opaque"].get.responses["200"].content["application/json"].schema = {
    type: "object",
    required: ["ok"],
    properties: { ok: { type: "boolean" } },
  };
  assert.deepEqual(detectBreakingChanges(sampleBase, additive), []);
});

test("OpenAPI breaking-change CLI honors explicit approval override independently of origin/main", () => {
  const dir = mkdtempSync(join(tmpdir(), "uc-breaking-"));
  const baseFile = join(dir, "base.yaml");
  const headFile = join(dir, "head.yaml");
  const script = resolve(root, "scripts/api/check-openapi-breaking.mjs");
  try {
    writeFileSync(baseFile, stringify({
      openapi: "3.1.0",
      paths: {
        "/api/item": {
          get: {
            operationId: "get_item",
            responses: {
              "200": {
                description: "OK",
                content: { "application/json": { schema: { type: "object", required: ["id"], properties: { id: { type: "string" } } } } },
              },
            },
          },
        },
      },
    }));
    writeFileSync(headFile, stringify({
      openapi: "3.1.0",
      paths: {
        "/api/item": {
          get: {
            operationId: "get_item",
            responses: {
              "200": {
                description: "OK",
                content: { "application/json": { schema: { type: "object", properties: { id: { type: ["string", "null"] } } } } },
              },
            },
          },
        },
      },
    }));

    const blocked = spawnSync(process.execPath, [script, "--base-file", baseFile, "--head-file", headFile], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ALLOW_BREAKING_API_CHANGE: "0" },
    });
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /FAILED/);

    const envApproved = spawnSync(process.execPath, [script, "--base-file", baseFile, "--head-file", headFile], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ALLOW_BREAKING_API_CHANGE: "1" },
    });
    assert.equal(envApproved.status, 0);
    assert.match(envApproved.stderr, /WARNING \(breaking-api-approved\)/);

    const flagApproved = spawnSync(process.execPath, [script, "--base-file", baseFile, "--head-file", headFile, "--allow-breaking"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ALLOW_BREAKING_API_CHANGE: "0" },
    });
    assert.equal(flagApproved.status, 0);
    assert.match(flagApproved.stderr, /WARNING \(breaking-api-approved\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Rollout #4: generated Wordsmith client and bundled Scalar docs align with canonical OpenAPI", () => {
  const client = read("src/lib/api/generated/client.ts");
  for (const symbol of [
    "getGetApiAdminAppCopyUrl",
    "getPutApiAdminAppCopyByCopyKeyUrl",
    "getGetApiContentAppCopyUrl",
    "GetApiAdminAppCopy200",
    "PutApiAdminAppCopyByCopyKeyBody",
    "GetApiContentAppCopy200",
  ]) {
    assert.ok(client.includes(symbol), `generated client missing symbol ${symbol}`);
  }
  assert.ok(client.includes("/api/admin/app-copy"));
  assert.ok(client.includes("/api/content/app-copy"));

  const buildDocsScript = read("scripts/fumadocs/build-docs.mjs");
  assert.ok(buildDocsScript.includes('cpSync(join(projectRoot, "docs", "api"), apiOut'));
  const smokeDocsScript = read("scripts/fumadocs/smoke-docs.mjs");
  assert.ok(smokeDocsScript.includes("api/reference.html"));
  assert.ok(smokeDocsScript.includes("api/openapi.yaml"));

  const adminAgents = read("admin-app/AGENTS.md");
  assert.ok(adminAgents.includes("api:toolchain:check"));
  assert.ok(adminAgents.includes("src/lib/api/generated/client.ts"));
});
