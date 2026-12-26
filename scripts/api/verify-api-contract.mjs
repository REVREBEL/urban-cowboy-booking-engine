#!/usr/bin/env node
// CI gate for COW-211: specification validity, undocumented routes, contract
// drift, admin-proxy consistency, source references and false-success fallback
// behaviour. Runs with node builtins only (no install step required).
//
//   node scripts/api/verify-api-contract.mjs
//
// Exit code 0 = all checks pass; anything else lists every failure found.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "./lib/yaml.mjs";
import { extractRoutes, readSources, parseProxyAllowlist, isProxyAllowed } from "./lib/route-extractor.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const failures = [];
const passes = [];

function ok(name) { passes.push(name); }
function require_(condition, message) { if (!condition) failures.push(message); }
function check(name, fn) {
  try { const result = fn(); if (result === false) failures.push(name); else ok(name); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

// ---------------------------------------------------------------------------
// 1. Regeneration checks (route inventory, spec, matrix are reproducible)
// ---------------------------------------------------------------------------
for (const script of [
  "scripts/api/generate-route-inventory.mjs",
  "scripts/api/generate-openapi.mjs",
  "scripts/api/generate-route-matrix.mjs",
]) {
  const name = `regeneration: ${script}`;
  try {
    execFileSync(process.execPath, [resolve(root, script), "--check"], { cwd: root, stdio: "pipe" });
    ok(name);
  } catch (error) {
    failures.push(`${name}: ${error.stderr?.toString().trim() || error.message}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Specification validity: YAML parse + OpenAPI 3.1 structure
// ---------------------------------------------------------------------------
const specText = read("docs/api/openapi.yaml");
const specBody = specText.split("\n").filter((l) => !l.startsWith("#")).join("\n");
let spec;
check("openapi.yaml parses as YAML", () => { spec = parse(specBody); });
check("openapi.yaml round-trips through the emitter", () => stringify(spec) === specBody);
check("openapi declares OpenAPI 3.1", () => /^3\.1\.\d+$/.test(spec?.openapi ?? ""));
check("openapi has info, paths and components", () => Boolean(spec?.info?.title && spec?.info?.version && spec?.paths && spec?.components?.schemas));
check("openapi declares JSON Schema 2020-12 dialect", () => spec?.jsonSchemaDialect?.includes("2020-12"));

const inventory = JSON.parse(read("docs/api/route-inventory.json"));
const specPaths = Object.keys(spec?.paths ?? {});
const specOps = new Set();
for (const [path, item] of Object.entries(spec?.paths ?? {})) {
  for (const method of Object.keys(item)) if (method !== "parameters") specOps.add(`${method.toUpperCase()} ${path}`);
}
const inventoryOps = new Set(inventory.routes.flatMap((r) => r.methods.map((m) => `${m} ${r.path}`)));

check("spec operation count matches inventory", () => specOps.size === inventoryOps.size);
check("no undocumented routes (inventory ⊄ spec)", () => [...inventoryOps].every((op) => specOps.has(op)));
check("no contract drift (spec ⊄ inventory)", () => [...specOps].every((op) => inventoryOps.has(op)));
check("spec paths match inventory paths", () => specPaths.length === inventory.counts.paths);

check("all $refs resolve", () => {
  const refs = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    for (const [k, v] of Object.entries(node)) { if (k === "$ref") refs.push(v); else walk(v); }
  };
  walk(spec);
  const missing = refs.filter((ref) => {
    if (!ref.startsWith("#/")) return true;
    return ref.slice(2).split("/").reduce((node, part) => node?.[part.replace(/~1/g, "/").replace(/~0/g, "~")], spec) === undefined;
  });
  require_(missing.length === 0, `unresolved $refs: ${missing.join(", ")}`);
  return missing.length === 0;
});

check("every operation has responses, a unique operationId and a source ref", () => {
  const seen = new Set();
  let good = true;
  for (const [path, item] of Object.entries(spec?.paths ?? {})) {
    for (const [method, op] of Object.entries(item)) {
      if (method === "parameters") continue;
      if (!op.responses || !Object.keys(op.responses).length || !op.operationId || seen.has(op.operationId) || !op["x-source"]) { good = false; require_(false, `incomplete operation ${method.toUpperCase()} ${path}`); }
      seen.add(op.operationId);
    }
  }
  return good;
});

check("every path template parameter is declared", () => {
  let good = true;
  for (const [path, item] of Object.entries(spec?.paths ?? {})) {
    const declared = new Set((item.parameters ?? []).filter((p) => p?.in === "path").map((p) => p.name));
    for (const [, name] of path.matchAll(/\{([^}]+)\}/g)) {
      if (!declared.has(name)) { good = false; require_(false, `{${name}} on ${path} is not a declared path parameter`); }
    }
  }
  return good;
});

// ---------------------------------------------------------------------------
// 3. Live route discovery vs the checked-in contract (independent of generators)
// ---------------------------------------------------------------------------
check("live route discovery matches the canonical inventory", () => {
  const { workerSource, proxySource } = readSources();
  const { entries } = extractRoutes(workerSource, proxySource);
  const live = new Set(entries.flatMap((e) => e.methods.map((m) => `${m} ${e.path}`)));
  const documented = new Set(inventory.routes.flatMap((r) => r.methods.map((m) => `${m} ${r.path}`)));
  const undocumented = [...live].filter((op) => !documented.has(op));
  const drifted = [...documented].filter((op) => !live.has(op));
  require_(undocumented.length === 0, `undocumented routes found in source: ${undocumented.join(", ")}`);
  require_(drifted.length === 0, `contract drift (documented but not in source): ${drifted.join(", ")}`);
  return undocumented.length === 0 && drifted.length === 0;
});

check("admin proxy allowlist matches inventory", () => {
  const { proxySource } = readSources();
  const proxy = parseProxyAllowlist(proxySource);
  require_(JSON.stringify(proxy.prefixes) === JSON.stringify(inventory.proxyAllowlist.prefixes), "ALLOWED_PREFIXES changed without regenerating the contract");
  require_(JSON.stringify([...proxy.exact].sort()) === JSON.stringify([...inventory.proxyAllowlist.exactPaths].sort()), "ALLOWED_EXACT_PATHS changed without regenerating the contract");
  require_(proxy.hasIconPattern === inventory.proxyAllowlist.publicIconRegex, "public icon regex changed without regenerating the contract");
  for (const route of inventory.routes) {
    require_(route.adminProxy === isProxyAllowed(route.path, proxy), `adminProxy flag is stale for ${route.path}`);
  }
  return true;
});

// ---------------------------------------------------------------------------
// 4. Source references still point at real files/lines
// ---------------------------------------------------------------------------
check("source references resolve to existing files and lines", () => {
  const refs = new Set();
  for (const route of inventory.routes) for (const source of route.sources) refs.add(source);
  refs.add(inventory.generator);
  refs.add(inventory.canonicalSpec);
  const lineCounts = new Map();
  for (const ref of refs) {
    if (!/:\d+$/.test(ref)) { require_(existsSync(resolve(root, ref)), `missing referenced file ${ref}`); continue; }
    const [file, lineText] = ref.split(/:(?=\d+$)/);
    const path = resolve(root, file);
    if (!existsSync(path)) { require_(false, `missing referenced file ${file}`); continue; }
    if (!lineCounts.has(file)) lineCounts.set(file, read(file).split("\n").length);
    require_(Number(lineText) <= lineCounts.get(file), `stale source reference ${ref} (file has ${lineCounts.get(file)} lines)`);
  }
  return true;
});

// ---------------------------------------------------------------------------
// 5. No false-success fallback / explicit errors for unknown routes
// ---------------------------------------------------------------------------
const workerIndex = read("worker/index.ts");
const apiProxy = read("admin-app/lib/api-proxy.ts");

check("unknown Mews routes return an explicit 404", () => /ROUTES\[match\[1\]\]\?\.\[request\.method\.toUpperCase\(\)\][\s\S]{0,160}not_found/.test(workerIndex));
check("Worker falls through to ASSETS, never a fabricated success", () => /return env\.ASSETS\.fetch\(request\);/.test(workerIndex));

check("unmatched /api/* paths return an explicit 404 before the ASSETS fallback", () => {
  const apiFallback = workerIndex.indexOf('if (decodedPathname.startsWith("/api"))');
  const assetsFallback = workerIndex.lastIndexOf("return env.ASSETS.fetch(request);");
  require_(apiFallback > 0, "worker/index.ts is missing the explicit unmatched /api/* 404 guard");
  require_(assetsFallback > apiFallback, "the explicit /api/* 404 guard must run before the ASSETS fallback");
  require_(/decodedPathname\.startsWith\("\/api"\)\)\s*\{\s*return json\(\{\s*error:\s*"not_found"\s*\},\s*404\)/.test(workerIndex), "the /api prefix guard must return { error: \"not_found\" } with 404");
  require_(/decodedPathname = decodeURIComponent\(url\.pathname\)/.test(workerIndex), "the /api/* guard must catch percent-encoded API paths");
  const guarded = [
    [/if \(url\.pathname === "\/api\/admin\/references"\) \{\s*if \(request\.method !== "GET"\)/, "/api/admin/references"],
    [/if \(url\.pathname === "\/api\/admin\/property-scope"\) \{\s*if \(request\.method !== "GET"\)/, "/api/admin/property-scope"],
    [/if \(locationPublishBundle\) \{\s*if \(request\.method !== "POST"\)/, "/api/admin/property-editor/locations/{locationId}/publish"],
    [/if \(propertyEditorRecord\) \{\s*if \(request\.method !== "GET"\)/, "/api/admin/property-editor/{kind}/{entityId}"],
    [/if \(adminInstagramPostStatus\) \{\s*if \(request\.method !== "POST"\)/, "/api/admin/instagram-posts/{postId}/status"],
  ];
  for (const [pattern, label] of guarded) {
    require_(pattern.test(workerIndex), `${label} must reject unsupported methods explicitly instead of falling through to ASSETS`);
  }
  return true;
});
check("admin proxy rejects disallowed paths explicitly", () => /isAllowedDashboardApiPath/.test(apiProxy) && /jsonError\(404, "not_found"\)/.test(apiProxy));
check("admin proxy rejects disallowed methods explicitly", () => /jsonError\(405, "method_not_allowed"/.test(apiProxy));

const FALSE_SUCCESS_SOURCES = [
  "worker/index.ts",
  "admin-app/lib/api-proxy.ts",
  "admin-app/app/api/[...path]/route.ts",
  "scripts/import-svg-icons.mjs",
];
check("no fabricated/mock success in API routing or proxy layers", () => {
  let good = true;
  for (const file of FALSE_SUCCESS_SOURCES) {
    const text = read(file);
    const hits = [];
    for (const [index, line] of text.split("\n").entries()) {
      if (/mock|simulat|fallback|placeholder/i.test(line) && /(?:ok|success)\s*:\s*true|\{ ?success: ?true/i.test(line)) hits.push(`${file}:${index + 1}`);
      if (/(?:json|Response\.json)\(\{\s*(?:ok|success):\s*true/.test(line)) hits.push(`${file}:${index + 1}`);
    }
    for (const hit of hits) { good = false; require_(false, `possible false-success response at ${hit}`); }
  }
  return good;
});

check("error handlers do not swallow failures into success", () => {
  // A `catch` block in an API handler must not return a success-shaped body.
  const files = [
    ...readdirSync(resolve(root, "worker")).filter((f) => f.endsWith(".ts")).map((f) => `worker/${f}`),
    "admin-app/lib/api-proxy.ts",
    "admin-app/app/api/[...path]/route.ts",
    "scripts/import-svg-icons.mjs",
  ];
  let good = true;
  for (const file of files) {
    const text = read(file);
    // Multi-line catch blocks ... and single-line ones such as
    // `catch (e) { return { ok: true }; }`, which have no `\n }` terminator.
    const patterns = [
      /catch\s*(?:\([^)]*\))?\s*\{([\s\S]{0,4000}?)\n\s*\}/g,
      /catch\s*(?:\([^)]*\))?\s*\{([^}\n]*)\}/g,
    ];
    const seen = new Set();
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        if (!/(?:ok|success)\s*:\s*true/.test(match[1])) continue;
        const line = text.slice(0, match.index).split("\n").length;
        if (seen.has(line)) continue;
        seen.add(line);
        good = false;
        require_(false, `catch block returns a success-shaped body at ${file}:${line}`);
      }
    }
  }
  return good;
});

check("Scalar reference bundle is version-pinned and SRI-verified", () => {
  const html = read("docs/api/reference.html");
  const script = /<script src="(https:\/\/cdn\.jsdelivr\.net\/npm\/@scalar\/api-reference@[0-9.]+[^"]*)"[^>]*>/i.exec(html);
  require_(Boolean(script), "Scalar CDN script must pin an exact version");
  require_(/integrity="sha384-[A-Za-z0-9+/=]+"/.test(html), "Scalar CDN script must carry an SRI integrity hash");
  require_(/crossorigin="anonymous"/.test(html), "SRI on a cross-origin script requires crossorigin=anonymous");
  require_(/data-url="\.\/openapi\.yaml"/.test(html), "reference must load the canonical local spec");
  return true;
});

check("system-admin overlay still matches the Worker's nested-router guard", () => {
  // systemAdminRoute is a nested router; extractRoutes replaces its guard with
  // the curated NESTED_ROUTERS overlay. Fail if a second guard appears so a new
  // platform route cannot be silently dropped from the inventory.
  const guards = workerIndex.split("\n").filter((line) => /systemAdminRoute\(request, env\)/.test(line));
  require_(guards.length === 1, `expected exactly one systemAdminRoute guard in worker/index.ts, found ${guards.length}; update NESTED_ROUTERS in scripts/api/lib/route-extractor.mjs`);
  const nested = read(inventory.nestedRouter?.source ?? "worker/system-admin.ts");
  const digest = createHash("sha256").update(nested).digest("hex");
  require_(digest === inventory.nestedRouter?.sha256, "worker/system-admin.ts changed: review the NESTED_ROUTERS overlay in scripts/api/lib/route-extractor.mjs, then run pnpm run api:generate");
  // The overlay's path prefixes must still be present in the nested dispatch table.
  const overlay = inventory.routes.filter((r) => r.methodGuard === "nested-router");
  for (const route of overlay) {
    const prefix = route.path.split("/{")[0];
    require_(nested.includes(prefix), `system-admin.ts no longer dispatches ${route.path} (prefix ${prefix}); update NESTED_ROUTERS`);
  }
  // Dispatch-specific coverage: a NEW path or method inside the nested router
  // must fail verification even if the source hash was regenerated alongside it.
  const documentedPaths = new Set(overlay.map((r) => r.path));
  for (const match of nested.matchAll(/"(\/api\/admin\/system-[^"{}]+)"/g)) {
    const literal = match[1].replace(/\/$/, "");
    require_(documentedPaths.has(literal), `system-admin.ts dispatches an undocumented path ${literal}; update NESTED_ROUTERS`);
  }
  const documentedMethods = new Set(overlay.flatMap((r) => r.methods));
  for (const match of nested.matchAll(/\bmethod\s*===\s*"(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)"/g)) {
    require_(documentedMethods.has(match[1]), `system-admin.ts dispatches an undocumented method ${match[1]}; update NESTED_ROUTERS`);
  }
  return guards.length === 1 && digest === inventory.nestedRouter?.sha256;
});

check("SVG upload/check routes are explicitly flagged, not documented as functional", () => {
  const svgRoutes = [
    "/api/admin/media/upload", "/api/admin/icons/check", "/api/admin/icons",
    "/api/admin/icons/{iconId}/svg", "/api/icons/{iconId}.svg",
  ];
  let good = true;
  for (const path of svgRoutes) {
    const route = inventory.routes.find((r) => r.path === path);
    if (!route) { good = false; require_(false, `SVG route ${path} missing from inventory`); continue; }
    const item = spec.paths[path];
    if (!item) { good = false; require_(false, `SVG route ${path} missing from OpenAPI spec`); continue; }
    require_(Boolean(route.notes), `SVG route ${path} has no explicit availability note`);
    if (path !== "/api/icons/{iconId}.svg") {
      require_(route.availability.localPreview === "conditional", `SVG route ${path} local preview must be flagged conditional`);
      for (const op of Object.values(item)) {
        if (typeof op === "object" && op !== null && "x-availability" in op) {
          require_(op["x-availability"].localPreview === "conditional", `SVG operation ${path} hides its conditional local availability`);
        }
      }
    }
  }
  return good;
});

// ---------------------------------------------------------------------------
// 6. Deliverables present and discoverable
// ---------------------------------------------------------------------------
check("canonical API deliverables exist", () => {
  for (const file of [
    "docs/api/openapi.yaml", "docs/api/README.md", "docs/api/route-matrix.md",
    "docs/api/route-inventory.json", "docs/api/route-evidence.md", "docs/api/d1-audit-evidence.md", "docs/api/reference.html",
  ]) require_(existsSync(resolve(root, file)) && statSync(resolve(root, file)).size > 0, `missing or empty ${file}`);
  return true;
});

check("D1 audit evidence covers every D1-backed operation", () => {
  const evidence = read("docs/api/d1-audit-evidence.md");
  const d1Operations = inventory.routes
    .filter((route) => (route.storage ?? "").toLowerCase().includes("d1"))
    .flatMap((route) => route.methods.map((method) => ({ method, path: route.path })));
  let good = true;
  for (const { method, path } of d1Operations) {
    if (!evidence.includes(`| ${method} | \`${path}\` |`)) {
      good = false;
      require_(false, `D1 audit evidence omits ${method} ${path}`);
    }
  }
  require_(evidence.includes(`**${d1Operations.length} D1-backed operations**`), "D1 audit evidence operation count is stale");
  require_(/Structural audit failures: 0/.test(evidence), "D1 audit evidence must record zero structural audit failures");
  require_(/Partial coverage notice/.test(evidence), "D1 audit evidence must label generic coverage as partial");
  return good;
});

