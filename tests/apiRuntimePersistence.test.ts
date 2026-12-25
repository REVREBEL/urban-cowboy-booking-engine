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
const ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>';

test.after(async () => {
  try {
    await cleanupAuditHarness();
  } finally {
    restoreFetchMock();
  }
});

function adminRequest(path: string, init: RequestInit = {}) {
  return new Request(`${ADMIN_ORIGIN}${path}`, init);
}

function workerFetch(session: Awaited<ReturnType<typeof createWorkerSession>>) {
  return async (input: RequestInfo | URL, init?: RequestInit) =>
    session.fetch(new Request(input, init));
}

test("authenticated Admin Portal proxy writes reach Worker D1 and read back independently", async () => {
  const previousBase = process.env.API_BASE_URL;
  const previousPreview = process.env.ADMIN_LOCAL_PREVIEW;
  const previousNodeEnv = process.env.NODE_ENV;
  let session: Awaited<ReturnType<typeof createWorkerSession>> | null = null;
  try {
    process.env.API_BASE_URL = BOOKING_API_ORIGIN;
    delete process.env.ADMIN_LOCAL_PREVIEW;
    process.env.NODE_ENV = "test";

    const activeSession = await createWorkerSession();
    session = activeSession;
    // Seed tenant/property rows for negative authorization checks in addition
    // to the fixture's Catskills-only viewer.
    activeSession.db.prepare(`
      INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url)
      VALUES (?, ?, ?, 'image', ?, ?)
    `).run("media-nashville", "urban-cowboy", "nashville", "nashville.jpg", "https://images.audit.test/nashville.jpg");
    activeSession.db.prepare(`
      INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url)
      VALUES (?, ?, ?, 'image', ?, ?)
    `).run("media-foreign", "other-tenant", "foreign-loc", "foreign.jpg", "https://images.audit.test/foreign.jpg");

    const proxy = (request: Request, assertion = TOKENS.admin) =>
      proxyDashboardRequest(request, assertion ?? "", { fetchImpl: workerFetch(activeSession) });

    const malformedRetire = await proxy(adminRequest("/api/admin/media/media-1/retire", {
      method: "POST",
      headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
      body: "{",
    }));
    assert.equal(malformedRetire.status, 400);
    assert.equal((await malformedRetire.json()).error, "invalid_json_body");

    for (const body of [
      JSON.stringify({ note: {} }),
      JSON.stringify({ note: 123 }),
      "null",
      "[]",
      JSON.stringify({ unexpected: true }),
      JSON.stringify({ revisionId: [] }),
    ]) {
      const invalid = await proxy(adminRequest("/api/admin/media/media-1/retire", {
        method: "POST",
        headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
        body,
      }));
      assert.equal(invalid.status, 400, `${body} must be rejected`);
      assert.equal((await invalid.json()).error, "invalid_input");
    }

    const beforeRetire = await proxy(adminRequest("/api/admin/media/media-1"));
    assert.equal(beforeRetire.status, 200);
    assert.equal((await beforeRetire.json()).item.status, "active");

    const retire = await proxy(adminRequest("/api/admin/media/media-1/retire", {
      method: "POST",
      headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ note: "COW-216 proxy persistence proof" }),
    }));
    assert.equal(retire.status, 200);
    assert.equal((await retire.json()).status, "retired");

    const readBack = await proxy(adminRequest("/api/admin/media/media-1"));
    assert.equal(readBack.status, 200);
    assert.equal((await readBack.json()).item.status, "retired");
    assert.equal(
      (activeSession.db.prepare("SELECT status FROM media_assets_metadata WHERE media_asset_id = ?").get("media-1") as { status: string }).status,
      "retired",
      "independent D1 read confirms the mutation persisted",
    );

    const iconCountBefore = Number(
      (activeSession.db.prepare("SELECT COUNT(*) AS count FROM icons WHERE tenant_id = ?").get("urban-cowboy") as { count: number }).count,
    );
    const iconResponse = await proxy(adminRequest("/api/admin/icons", {
      method: "POST",
      headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        name: "COW-216 runtime parity",
        slug: "cow216-runtime-parity",
        category: "other",
        svgContent: ICON_SVG,
        isGlobal: true,
        locationIds: [],
        confirmUnique: true,
      }),
    }));
    assert.equal(iconResponse.status, 201);
    const createdIcon = await iconResponse.json() as { id: string };
    assert.match(createdIcon.id, /^[0-9a-f-]{36}$/i);
    assert.equal(
      (activeSession.db.prepare("SELECT COUNT(*) AS count FROM icons WHERE tenant_id = ?").get("urban-cowboy") as { count: number }).count,
      iconCountBefore + 1,
    );

    const publicRead = await proxy(adminRequest(`/api/icons/${createdIcon.id}.svg`));
    assert.equal(publicRead.status, 200);
    assert.match(publicRead.headers.get("content-type") ?? "", /image\/svg\+xml/);
    assert.match(await publicRead.text(), /<svg/);

    const foreignLocationWrite = await proxy(adminRequest("/api/admin/icons", {
      method: "POST",
      headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Cross-tenant location must fail",
        slug: "cross-tenant-location-must-fail",
        category: "other",
        svgContent: ICON_SVG.replace("24", "32"),
        isGlobal: false,
        locationIds: ["foreign-loc"],
        confirmUnique: true,
      }),
    }));
    assert.equal(foreignLocationWrite.status, 400);
    assert.equal((await foreignLocationWrite.json()).error, "invalid_location");
    assert.equal(
      (activeSession.db.prepare("SELECT COUNT(*) AS count FROM icons WHERE tenant_id = ?").get("urban-cowboy") as { count: number }).count,
      iconCountBefore + 1,
      "a denied cross-tenant property write leaves D1 unchanged",
    );

    const unsupportedIconWrite = await proxy(adminRequest("/api/admin/icons/upload", {
      method: "POST",
      headers: { origin: ADMIN_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ svgContent: ICON_SVG }),
    }));
    assert.equal(unsupportedIconWrite.status, 404);
    assert.equal((await unsupportedIconWrite.json()).error, "not_found");

    const propertyDenied = await proxy(adminRequest("/api/admin/media/media-nashville"), TOKENS.viewer);
    assert.equal(propertyDenied.status, 403);
    assert.equal((await propertyDenied.json()).error, "forbidden");

    const tenantDenied = await proxy(adminRequest("/api/admin/media/media-foreign"));
    assert.equal(tenantDenied.status, 404);
    assert.equal((await tenantDenied.json()).error, "media_asset_not_found");

    const unsupportedProxyRoute = await proxy(adminRequest("/api/mews/hotel"));
    assert.equal(unsupportedProxyRoute.status, 404);
    assert.equal((await unsupportedProxyRoute.json()).error, "not_found");
  } finally {
    try {
      session?.close();
    } finally {
      if (previousBase === undefined) delete process.env.API_BASE_URL;
      else process.env.API_BASE_URL = previousBase;
      if (previousPreview === undefined) delete process.env.ADMIN_LOCAL_PREVIEW;
      else process.env.ADMIN_LOCAL_PREVIEW = previousPreview;
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  }
});

test("local preview proxy and Worker report missing D1 binding explicitly", async () => {
  const previousPreview = process.env.ADMIN_LOCAL_PREVIEW;
  const previousNodeEnv = process.env.NODE_ENV;
  let session: Awaited<ReturnType<typeof createWorkerSession>> | null = null;
  try {
    process.env.ADMIN_LOCAL_PREVIEW = "1";
    process.env.NODE_ENV = "development";
    const activeSession = await createWorkerSession({
      localPreview: true,
      env: { DB: undefined },
    });
    session = activeSession;
    const response = await proxyDashboardRequest(
      new Request("http://127.0.0.1:3001/api/admin/icons/check", {
        method: "POST",
        headers: {
          origin: "http://127.0.0.1:3001",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Missing D1", slug: "missing-d1", svgContent: ICON_SVG }),
      }),
      "",
      { fetchImpl: workerFetch(activeSession) },
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "D1 not configured");
  } finally {
    try {
      session?.close();
    } finally {
      if (previousPreview === undefined) delete process.env.ADMIN_LOCAL_PREVIEW;
      else process.env.ADMIN_LOCAL_PREVIEW = previousPreview;
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  }
});
