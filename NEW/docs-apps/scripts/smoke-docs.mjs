import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { resolveDocsBasePath } from "./base-path.mjs";
const out = join(import.meta.dirname, "../out");
const html = readFileSync(join(out, "index.html"), "utf8");
assert.match(html, /Urban Cowboy Component Library/);
assert.ok(statSync(join(out, "search-index.json")).size > 0);
const index = JSON.parse(readFileSync(join(out, "search-index.json"), "utf8"));
assert.ok(index && typeof index === "object");
const base = resolveDocsBasePath();
const assets = [...html.matchAll(/(?:src|href)="([^"]*\/_next\/static\/[^"]+)"/g)].map((m) => m[1]);
assert.ok(assets.length > 0, "Static framework assets must be present");
for (const asset of assets) {
  assert.ok(asset.startsWith(base + "/_next/static/"), "Incorrect base path: " + asset);
  assert.ok(statSync(join(out, asset.slice(base.length + 1))).size > 0);
}
console.log("Component documentation export, search index and base path verified.");