check("AGENTS.md points at the canonical contract and write/read-back verification", () => {
  const agents = read("AGENTS.md");
  require_(agents.includes("docs/api/openapi.yaml"), "AGENTS.md does not name the canonical contract");
  require_(/read-back|read back/i.test(agents), "AGENTS.md does not require write/read-back verification");
  require_(/route discovery|route inventory/i.test(agents), "AGENTS.md does not require route discovery");
  return true;
});

check("route matrix documents every path", () => {
  const matrix = read("docs/api/route-matrix.md");
  const missing = inventory.routes.filter((r) => !matrix.includes(`\`${r.path}\``)).map((r) => r.path);
  require_(missing.length === 0, `route matrix omits: ${missing.join(", ")}`);
  return missing.length === 0;
});

check("per-operation runtime evidence matrix covers every operation and unsupported environments", () => {
  const evidence = read("docs/api/route-evidence.md");
  let good = true;
  for (const route of inventory.routes) {
    for (const method of route.methods) {
      if (!evidence.includes(`| ${method} | \`${route.path}\` |`)) {
        good = false;
        require_(false, `evidence matrix omits ${method} ${route.path}`);
      }
    }
  }
  require_(/Unsupported environments and explicit failure boundaries/.test(evidence), "evidence matrix must document explicit unsupported environments");
  require_(/912 path\/method pairs/.test(evidence), "evidence matrix must reference the unsupported path/method matrix coverage");
  require_(/ASSETS fallthrough hits: 0/.test(evidence), "evidence matrix must record no ASSETS fallthrough");
  return good;
});

// ---------------------------------------------------------------------------
for (const name of passes) console.log(`  ok  ${name}`);
if (failures.length) {
  console.error(`\nAPI contract verification FAILED (${failures.length} issue${failures.length === 1 ? "" : "s"}):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`\nAPI contract verification passed (${passes.length} checks, ${inventory.counts.paths} paths, ${inventory.counts.operations} operations).`);
