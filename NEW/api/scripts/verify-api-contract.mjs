#!/usr/bin/env node
// Static API contract validation, migrated from the archived canonical verifier.
// Live route discovery and D1 integration checks belong to the Worker migration.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "./lib/yaml.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const failures = [];
const passes = [];

function ok(name) { passes.push(name); }
function require_(condition, message) { if (!condition) failures.push(message); }
function check(name, fn) {
  try { const result = fn(); if (result === false) failures.push(name); else ok(name); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const specText = read("contracts/openapi.yaml");
const specBody = specText.split("\n").filter((l) => !l.startsWith("#")).join("\n");
let spec;
check("openapi.yaml parses as YAML", () => { spec = parse(specBody); });
check("openapi.yaml round-trips through the emitter", () => stringify(spec) === specBody);
check("openapi declares OpenAPI 3.1", () => /^3\.1\.\d+$/.test(spec?.openapi ?? ""));
check("openapi has info, paths and components", () => Boolean(spec?.info?.title && spec?.info?.version && spec?.paths && spec?.components?.schemas));
check("openapi declares JSON Schema 2020-12 dialect", () => spec?.jsonSchemaDialect?.includes("2020-12"));

const inventory = JSON.parse(read("contracts/route-inventory.json"));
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


for (const name of passes) console.log("  ok  " + name);
if (failures.length) {
  for (const failure of failures) console.error("  FAIL  " + failure);
  process.exitCode = 1;
}
