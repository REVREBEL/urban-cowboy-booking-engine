// COW-186: Squarespace Products API v2 adapter verification.
// Verifies the async 202 upload flow, status polling, ProductListResponseV2
// unwrapping, dimension parsing, error mapping and the backfill plan builder.
import assert from "node:assert/strict";
import test from "node:test";
import {
  createSquarespaceClient,
  parseSquarespaceDimensions,
  parseSquarespaceImageStatus,
  SquarespaceError,
  DEFAULT_SQUARESPACE_API_BASE_URL,
  parseServiceProductsPage,
  buildSquarespaceProductMappingPlan,
  renderSquarespaceMappingSql,
} from "../worker/squarespace-products.ts";

const ENV = { SQUARESPACE_API_KEY: "sqsp-test-key" };

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

/** Minimal recorded fetch: matches method+path, returns a queued JSON body. */
function fakeFetch(
  routes: Array<{ method: string; path: string; status: number; body: unknown; headers?: Record<string, string> }>,
) {
  const calls: Array<{ url: string; method: string; headers: Headers; body?: unknown }> = [];
  const impl: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, headers: new Headers(init?.headers), body: init?.body });
    const route = routes.find((entry) => entry.method === method && url === `${DEFAULT_SQUARESPACE_API_BASE_URL}${entry.path}`);
    if (!route) return new Response(JSON.stringify({ error: "no route" }), { status: 404 });
    return new Response(route.body == null ? null : JSON.stringify(route.body), {
      status: route.status,
      headers: { "content-type": "application/json", ...(route.headers ?? {}) },
    });
  };
  return { impl, calls };
}

test("client requires SQUARESPACE_API_KEY", () => {
  assert.throws(() => createSquarespaceClient({}), (error: unknown) => {
    assert.ok(error instanceof SquarespaceError);
    assert.equal(error.code, "not_configured");
    return true;
  });
});

test("uploadProductImage posts multipart with auth and user-agent, returns the 202 imageId", async () => {
  const { impl, calls } = fakeFetch([
    { method: "POST", path: "/v2/commerce/products/prod-1/images", status: 202, body: { imageId: "img-1" } },
  ]);
  const client = createSquarespaceClient(ENV, impl);
  const result = await client.uploadProductImage("prod-1", {
    bytes: JPEG_BYTES,
    filename: "porch.jpg",
    mimeType: "image/jpeg",
  });
  assert.equal(result.imageId, "img-1");
  const call = calls[0];
  assert.equal(call.method, "POST");
  assert.equal(call.headers.get("Authorization"), "Bearer sqsp-test-key");
  // Required by the v2 spec alongside Authorization.
  assert.ok(call.headers.get("User-Agent"));
  assert.ok(call.body instanceof FormData);
  const file = (call.body as FormData).get("file");
  assert.ok(file instanceof File);
  assert.equal((file as File).name, "porch.jpg");
});

test("upload maps provider failures to actionable error codes", async () => {
  const cases: Array<{ status: number; body: unknown; code: string; retryAfter?: string }> = [
    { status: 401, body: { message: "unauthorized" }, code: "auth_failed" },
    { status: 409, body: { message: "too many images" }, code: "image_limit_reached" },
    { status: 429, body: {}, code: "rate_limited", retryAfter: "3", headers: { "retry-after": "3" } },
    { status: 500, body: { message: "boom" }, code: "provider_error" },
  ];
  for (const route of cases) {
    const { impl } = fakeFetch([
      { method: "POST", path: "/v2/commerce/products/prod-1/images", status: route.status, body: route.body, headers: route.headers },
    ]);
    const client = createSquarespaceClient(ENV, impl);
    await assert.rejects(
      () => client.uploadProductImage("prod-1", { bytes: JPEG_BYTES, filename: "x.jpg", mimeType: "image/jpeg" }),
      (error: unknown) => {
        assert.ok(error instanceof SquarespaceError, `${route.status} should raise SquarespaceError`);
        assert.equal((error as SquarespaceError).code, route.code);
        if (route.retryAfter) assert.equal((error as SquarespaceError).retryAfterMs, 3000);
        return true;
      },
    );
  }
});

test("network failures become SquarespaceError with network_error code", async () => {
  const impl = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  const client = createSquarespaceClient(ENV, impl);
  await assert.rejects(
    () => client.uploadProductImage("prod-1", { bytes: JPEG_BYTES, filename: "x.jpg", mimeType: "image/jpeg" }),
    (error: unknown) => {
      assert.ok(error instanceof SquarespaceError);
      assert.equal((error as SquarespaceError).code, "network_error");
      return true;
    },
  );
});

test("upload response without an image id is rejected", async () => {
  const { impl } = fakeFetch([
    { method: "POST", path: "/v2/commerce/products/prod-1/images", status: 202, body: {} },
  ]);
  const client = createSquarespaceClient(ENV, impl);
  await assert.rejects(
    () => client.uploadProductImage("prod-1", { bytes: JPEG_BYTES, filename: "x.jpg", mimeType: "image/jpeg" }),
    (error: unknown) => {
      assert.ok(error instanceof SquarespaceError);
      assert.equal((error as SquarespaceError).code, "invalid_response");
      return true;
    },
  );
});

