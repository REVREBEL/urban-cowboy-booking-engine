// COW-217: guest content routes are D1-only and may not egress to Webflow.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const workerDir = new URL("../worker/", import.meta.url);

function workerFiles(dir: URL, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...workerFiles(new URL(`${entry.name}/`, dir), rel));
    else if (entry.name.endsWith(".ts")) out.push(rel);
  }
  return out;
}

const files = workerFiles(workerDir);
const readWorker = (path: string) => readFileSync(new URL(`worker/${path}`, root), "utf8");

test("Worker source contains no Webflow network client or API host", () => {
  const offenders = files.filter((path) =>
    /api(?:-cdn)?\.webflow\.com|fetchWebflow|webflowGetAllItems/i.test(readWorker(path)),
  );
  assert.deepEqual(offenders, [], `Webflow network code remains in Worker source: ${offenders.join(", ")}`);
});

test("Worker routes and environment contract contain no Webflow runtime bindings", () => {
  const runtimeFiles = [
    "worker/index.ts",
    "worker/mews/_lib.ts",
    "worker/guest-content.ts",
    "worker/content-adapters.ts",
    "worker/property-settings.ts",
    "worker/add-on-adapter.ts",
    "worker/rate-cards-admin.ts",
    "worker/content-routes.ts",
    "cloudflare.config.ts",
    "wrangler.toml",
    "scripts/dev-worker.mjs",
    "scripts/deploy-worker.mjs",
  ];
  const offenders = runtimeFiles.filter((path) =>
    /\bWEBFLOW_(?:CMS_API_TOKEN|SITE_ID|[A-Z_]*COLLECTION_ID|LOCATION_ITEM_ID|CONTENT_CACHE)\b|\bCONTENT_SOURCE(?:_[A-Z_]+)?\b|\bPHOTO_HOTSPOT_SOURCE\b/.test(
      readFileSync(new URL(path, root), "utf8"),
    ),
  );
  assert.deepEqual(offenders, [], `Webflow runtime configuration remains: ${offenders.join(", ")}`);
});

test("Worker entrypoint does not import provider handlers, clients, or shadow egress", () => {
  const entrypoint = readWorker("index.ts");
  assert.doesNotMatch(entrypoint, /from ["'][^"']*webflow\//i);
  assert.doesNotMatch(entrypoint, /photo-source-webflow/);
  assert.doesNotMatch(entrypoint, /shadow-read/);
});

test("captured-export photo adapter is offline tooling, not a runtime provider", () => {
  const adapter = readWorker("photo-source-webflow.ts");
  assert.doesNotMatch(adapter, /api(?:-cdn)?\.webflow\.com|fetch\s*\(/i);
  assert.match(adapter, /webflow-cms:captured/);
});
