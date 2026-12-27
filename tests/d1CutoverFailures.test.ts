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

test("cutover content routes fail explicitly when D1 is unavailable", async () => {
  const paths = [
    "/api/content/add-ons",
    "/api/content/buildings",
    "/api/content/locations",
    "/api/content/policy-language",
    "/api/content/rate-cards",
    "/api/content/room-type-reviews",
    "/api/content/site-settings",
  ];
  for (const path of paths) {
    const result = await runRequest({ method: "GET", path, env: { DB: undefined } });
    assert.equal(result.status, 503, path);
    assert.deepEqual(result.json, { error: "d1_not_configured" }, path);
  }
  assert.deepEqual(getRejectedWebflowRequests(), []);
});

test("Studio config fails explicitly when D1 is unavailable", async () => {
  const result = await runRequest({
    method: "GET",
    path: "/api/studio/config",
    env: { DB: undefined },
  });
  assert.equal(result.status, 503);
  assert.deepEqual(result.json, { error: "d1_not_configured" });
  assert.deepEqual(getRejectedWebflowRequests(), []);
});
