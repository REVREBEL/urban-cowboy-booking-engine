import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanupAuditHarness,
  getRejectedWebflowRequests,
  restoreFetchMock,
  runRequest,
} from "./lib/apiRouteAudit.mjs";

test.after(async () => {
  try {
    await cleanupAuditHarness();
  } finally {
    restoreFetchMock();
  }
});

test("room content preserves guest fields and maps descriptions/reviews to Mews category IDs", async () => {
  const result = await runRequest({ method: "GET", path: "/api/content/room-type-reviews" });
  assert.equal(result.status, 200);
  assert.equal(result.thrown, null);
  assert.deepEqual(Object.keys(result.json).sort(), [
    "amenities",
    "amenitySource",
    "descriptions",
    "galleries",
    "generatedAt",
    "hotspotSourceCount",
    "hotspots",
    "hotspotsByRoom",
    "reviews",
    "stale",
  ]);
  assert.deepEqual(result.json.descriptions["mews-cat-alpine"], {
    roomTypeId: "mews-cat-alpine",
    shortDescription: "Mountain view suite",
    longDescription: "A quiet alpine suite",
  });
  assert.deepEqual(result.json.hotspots, {});
  assert.equal(result.json.hotspotSourceCount, 1);
  assert.equal(result.json.stale, false);
  assert.equal(result.json.amenitySource, "d1-published");
  assert.deepEqual(getRejectedWebflowRequests(), []);
});

test("room content reports missing D1 explicitly instead of returning an empty success", async () => {
  const result = await runRequest({
    method: "GET",
    path: "/api/content/room-type-reviews",
    env: { DB: undefined },
  });
  assert.equal(result.status, 503);
  assert.deepEqual(result.json, { error: "d1_not_configured" });
  assert.deepEqual(getRejectedWebflowRequests(), []);
});
