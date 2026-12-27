// COW-212 independent persistence proof through the real Admin Portal proxy
// and bundled Worker against a migrated SQLite D1 fixture.
// Separate write and read-back checks assert canonical media rows and the
// existing media library read path, plus explicit errors for unsupported scopes.
import assert from "node:assert/strict";
import test from "node:test";
import { BOOKING_API_ORIGIN } from "../admin-app/lib/env.ts";
import { proxyDashboardRequest } from "../admin-app/lib/api-proxy.ts";
import {
  cleanupAuditHarness,
  createWorkerSession,
  restoreFetchMock,
  TOKENS,
} from "./lib/apiRouteAudit.mjs";

const ADMIN_ORIGIN = "https://admin.example";

test.after(async () => {
  try {
    await cleanupAuditHarness();
  } finally {
    restoreFetchMock();
  }
});

test("authenticated proxy CDN image sync persists to D1, reads back through the media library, and is idempotent", async () => {
  const previousBase = process.env.API_BASE_URL;
  const previousPreview = process.env.ADMIN_LOCAL_PREVIEW;
  const previousNodeEnv = process.env.NODE_ENV;
  let session: Awaited<ReturnType<typeof createWorkerSession>> | null = null;
  try {
    process.env.API_BASE_URL = BOOKING_API_ORIGIN;
    delete process.env.ADMIN_LOCAL_PREVIEW;
    process.env.NODE_ENV = "test";

    const activeSession = await createWorkerSession({
      env: { SQUARESPACE_API_KEY: "sqsp-proxy-proof-key" },
    });
    session = activeSession;
    // Inventory response controlled per test phase; JWKS stays on the audit mock.
    let inventory: Record<string, unknown[]> = {
      "sq-product-1": [
        {
          id: "img-proxy-1",
          url: "https://images.squarespace-cdn.com/v1/600/proxy-suite.jpg",
          altText: "Proxy suite",
          orderIndex: 0,
          originalSize: { width: 1600, height: 1000 },
        },
        {
          id: "img-proxy-2",
          url: "https://images.squarespace-cdn.com/v1/600/proxy-porch.jpg",
          altText: "Proxy porch",
          orderIndex: 1,
          originalSize: { width: 1400, height: 900 },
        },
      ],
    };
    const auditFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://api.squarespace.com/v2/commerce/products/")) {
        const ids = decodeURIComponent(url.replace("https://api.squarespace.com/v2/commerce/products/", "")).split(",");
        return new Response(JSON.stringify({
          products: ids.map((id) => ({ id, images: inventory[id] ?? [] })),
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return auditFetch(input as any, init);
    }) as typeof fetch;

    const proxy = (request: Request, assertion = TOKENS.admin) =>
      proxyDashboardRequest(request, assertion ?? "", {
        fetchImpl: (input, init) => activeSession.fetch(new Request(input, init)),
      });
    const syncRequest = () => proxy(new Request(`${ADMIN_ORIGIN}/api/admin/data-sync/cdn-images`, {
      method: "POST",
      headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({}),
    }));

    // Unsupported scope: property-restricted viewer cannot trigger sync.
    const forbidden = await proxy(
      new Request(`${ADMIN_ORIGIN}/api/admin/data-sync/cdn-images`, {
        method: "POST",
        headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      TOKENS.viewer,
    );
    assert.ok([401, 403].includes(forbidden.status));
    assert.ok((await forbidden.json()).error);

    // Write through proxy -> bundled Worker -> D1.
    const first = await syncRequest();
    assert.equal(first.status, 200);
    const firstBody = await first.json() as any;
    assert.equal(firstBody.provider, "squarespace");
    assert.equal(firstBody.counts.added, 2);
    assert.equal(firstBody.counts.failed, 0);

    // Independent read-back through the existing media library read path.
    const library = await proxy(new Request(`${ADMIN_ORIGIN}/api/admin/media`));
    assert.equal(library.status, 200);
    const libraryBody = await library.json() as any;
    const items = Array.isArray(libraryBody) ? libraryBody : libraryBody.items ?? [];
    const ids = items.map((item: any) => item.id ?? item.mediaAssetId);
    const proxy1Id = (firstBody.items.added.find((i: any) => i.providerId === "img-proxy-1") as any).mediaAssetId as string;
    const proxy2Id = (firstBody.items.added.find((i: any) => i.providerId === "img-proxy-2") as any).mediaAssetId as string;
    assert.ok(ids.includes(proxy1Id), "new image surfaced through GET /api/admin/media");
    assert.ok(ids.includes(proxy2Id));
    const dbRow = activeSession.db.prepare(
      "SELECT squarespace_asset_id, squarespace_url FROM media_assets WHERE id = ?",
    ).get(proxy1Id) as { squarespace_asset_id: string; squarespace_url: string };
    assert.equal(dbRow.squarespace_asset_id, "img-proxy-1");
    assert.equal(dbRow.squarespace_url, "https://images.squarespace-cdn.com/v1/600/proxy-suite.jpg");

    // Repeated proxy sync is idempotent.
    const repeat = await syncRequest();
    assert.equal(repeat.status, 200);
    const repeatBody = await repeat.json() as any;
    assert.equal(repeatBody.counts.added, 0);
    assert.equal(repeatBody.counts.unchanged, 2);

    // Changed URL + missing asset through proxy, with preserved placement state.
    inventory["sq-product-1"] = [{
      id: "img-proxy-1",
      url: "https://images.squarespace-cdn.com/v1/600/proxy-suite-v2.jpg",
      altText: "Proxy suite updated",
      orderIndex: 0,
      originalSize: { width: 1800, height: 1100 },
    }];
    const third = await syncRequest();
    assert.equal(third.status, 200);
    const thirdBody = await third.json() as any;
    assert.equal(thirdBody.counts.updated, 1);
    assert.equal(thirdBody.counts.missing, 2);
    const missingIds = thirdBody.items.missing.map((item: any) => item.providerId);
    assert.ok(missingIds.includes("img-proxy-2"));
    assert.ok(missingIds.includes("sq-1"), "existing provider-linked fixture asset is reported missing, not deleted");

    const readBack = await proxy(new Request(`${ADMIN_ORIGIN}/api/admin/media/${proxy1Id}`));
    assert.equal(readBack.status, 200);
    assert.equal(
      (activeSession.db.prepare("SELECT squarespace_url FROM media_assets WHERE id = ?").get(proxy1Id) as any).squarespace_url,
      "https://images.squarespace-cdn.com/v1/600/proxy-suite-v2.jpg",
    );
    assert.ok(activeSession.db.prepare("SELECT id FROM media_assets WHERE id = ?").get(proxy2Id), "missing asset was not deleted");
    const audit = await proxy(new Request(`${ADMIN_ORIGIN}/api/admin/data-sync`));
    assert.equal(audit.status, 200);
    assert.ok((await audit.json() as any).recentSyncEvents.some((ev: any) => ev.action === "cdn_images_synced"));
  } finally {
    session?.close();
    process.env.API_BASE_URL = previousBase ?? "";
    if (previousPreview === undefined) delete process.env.ADMIN_LOCAL_PREVIEW;
    else process.env.ADMIN_LOCAL_PREVIEW = previousPreview;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
