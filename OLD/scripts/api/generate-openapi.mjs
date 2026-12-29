#!/usr/bin/env node
// Generate docs/api/openapi.yaml (OpenAPI 3.1) from the canonical route
// inventory plus curated operation contracts.
//
//   node scripts/api/generate-openapi.mjs          # write docs/api/openapi.yaml
//   node scripts/api/generate-openapi.mjs --check  # fail if the file is stale
//
// Full parity with route-inventory.json is asserted here and again by
// verify-api-contract.mjs, so an undocumented route or a contract drift fails
// CI. Generated output is byte-for-byte reproducible (no timestamps).

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wordsmithOpenApi } from "../../worker/wordsmith-routes.ts";
import { stringify } from "./lib/yaml.mjs";
import {
  INFO, SERVERS, SECURITY_SCHEMES, PARAMETERS, SCHEMAS, RESPONSES,
  COMMON_ERROR_RESPONSES, OPERATION_DETAILS, TAGS,
} from "./lib/openapi-contract.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const INVENTORY = resolve(root, "docs/api/route-inventory.json");
const OUTPUT = resolve(root, "docs/api/openapi.yaml");
const check = process.argv.includes("--check");

const inventory = JSON.parse(readFileSync(INVENTORY, "utf8"));
const tagNames = new Set(TAGS.map(([name]) => name));
const usedOperationIds = new Set();

function operationId(method, path) {
  const base = `${method.toLowerCase()}_${path}`
    .replace(/\{([^}]+)\}/g, "_by_$1")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  let id = base;
  let n = 2;
  while (usedOperationIds.has(id)) id = `${base}_${n++}`;
  usedOperationIds.add(id);
  return id;
}

function pathParameters(path) {
  return [...path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({
    name,
    in: "path",
    required: true,
    description: `Captured path segment \`${name}\` from the Worker route pattern. URL-decoded by the routing layer.`,
    schema: { type: "string", minLength: 1 },
  }));
}

function defaultSecurity(route) {
  if (route.auth.startsWith("cloudflare-access")) return [{ cloudflareAccessAssertion: [] }];
  if (route.auth.startsWith("local-preview")) return [{ localPreviewMarker: [] }];
  return [];
}

function defaultParameters(route, pathParams) {
  const params = [...pathParams];
  if (route.scope.includes("location") || route.group === "guest-content") {
    params.push({ $ref: "#/components/parameters/location" });
  }
  if (route.group === "guest-content") params.push({ $ref: "#/components/parameters/property" });
  return params;
}

const MUTATIONS = new Set(["POST", "PUT", "PATCH"]);
const SUCCESS_SCHEMA = (method) => {
  if (method === "HEAD") return null;
  return { $ref: "#/components/schemas/GenericObject" };
};

function genericOperation(method, route, pathParams) {
  const success = SUCCESS_SCHEMA(method);
  const op = {
    operationId: operationId(method, route.path),
    tags: [route.group],
    summary: `${method} ${route.path}`,
    description: [
      `Handler-accurate route registered in ${route.source}.`,
      `Auth: ${route.auth}. Scope: ${route.scope}. Storage: ${route.storage}.`,
      route.notes ?? "",
      "The response body is domain-specific and owned by the referenced handler; see x-source and x-storage before assuming a shape.",
    ].filter(Boolean).join(" "),
    security: defaultSecurity(route),
    parameters: defaultParameters(route, pathParams),
    responses: {
      "200": success
        ? { description: "Successful response from the referenced handler.", content: { "application/json": { schema: success } } }
        : { description: "Successful response (headers only)." },
      ...COMMON_ERROR_RESPONSES,
    },
    "x-source": route.source,
    "x-sources": route.sources,
    "x-storage": route.storage,
    "x-scope": route.scope,
    "x-method-guard": route.methodGuard,
    "x-status": route.status,
    "x-availability": route.availability,
  };
  if (MUTATIONS.has(method)) {
    op.requestBody = {
      required: true,
      content: { "application/json": { schema: { $ref: "#/components/schemas/GenericObject" } } },
    };
  }
  if (route.notes) op["x-notes"] = route.notes;
  if (route.annotationReason) op["x-annotation-reason"] = route.annotationReason;
  return op;
}

