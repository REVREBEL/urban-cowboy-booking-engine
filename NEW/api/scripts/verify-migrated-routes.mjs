#!/usr/bin/env node
// Cross-checks migrated Worker runtime routes against the canonical OpenAPI baseline
// and explicitly distinguishes migrated coverage from preserved legacy routes.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MIGRATED_BOOTSTRAP_ROUTES } from "../../worker/src/routes/bootstrap-manifest.ts";
import { parse } from "./lib/yaml.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const specText = readFileSync(resolve(root, "contracts/openapi.yaml"), "utf8");
const specBody = specText.split("\n").filter((l) => !l.startsWith("#")).join("\n");
const spec = parse(specBody);
const inventory = JSON.parse(readFileSync(resolve(root, "contracts/route-inventory.json"), "utf8"));

const specOps = new Set();
for (const [path, item] of Object.entries(spec?.paths ?? {})) {
  for (const method of Object.keys(item)) {
    if (method !== "parameters") specOps.add(`${method.toUpperCase()} ${path}`);
  }
}

const failures = [];
for (const route of MIGRATED_BOOTSTRAP_ROUTES) {
  const op = `${route.method.toUpperCase()} ${route.openapiPath}`;
  if (!specOps.has(op)) {
    failures.push(`Migrated route missing from canonical OpenAPI baseline: ${op}`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error("FAIL:", failure);
  process.exit(1);
}

const totalBaseline = specOps.size;
const migratedCount = MIGRATED_BOOTSTRAP_ROUTES.length;
const legacyRemaining = totalBaseline - migratedCount;
console.log(
  `  ok  migrated runtime routes match canonical OpenAPI (${migratedCount} migrated / ${legacyRemaining} preserved legacy baseline / ${totalBaseline} total in inventory=${inventory.routes.length} paths)`,
);
for (const route of MIGRATED_BOOTSTRAP_ROUTES) {
  console.log(`      migrated: ${route.method} ${route.openapiPath}`);
}
