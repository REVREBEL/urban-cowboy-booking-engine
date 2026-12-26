import assert from "node:assert/strict";
import test from "node:test";
import { studioConfigRead } from "../worker/guest-content.ts";

test("Studio config returns explicit D1 errors without a D1 binding", async () => {
  let webflowAttempts = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (/webflow\.com/i.test(String(input))) webflowAttempts += 1;
    throw new Error("unexpected network request");
  }) as typeof fetch;
  try {
    const local = await studioConfigRead({
      env: {} as never,
      request: new Request("http://localhost:8787/api/studio/config?property=hotel"),
    });
    assert.equal(local.status, 503);
    assert.deepEqual(await local.json(), { error: "d1_not_configured" });

    const publicResponse = await studioConfigRead({
      env: {} as never,
      request: new Request("https://booking.example.com/api/studio/config?property=hotel"),
    });
    assert.equal(publicResponse.status, 503);
    assert.deepEqual(await publicResponse.json(), { error: "d1_not_configured" });
    assert.equal(webflowAttempts, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