test("image status polling parses known states and treats unknown as PROCESSING", () => {
  assert.equal(parseSquarespaceImageStatus({ status: "QUEUED" }), "QUEUED");
  assert.equal(parseSquarespaceImageStatus({ status: "PROCESSING" }), "PROCESSING");
  assert.equal(parseSquarespaceImageStatus({ status: "READY" }), "READY");
  assert.equal(parseSquarespaceImageStatus({ status: "ERROR" }), "ERROR");
  assert.equal(parseSquarespaceImageStatus({ imageStatus: "READY" }), "READY");
  assert.equal(parseSquarespaceImageStatus({}), "PROCESSING");
  assert.equal(parseSquarespaceImageStatus(null), "PROCESSING");
  assert.equal(parseSquarespaceImageStatus({ status: "SOMETHING_NEW" }), "PROCESSING");
});

test("fetchProductImage unwraps ProductListResponseV2 and reads originalSize", async () => {
  const { impl, calls } = fakeFetch([
    {
      method: "GET",
      path: "/v2/commerce/products/prod-1",
      status: 200,
      body: {
        products: [
          { id: "prod-other", images: [] },
          {
            id: "prod-1",
            images: [
              { id: "img-other", url: "https://images.squarespace-cdn.com/other.jpg" },
              {
                id: "img-1",
                url: "https://images.squarespace-cdn.com/v1/img-1.jpg",
                altText: "Porch",
                orderIndex: 2,
                originalSize: { width: 2500, height: 1667 },
              },
            ],
          },
        ],
      },
    },
  ]);
  const client = createSquarespaceClient(ENV, impl);
  const image = await client.fetchProductImage("prod-1", "img-1");
  assert.equal(image.url, "https://images.squarespace-cdn.com/v1/img-1.jpg");
  assert.equal(image.altText, "Porch");
  assert.equal(image.orderIndex, 2);
  assert.equal(image.width, 2500);
  assert.equal(image.height, 1667);
  assert.equal(calls[0].headers.get("Authorization"), "Bearer sqsp-test-key");
  assert.ok(calls[0].headers.get("User-Agent"));
});

test("fetchProductImage fails closed when the product or image is absent", async () => {
  const { impl } = fakeFetch([
    { method: "GET", path: "/v2/commerce/products/prod-1", status: 200, body: { products: [] } },
  ]);
  const client = createSquarespaceClient(ENV, impl);
  await assert.rejects(() => client.fetchProductImage("prod-1", "img-1"), (error: unknown) => {
    assert.ok(error instanceof SquarespaceError);
    assert.equal((error as SquarespaceError).code, "not_found");
    return true;
  });
});

test("originalSize accepts string and numeric shapes and degrades to null", () => {
  assert.deepEqual(parseSquarespaceDimensions({ width: "2500", height: "1667" }), { width: 2500, height: 1667 });
  assert.deepEqual(parseSquarespaceDimensions("2500x1667"), { width: 2500, height: 1667 });
  assert.deepEqual(parseSquarespaceDimensions("2500×1667"), { width: 2500, height: 1667 });
  assert.deepEqual(parseSquarespaceDimensions({ width: 0, height: -1 }), { width: null, height: null });
  assert.deepEqual(parseSquarespaceDimensions(null), { width: null, height: null });
});

test("backfill parser reads variants/SKUs and cursor from a products page", () => {
  const page = parseServiceProductsPage({
    products: [
      { id: "prod-1", name: "Lodge Suite", variants: [{ sku: "mews-lodge-1" }] },
      { id: "prod-2", name: "Tub", sku: "mews-tub-1", variants: [{ sku: "" }] },
      { name: "no id" },
    ],
    pagination: { cursor: "next" },
  });
  assert.equal(page.cursor, "next");
  // Entries without an id are skipped entirely; the top-level sku field and
  // blank variant SKUs both feed the same set.
  assert.deepEqual(page.products.map((product) => product.skus), [["mews-lodge-1"], ["mews-tub-1"]]);
});

test("mapping plan matches rooms by SKU exactly and reports the rest", () => {
  const plan = buildSquarespaceProductMappingPlan("urban-cowboy",
    [
      { id: "room-lodge", name: "Lodge Suite", mewsSku: "mews-lodge-1" },
      { id: "room-none", name: "Unlinked", mewsSku: null },
      { id: "room-missing", name: "Missing", mewsSku: "mews-absent" },
      { id: "room-ambiguous", name: "Ambiguous", mewsSku: "mews-dup" },
    ],
    [
      { id: "prod-1", name: "Lodge Suite product", skus: ["mews-lodge-1"] },
      { id: "prod-2", name: "Dup A", skus: ["mews-dup"] },
      { id: "prod-3", name: "Dup B", skus: ["mews-dup"] },
      { id: "prod-4", name: "Unclaimed", skus: ["mews-other"] },
    ]);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].squarespaceProductId, "prod-1");
  const reasons = plan.unresolvedRooms.map((room) => room.reason);
  assert.ok(reasons[0].includes("no mews_room_category_id"));
  assert.ok(reasons[1].includes("no SERVICE product"));
  assert.ok(reasons[2].includes("ambiguous"));
  assert.deepEqual(
    plan.unmappedProducts.map((product) => product.squarespaceProductId),
    ["prod-2", "prod-3", "prod-4"],
  );
  const sql = renderSquarespaceMappingSql(plan);
  assert.match(sql, /INSERT INTO squarespace_room_products/);
  assert.match(sql, /ON CONFLICT \(tenant_id, room_type_id\) DO UPDATE/);
});
