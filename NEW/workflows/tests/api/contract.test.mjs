import assert from "node:assert/strict";
import { test } from "node:test";
import { detectBreakingChanges } from "../../../api/scripts/check-openapi-breaking.mjs";
test("contract gate rejects deleting a documented operation", () => {
  const spec = { paths: { "/api/example": { get: { operationId: "example", responses: { "200": {} } } } } };
  assert.deepEqual(detectBreakingChanges(spec, structuredClone(spec)), []);
  assert.match(detectBreakingChanges(spec, { paths: {} }).join("\n"), /path removed/);
});