function curatedOperation(method, route, pathParams, detail) {
  const op = {
    operationId: operationId(method, route.path),
    tags: [route.group],
    ...detail,
    parameters: [...pathParams, ...(detail.parameters ?? defaultParameters(route, []))]
      .filter((param, index, all) => {
        if ("$ref" in param) return all.findIndex((p) => p.$ref === param.$ref) === index;
        return all.findIndex((p) => p.name === param.name && p.in === param.in) === index;
      }),
    security: detail.security ?? defaultSecurity(route),
    responses: { ...detail.responses, ...COMMON_ERROR_RESPONSES },
    "x-source": route.source,
    "x-sources": route.sources,
    "x-storage": route.storage,
    "x-scope": route.scope,
    "x-method-guard": route.methodGuard,
    "x-status": route.status,
    "x-availability": route.availability,
  };
  if (route.notes) op["x-notes"] = route.notes;
  if (route.annotationReason) op["x-annotation-reason"] = route.annotationReason;
  return op;
}

/** Error codes actually returned by the Worker handlers. */
function workerErrorCodes() {
  const codes = new Set();
  const dir = resolve(root, "worker");
  // Walk subdirectories too (worker/mews/, worker/webflow/, ...) so the
  // documented error inventory is complete.
  const walk = (relative) => {
    for (const file of readdirSync(resolve(dir, relative), { withFileTypes: true })) {
      const next = relative ? `${relative}/${file.name}` : file.name;
      if (file.isDirectory()) { walk(next); continue; }
      if (!file.isFile() || !file.name.endsWith(".ts")) continue;
      const text = readFileSync(resolve(dir, next), "utf8");
      for (const match of text.matchAll(/json\(\{\s*error:\s*"([^"]+)"/g)) codes.add(match[1]);
      for (const match of text.matchAll(/\bfail\(\s*\d+\s*,\s*"([^"]+)"/g)) codes.add(match[1]);
    }
  };
  walk("");
  return [...codes].sort();
}

const runtimePaths = wordsmithOpenApi.schema.paths;
const runtimeOperations = new Set();
const paths = {};
for (const route of inventory.routes) {
  const pathParams = pathParameters(route.path);
  const item = { parameters: pathParams.length ? pathParams : undefined };
  for (const method of route.methods) {
    const key = method.toLowerCase();
    const detail = OPERATION_DETAILS[`${method} ${route.path}`];
    item[key] = detail
      ? curatedOperation(method, route, pathParams, detail)
      : genericOperation(method, route, pathParams);
    const runtime = runtimePaths[route.path]?.[key];
    if (runtimePaths[route.path] && !runtime) throw new Error(`Inventory method missing from runtime contract: ${method} ${route.path}`);
    if (runtime) {
      if (JSON.stringify(runtime.security) !== JSON.stringify(item[key].security)) throw new Error(`Runtime security metadata drift: ${method} ${route.path}`);
      item[key].parameters = runtime.parameters ?? [];
      item[key].responses = { ...runtime.responses, ...COMMON_ERROR_RESPONSES };
      if (runtime.requestBody) item[key].requestBody = runtime.requestBody;
      item[key]["x-contract-source"] = "worker/wordsmith-routes.ts";
      runtimeOperations.add(`${key} ${route.path}`);
    }
  }
  if (item.parameters === undefined) delete item.parameters;
  paths[route.path] = item;
}

for (const [path, operations] of Object.entries(runtimePaths)) {
  for (const method of Object.keys(operations)) {
    if (!runtimeOperations.has(`${method} ${path}`)) throw new Error(`Runtime contract missing from inventory: ${method} ${path}`);
  }
}
const errorCodes = workerErrorCodes();
const spec = {
  openapi: "3.1.0",
  info: { ...INFO, "x-canonical-inventory": "docs/api/route-inventory.json", "x-generator": "scripts/api/generate-openapi.mjs" },
  jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
  servers: SERVERS,
  security: [],
  tags: TAGS.map(([name, description]) => ({ name, description })),
  paths,
  components: {
    securitySchemes: SECURITY_SCHEMES,
    parameters: PARAMETERS,
    schemas: SCHEMAS,
    responses: RESPONSES,
  },
  "x-error-codes": errorCodes,
  "x-environments": inventory.environments,
  "x-nested-router": inventory.nestedRouter,
  "x-proxy-allowlist": inventory.proxyAllowlist,
};

// ---- Structural validation (OpenAPI 3.1) ---------------------------------

function assert(condition, message) {
  if (!condition) throw new Error(`OpenAPI validation failed: ${message}`);
}

assert(/^3\.1\.\d+$/.test(spec.openapi), "openapi must be 3.1.x");
assert(spec.info?.title && spec.info?.version, "info.title and info.version are required");
assert(spec.paths && Object.keys(spec.paths).length > 0, "paths must not be empty");
assert(spec.components?.schemas && spec.components?.securitySchemes, "components.schemas and securitySchemes are required");

const refs = [];
function collectRefs(node) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach(collectRefs); return; }
  for (const [k, v] of Object.entries(node)) {
    if (k === "$ref" && typeof v === "string") refs.push(v);
    else collectRefs(v);
  }
}
collectRefs(spec);

function resolveRef(ref) {
  assert(ref.startsWith("#/"), `only local refs are supported: ${ref}`);
  let node = spec;
  for (const part of ref.slice(2).split("/")) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    node = node?.[key];
    if (node === undefined) return undefined;
  }
  return node;
}
for (const ref of refs) assert(resolveRef(ref) !== undefined, `unresolved $ref ${ref}`);

