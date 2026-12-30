import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { bootstrapOpenApi } from "../../../worker/src/index.ts";

test("unknown /api/* route fails explicitly with 404 not_found", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/does-not-exist"), {}, {});
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("bootstrap D1 routes fail closed with 503 when DB binding is missing", async () => {
  for (const path of [
    "/api/theme.css",
    "/api/engine-options/flags?include=image-config&scope=guest",
    "/api/content/site-settings",
    "/api/content/locations?cmsVersion=7",
    "/api/studio/config?property=hotel",
  ]) {
    const response = await worker.fetch(new Request(`https://example.test${path}`), {}, {});
    assert.equal(response.status, 503, `Expected 503 for ${path}`);
    assert.deepEqual(await response.json(), { error: "d1_not_configured" });
  }
});

test("bootstrap Mews hotel route fails closed with 503 when Mews bindings are missing", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/mews/hotel?lang=en"), {}, {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "mews_not_configured" });
});

test("Chanfana OpenAPI router exports cleanly", () => {
  assert.ok(bootstrapOpenApi);
});
