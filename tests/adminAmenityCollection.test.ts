import assert from "node:assert/strict";
import test from "node:test";
import { createDashboardApi } from "../src/dashboard/api.ts";
import { scopeAmenityApi } from "../admin-app/lib/amenity-collection.ts";

const highlights = { slug: "highlights", label: "Highlights", filterCategories: ["Property"] };
const benefits = { slug: "amenities", label: "The Benefits", filterCategories: ["Rooms"] };

test("scoped catalog API filters actual response records and rejects invalid creation before network writes", async () => {
  const records = [
    ...["rooms", "property", "outlet", "location", "other"].map(categoryId => ({ id: categoryId, categoryId })),
    { id: "snake", category_id: "rooms" }, { id: "missing" }, { id: "unknown", categoryId: "unknown" },
    { id: "empty", categoryId: " " }, { id: "unclassified", categoryId: null },
    { id: "alias-only", code: "rooms" },
  ];
  const writes: unknown[] = [];
  const raw = createDashboardApi({ fetchImpl: async (_url, init) => {
    if (init?.method === "POST") {
      writes.push(JSON.parse(String(init.body)));
      return Response.json({ id: "created" }, { status: 201 });
    }
    assert.equal(_url, "/api/admin/amenities-features");
    return Response.json({ items: records });
  } });
  const h = scopeAmenityApi(raw, highlights);
  const b = scopeAmenityApi(raw, benefits);
  assert.deepEqual((await h.getAdminAmenities<{id: string}>()).map(x => x.id), ["property"]);
  assert.deepEqual((await b.getAdminAmenities<{id: string}>()).map(x => x.id), ["rooms", "snake"]);
  const endpoint = "/api/admin/amenities-features";
  for (const invalid of ["rooms", "outlet", "location", "other", "", null, undefined, "unknown"]) {
    await assert.rejects(h.post(endpoint, { categoryId: invalid }), /Invalid category/);
  }
  for (const invalid of ["property", "outlet", "location", "other"]) {
    await assert.rejects(b.post(endpoint, { categoryId: invalid }), /Invalid category/);
  }
  await assert.rejects(b.post(endpoint, null), /Invalid category/);
  assert.deepEqual(writes, []);
  for (const categoryId of ["property"]) {
    assert.deepEqual(await h.post(endpoint, { categoryId, name: "Feature" }), { id: "created" });
  }
  await b.post(endpoint, { categoryId: "rooms", name: "Room feature" });
  assert.deepEqual(writes, [
    ...["property"].map(categoryId => ({ categoryId, name: "Feature" })),
    { categoryId: "rooms", name: "Room feature" },
  ]);
  assert.equal(records.length, 11);
});