const operationIds = new Set();
let operationCount = 0;
for (const [path, item] of Object.entries(spec.paths)) {
  assert(path.startsWith("/"), `path must start with /: ${path}`);
  const declared = new Set((item.parameters ?? []).filter((p) => p?.in === "path").map((p) => p.name));
  for (const param of [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1])) {
    assert(declared.has(param), `path parameter {${param}} is not declared on ${path}`);
  }
  for (const [method, op] of Object.entries(item)) {
    if (method === "parameters") continue;
    assert(["get", "head", "post", "put", "patch", "delete", "options", "trace"].includes(method), `invalid method ${method}`);
    operationCount += 1;
    assert(op.operationId && !operationIds.has(op.operationId), `duplicate or missing operationId on ${method.toUpperCase()} ${path}`);
    operationIds.add(op.operationId);
    assert(op.responses && Object.keys(op.responses).length, `missing responses on ${method.toUpperCase()} ${path}`);
    assert(op.tags?.every((tag) => tagNames.has(tag)), `unknown tag on ${method.toUpperCase()} ${path}`);
    assert(Array.isArray(op.security), `security must be an array on ${method.toUpperCase()} ${path}`);
    for (const requirement of op.security) {
      for (const name of Object.keys(requirement)) assert(SECURITY_SCHEMES[name], `unknown security scheme ${name}`);
    }
    assert(op["x-source"], `missing x-source on ${method.toUpperCase()} ${path}`);
  }
}

// ---- Parity with the canonical inventory ----------------------------------
const specOps = new Set();
for (const [path, item] of Object.entries(spec.paths)) {
  for (const method of Object.keys(item)) if (method !== "parameters") specOps.add(`${method.toUpperCase()} ${path}`);
}
const inventoryOps = new Set(inventory.routes.flatMap((r) => r.methods.map((m) => `${m} ${r.path}`)));
assert(specOps.size === inventoryOps.size, `operation count mismatch: spec ${specOps.size}, inventory ${inventoryOps.size}`);
for (const op of inventoryOps) assert(specOps.has(op), `undocumented route in spec: ${op}`);
for (const op of specOps) assert(inventoryOps.has(op), `contract drift (spec only): ${op}`);

const header = [
  "# Canonical Urban Cowboy API contract (OpenAPI 3.1).",
  "# GENERATED FILE — do not edit by hand.",
  "# Regenerate: node scripts/api/generate-openapi.mjs",
  "# Verify:     node scripts/api/verify-api-contract.mjs",
  "",
].join("\n");
const output = header + stringify(spec);

if (check) {
  let current = "";
  try { current = readFileSync(OUTPUT, "utf8"); } catch { current = ""; }
  if (current !== output) {
    console.error("OpenAPI specification is stale or invalid. Run: node scripts/api/generate-openapi.mjs");
    process.exit(1);
  }
  console.log(`OpenAPI specification is current (${Object.keys(spec.paths).length} paths, ${operationCount} operations, ${errorCodes.length} error codes).`);
  process.exit(0);
}

writeFileSync(OUTPUT, output);
console.log(`Wrote ${OUTPUT} (${Object.keys(spec.paths).length} paths, ${operationCount} operations, ${errorCodes.length} error codes).`);
