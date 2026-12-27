// COW-212: Sync CDN Images into the canonical D1 media registry.
// Exercises dynamic tenant storage_provider resolution, server-side provider
// inventory APIs (Squarespace / Cloudinary / R2), stable-identifier reconciliation,
// idempotency, editorial metadata and assignment preservation, missing-asset
// reporting, tenant/property authorization, explicit failure modes and audit logs.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { isAllowedDashboardApiPath } from "../admin-app/lib/api-proxy.ts";
import { R2InventoryAdapter, syncCdnImages } from "../worker/cdn-image-sync.ts";
import { getDataSyncStatus } from "../worker/audit-sync.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const TEAM = "cow212.cloudflareaccess.com";
const AUD = "cow212-aud";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const jwks = {
  keys: [{ kid: "cow212-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }],
};
const b64u = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");

function signJwt(email: string, groups: string[], properties?: string[]): string {
  const header = { alg: "RS256", typ: "JWT", kid: "cow212-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: `sub-${email}`,
    email,
    groups,
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: now + 600,
    nbf: now - 60,
    ...(properties ? { properties } : {}),
  };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(sign("RSA-SHA256", Buffer.from(input), privateKey))}`;
}

const portfolioJwt = signJwt("admin@urbancowboy.com", ["admins"]);
const catskillsJwt = signJwt("catskills@urbancowboy.com", ["admins"], ["catskills"]);
const nashvilleJwt = signJwt("nashville@urbancowboy.com", ["admins"], ["nashville"]);
const editorJwt = signJwt("editor@urbancowboy.com", ["admins"]);
const viewerJwt = signJwt("viewer@urbancowboy.com", ["viewers"]);

function authHeaders(jwt: string): Record<string, string> {
  return { "cf-access-jwt-assertion": jwt, "content-type": "application/json" };
}

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(new URL("../migrations/", import.meta.url)).filter((name) => name.endsWith(".sql")).sort()) {
    if (file === "0036_seed_tenant_image_settings.sql") {
      db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)").run(TENANT, TENANT, "Urban Cowboy");
    }
    db.exec(read(`migrations/${file}`));
  }
  db.exec(`
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('catskills', '${TENANT}', 'catskills', 'The Catskills'),
      ('nashville', '${TENANT}', 'nashville', 'Urban Cowboy Nashville');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('room-lodge-suite', '${TENANT}', 'catskills', 'mews-lodge-1', 'Lodge Suite', 'lodge-suite', 1),
      ('room-nashville-suite', '${TENANT}', 'nashville', 'mews-nash-1', 'Nashville Suite', 'nashville-suite', 2);
    INSERT INTO squarespace_room_products (tenant_id, room_type_id, mews_sku, squarespace_product_id) VALUES
      ('${TENANT}', 'room-lodge-suite', 'mews-lodge-1', 'sqsp-product-lodge'),
      ('${TENANT}', 'room-nashville-suite', 'mews-nash-1', 'sqsp-product-nash');
    INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, display_name, role, status, is_global) VALUES
      ('u-portfolio', '${TENANT}', 'cloudflare_access', 'sub-admin@urbancowboy.com', 'admin@urbancowboy.com', 'Portfolio Admin', 'admin', 'active', 1),
      ('u-catskills', '${TENANT}', 'cloudflare_access', 'sub-catskills@urbancowboy.com', 'catskills@urbancowboy.com', 'Catskills Admin', 'admin', 'active', 0),
      ('u-nashville', '${TENANT}', 'cloudflare_access', 'sub-nashville@urbancowboy.com', 'nashville@urbancowboy.com', 'Nashville Admin', 'admin', 'active', 0),
      ('u-editor', '${TENANT}', 'cloudflare_access', 'sub-editor@urbancowboy.com', 'editor@urbancowboy.com', 'Directory Editor', 'editor', 'active', 0),
      ('u-viewer', '${TENANT}', 'cloudflare_access', 'sub-viewer@urbancowboy.com', 'viewer@urbancowboy.com', 'Viewer', 'viewer', 'active', 1);
    INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES
      ('${TENANT}', 'u-catskills', 'catskills'),
      ('${TENANT}', 'u-nashville', 'nashville'),
      ('${TENANT}', 'u-editor', 'catskills');
  `);
  return db;
}

function d1(db: DatabaseSync): any {
  return {
    raw: db,
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() {
          db.prepare(sql).run(...params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        },
      };
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => {
          db.prepare(statement.sql).run(...statement.params);
          return { success: true };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function setStorageProvider(db: DatabaseSync, value: string, enabled = 1): void {
  db.prepare(
    `UPDATE app_settings SET value = ?, enabled = ?
      WHERE tenant_id = ? AND setting_key = 'images.storage_provider'`,
  ).run(JSON.stringify(value), enabled, TENANT);
}

function setCloudinaryCloudName(db: DatabaseSync, value: string): void {
  db.prepare(
    `UPDATE app_settings SET value = ?, enabled = 1
      WHERE tenant_id = ? AND setting_key = 'images.cloudinary_cloud_name'`,
  ).run(JSON.stringify(value), TENANT);
}

interface Harness {
  db: DatabaseSync;
  env: Record<string, unknown>;
  fetchCalls: string[];
  setFetch: (impl: typeof fetch) => void;
  request: (body?: unknown, jwt?: string, query?: string) => Promise<Response>;
}

let activeProviderFetch: typeof fetch = (async () =>
  new Response("external request not mocked", { status: 500 })) as typeof fetch;

function harness(options: { provider?: string; env?: Record<string, unknown> } = {}): Harness {
  const db = makeDb();
  if (options.provider !== undefined) setStorageProvider(db, options.provider);
  const fetchCalls: string[] = [];
  activeProviderFetch = (async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    fetchCalls.push(url);
    return activeFetchImpl(input, init);
  }) as typeof fetch;
  let activeFetchImpl: typeof fetch = (async () =>
    new Response("unexpected external request", { status: 500 })) as typeof fetch;

  const env: Record<string, unknown> = {
    DB: d1(db),
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    TENANT_ID: TENANT,
    ADMIN_EMAILS: [
      "admin@urbancowboy.com",
      "catskills@urbancowboy.com",
      "nashville@urbancowboy.com",
      "editor@urbancowboy.com",
    ].join(","),
    PORTFOLIO_ADMIN_EMAILS: "admin@urbancowboy.com",
    PROPERTY_GRANTS: JSON.stringify({
      "catskills@urbancowboy.com": ["catskills"],
      "nashville@urbancowboy.com": ["nashville"],
    }),
    ...options.env,
  };

  return {
    db,
    env,
    fetchCalls,
    setFetch(impl) { activeFetchImpl = impl; },
    request: (body = {}, jwt = portfolioJwt, query = "") =>
      syncCdnImages(
        new Request(`https://book.urbancowboy.com/api/admin/data-sync/cdn-images${query}`, {
          method: "POST",
          headers: authHeaders(jwt),
          body: JSON.stringify(body),
        }),
        env as any,
      ),
  };
}

/** Bind the global fetch mock for Access JWT verification and provider inventory calls. */
const originalFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
      return new Response(JSON.stringify(jwks), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    return activeProviderFetch(input as any, init);
  }) as typeof fetch;
});
test.after(() => {
  globalThis.fetch = originalFetch;
});

function squarespaceInventoryFetch(products: Record<string, Array<Record<string, unknown>>>) {
  return (async (input: unknown) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    assert.match(url.pathname, /^\/v2\/commerce\/products\//);
    assert.equal(url.searchParams.get("cursor"), null);
    const ids = decodeURIComponent(url.pathname.replace("/v2/commerce/products/", "")).split(",");
    return new Response(JSON.stringify({
      products: ids.map((id) => ({ id, images: products[id] ?? [] })),
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

function sqspImage(id: string, name: string, opts: { altText?: string | null; width?: number; height?: number } = {}) {
  return {
    id,
    url: `https://images.squarespace-cdn.com/v1/600/${name}`,
    altText: opts.altText ?? null,
    orderIndex: 0,
    originalSize: { width: opts.width ?? 1200, height: opts.height ?? 800 },
  };
}

test("resolves storage_provider dynamically and fails closed for none/unsupported/unconfigured", async () => {
  const none = harness({ provider: "none" });
  const resNone = await none.request();
  assert.equal(resNone.status, 400);
  assert.equal((await resNone.json() as any).error, "storage_provider_none");

  const disabled = harness({ provider: "squarespace" });
  setStorageProvider(disabled.db, "squarespace", 0);
  const resDisabled = await disabled.request();
  assert.equal(resDisabled.status, 400);
  assert.equal((await resDisabled.json() as any).error, "storage_provider_none");

  const unknown = harness({ provider: "cloudinary-legacy" });
  const resUnknown = await unknown.request();
  assert.equal(resUnknown.status, 400);
  assert.equal((await resUnknown.json() as any).error, "unsupported_storage_provider");

  const noKey = harness({ provider: "squarespace" });
  const resNoKey = await noKey.request();
  assert.equal(resNoKey.status, 503);
  const noKeyBody = await resNoKey.json() as any;
  assert.equal(noKeyBody.error, "squarespace_not_configured");
  assert.ok(noKeyBody.auditId);

  const noCloudinary = harness({ provider: "cloudinary" });
  const resCloud = await noCloudinary.request();
  assert.equal(resCloud.status, 503);
  assert.equal((await resCloud.json() as any).error, "cloudinary_not_configured");

  const noR2 = harness({ provider: "r2" });
  const resR2 = await noR2.request();
  assert.equal(resR2.status, 503);
  assert.equal((await resR2.json() as any).error, "r2_not_configured");
});

test("Squarespace sync registers new images, is idempotent, reconciles changes and reports missing without losing data", async () => {
  const h = harness({
    provider: "squarespace",
    env: { SQUARESPACE_API_KEY: "sqsp-test-key" },
  });
  const products: Record<string, Array<Record<string, unknown>>> = {
    "sqsp-product-lodge": [
      sqspImage("img-porch", "porch.jpg", { altText: "Front porch", width: 1200, height: 800 }),
      sqspImage("img-lobby", "lobby.jpg", { altText: "Lobby", width: 1400, height: 900 }),
    ],
    "sqsp-product-nash": [],
  };
  h.setFetch(squarespaceInventoryFetch(products));

  // First sync: two new images registered.
  const first = await h.request();
  assert.equal(first.status, 200);
  const firstBody = await first.json() as any;
  assert.equal(firstBody.provider, "squarespace");
  assert.equal(firstBody.counts.added, 2);
  assert.equal(firstBody.counts.unchanged, 0);
  assert.equal(firstBody.counts.missing, 0);
  assert.equal(firstBody.counts.failed, 0);
  assert.equal(firstBody.ok, true);
  const porchAsset = firstBody.items.added.find((item: any) => item.providerId === "img-porch");
  const porchId = porchAsset.mediaAssetId as string;
  assert.match(porchId, /^sqsp-[a-f0-9]{32}$/);

  // Independent D1 read-back of canonical tables.
  const asset = h.db.prepare(
    "SELECT id, tenant_id, squarespace_asset_id, squarespace_url, original_filename, width, height, alt_text FROM media_assets WHERE id = ?",
  ).get(porchId) as any;
  assert.equal(asset.tenant_id, TENANT);
  assert.equal(asset.squarespace_asset_id, "img-porch");
  assert.equal(asset.squarespace_url, "https://images.squarespace-cdn.com/v1/600/porch.jpg");
  assert.equal(asset.original_filename, "porch.jpg");
  assert.equal(asset.width, 1200);
  assert.equal(asset.alt_text, "Front porch");
  const aliases = h.db.prepare(
    "SELECT alias_type, alias_value, media_asset_id FROM media_aliases WHERE media_asset_id = ? ORDER BY alias_type",
  ).all(porchId) as any[];
  assert.equal(aliases.length, 2);
  assert.deepEqual(aliases.map((a) => a.alias_type), ["squarespace_asset_id", "squarespace_url"]);
  const version = h.db.prepare(
    "SELECT squarespace_asset_id, squarespace_url FROM media_versions WHERE id = ?",
  ).get(`${porchId}:v1`) as any;
  assert.equal(version.squarespace_url, asset.squarespace_url);

  // Add editorial metadata and a room placement that must survive later syncs.
  h.db.prepare(
    `UPDATE media_assets_metadata
        SET description = 'Editorial description', caption = 'Editorial caption',
            tags = '["featured"]', attribution = 'Staff'
      WHERE media_asset_id = ? AND tenant_id = ?`,
  ).run(porchId, TENANT);
  h.db.prepare(
    `INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order)
     VALUES ('placement-porch', ?, ?, 'room_types', 'room-lodge-suite', 'room_gallery', 0)`,
  ).run(TENANT, porchId);

  // Second sync with identical inventory: idempotent.
  const second = await h.request();
  assert.equal(second.status, 200);
  const secondBody = await second.json() as any;
  assert.equal(secondBody.counts.added, 0);
  assert.equal(secondBody.counts.updated, 0);
  assert.equal(secondBody.counts.unchanged, 2);
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM media_assets").get() as any).n, 2);

  // Changed URL, dimensions and provider alt text.
  products["sqsp-product-lodge"][0] = sqspImage("img-porch", "porch-v2.jpg", {
    altText: "Updated porch alt", width: 1600, height: 1000,
  });
  const third = await h.request();
  assert.equal(third.status, 200);
  const thirdBody = await third.json() as any;
  assert.equal(thirdBody.counts.updated, 1);
  assert.equal(thirdBody.counts.unchanged, 1);
  assert.equal(thirdBody.items.updated[0].mediaAssetId, porchId);
  const updated = h.db.prepare(
    "SELECT squarespace_url, width, height, alt_text FROM media_assets WHERE id = ?",
  ).get(porchId) as any;
  assert.equal(updated.squarespace_url, "https://images.squarespace-cdn.com/v1/600/porch-v2.jpg");
  assert.equal(updated.width, 1600);
  assert.equal(updated.alt_text, "Updated porch alt");
  const updatedVersion = h.db.prepare(
    "SELECT squarespace_url FROM media_versions WHERE id = ?",
  ).get(`${porchId}:v1`) as any;
  assert.equal(updatedVersion.squarespace_url, updated.squarespace_url);
  const preserved = h.db.prepare(
    "SELECT description, caption, tags, attribution, status FROM media_assets_metadata WHERE media_asset_id = ?",
  ).get(porchId) as any;
  assert.equal(preserved.description, "Editorial description");
  assert.equal(preserved.caption, "Editorial caption");
  assert.equal(preserved.tags, '["featured"]');
  assert.equal(preserved.attribution, "Staff");
  assert.equal(preserved.status, "active");
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM media_placements WHERE media_asset_id = ?").get(porchId) as any).n, 1);

  // Editorial alt text override must not be overwritten by later provider changes.
  h.db.prepare("UPDATE media_assets SET alt_text = 'Curator alt text' WHERE id = ?").run(porchId);
  products["sqsp-product-lodge"][0] = sqspImage("img-porch", "porch-v3.jpg", { altText: "Provider alt 3" });
  const fourth = await h.request();
  assert.equal((await fourth.json() as any).counts.updated, 1);
  assert.equal((h.db.prepare("SELECT alt_text FROM media_assets WHERE id = ?").get(porchId) as any).alt_text, "Curator alt text");

  // Missing external asset: removed from provider inventory; D1 row + placement intact.
  const lobbyId = (firstBody.items.added.find((item: any) => item.providerId === "img-lobby") as any).mediaAssetId as string;
  products["sqsp-product-lodge"] = [products["sqsp-product-lodge"][0]];
  const fifth = await h.request();
  assert.equal(fifth.status, 200);
  const fifthBody = await fifth.json() as any;
  assert.equal(fifthBody.counts.missing, 1);
  assert.equal(fifthBody.items.missing[0].providerId, "img-lobby");
  assert.equal(fifthBody.items.missing[0].error, "not_in_provider_inventory");
  assert.ok(h.db.prepare("SELECT id FROM media_assets WHERE id = ?").get(lobbyId));

  // Audit history recorded through the existing Data Sync mechanism.
  const audit = h.db.prepare("SELECT action, metadata_json FROM audit_logs WHERE action = 'cdn_images_synced' ORDER BY created_at DESC").all() as any[];
  assert.equal(audit.length, 5);
  assert.equal(JSON.parse(audit[0].metadata_json).provider, "squarespace");

  const status = await getDataSyncStatus(
    new Request("https://book.urbancowboy.com/api/admin/data-sync", { headers: authHeaders(portfolioJwt) }),
    h.env as any,
  );
  assert.equal(status.status, 200);
  const statusBody = await status.json() as any;
  assert.ok(statusBody.recentSyncEvents.some((ev: any) => ev.action === "cdn_images_synced"));
});

test("enforces tenant/property authorization and admin tier", async () => {
  const h = harness({ provider: "squarespace", env: { SQUARESPACE_API_KEY: "sqsp-test-key" } });
  h.setFetch(squarespaceInventoryFetch({
    "sqsp-product-lodge": [sqspImage("img-catskills", "catskills.jpg")],
    "sqsp-product-nash": [sqspImage("img-nashville", "nashville.jpg")],
  }));

  // Viewer and directory editor tiers are denied.
  const viewer = await h.request({}, viewerJwt);
  assert.equal(viewer.status, 403);
  const editor = await h.request({}, editorJwt);
  assert.equal(editor.status, 403);
  assert.equal((await editor.json() as any).error, "sync_requires_admin");

  // Portfolio-scoped sync sees both properties' mapped products.
  const portfolio = await h.request();
  assert.equal(portfolio.status, 200);
  assert.equal((await portfolio.json() as any).counts.added, 2);

  // Unauthorized location request is denied before any provider call.
  const before = h.fetchCalls.length;
  const denied = await h.request({ locationId: "catskills" }, nashvilleJwt);
  assert.equal(denied.status, 403);
  assert.equal(h.fetchCalls.length, before);

  // Property-scoped principal cannot request portfolio scope.
  const portfolioDenied = await h.request({}, catskillsJwt);
  assert.equal(portfolioDenied.status, 403);

  // Authorized property scope only calls its own mapped product.
  const catskills = await h.request({ locationId: "catskills" }, catskillsJwt);
  assert.equal(catskills.status, 200);
  assert.equal((await catskills.json() as any).counts.totalProviderImages, 1);
  assert.match(h.fetchCalls[h.fetchCalls.length - 1], /sqsp-product-lodge/);
  assert.ok(!h.fetchCalls[h.fetchCalls.length - 1].includes("sqsp-product-nash"));
});

test("surfaces explicit provider failures and records failure audit entries", async () => {
  const h = harness({ provider: "squarespace", env: { SQUARESPACE_API_KEY: "sqsp-test-key" } });
  h.setFetch((async () => new Response(JSON.stringify({ message: "Upstream unavailable" }), {
    status: 429, headers: { "content-type": "application/json" },
  })) as typeof fetch);
  const res = await h.request();
  assert.equal(res.status, 502);
  const body = await res.json() as any;
  assert.equal(body.error, "squarespace_rate_limited");
  const failedAudit = h.db.prepare("SELECT action FROM audit_logs WHERE action = 'cdn_images_sync_failed'").all();
  assert.equal(failedAudit.length, 1);
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM media_assets").get() as any).n, 0);
});

test("Cloudinary inventory adapter resolves from tenant config and registers public_id identity", async () => {
  const h = harness({
    provider: "cloudinary",
    env: {
      CLOUDINARY_API_KEY: "cloud-key",
      CLOUDINARY_API_SECRET: "cloud-secret",
    },
  });
  setCloudinaryCloudName(h.db, "urban-cowboy-demo");
  let cloudinaryCalls = 0;
  h.setFetch((async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    assert.equal(url.hostname, "api.cloudinary.com");
    assert.equal(url.pathname, "/v1_1/urban-cowboy-demo/resources/image/upload");
    assert.equal(url.searchParams.get("prefix"), "urban-cowboy/");
    assert.match(String((init?.headers as Record<string, string>)?.Authorization ?? ""), /^Basic /);
    cloudinaryCalls += 1;
    return new Response(JSON.stringify({
      resources: [{
        public_id: "urban-cowboy/rooms/suite-a",
        secure_url: "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/rooms/suite-a.jpg",
        width: 1800,
        height: 1200,
        format: "jpg",
        bytes: 12345,
        tags: ["suite"],
        context: { custom: { alt_text: "Suite A", caption: "Morning light" } },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch);

  const res = await h.request();
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.provider, "cloudinary");
  assert.equal(body.counts.added, 1);
  assert.equal(cloudinaryCalls, 1);
  const row = h.db.prepare(
    "SELECT id, squarespace_asset_id, squarespace_url, alt_text, original_filename FROM media_assets",
  ).get() as any;
  assert.notEqual(row.squarespace_asset_id, "urban-cowboy/rooms/suite-a", "Cloudinary identity must not be stored in the legacy Squarespace column");
  assert.equal(row.alt_text, "Suite A");
  assert.equal(row.original_filename, "suite-a.jpg");
  assert.ok(h.db.prepare(
    "SELECT id FROM media_aliases WHERE alias_type = 'cloudinary_public_id' AND alias_value = 'urban-cowboy/rooms/suite-a'",
  ).get());

  const repeat = await h.request();
  assert.equal((await repeat.json() as any).counts.unchanged, 1);
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM media_assets").get() as any).n, 1);

  // URL change for a non-Squarespace provider reconciles via provider aliases,
  // never through the legacy squarespace_asset_id / squarespace_url identity columns.
  cloudinaryCalls = 0;
  h.setFetch((async () => {
    cloudinaryCalls += 1;
    return new Response(JSON.stringify({
      resources: [{
        public_id: "urban-cowboy/rooms/suite-a",
        secure_url: "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v2/rooms/suite-a.jpg",
        width: 1800,
        height: 1200,
        format: "jpg",
        context: { custom: { alt_text: "Suite A" } },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch);
  const changed = await h.request();
  assert.equal(changed.status, 200);
  const changedBody = await changed.json() as any;
  assert.equal(changedBody.counts.updated, 1);
  assert.equal(changedBody.items.updated[0].mediaAssetId, body.items.added[0].mediaAssetId);
  assert.ok(h.db.prepare(
    "SELECT id FROM media_aliases WHERE alias_type = 'cloudinary_url' AND alias_value = 'https://res.cloudinary.com/urban-cowboy-demo/image/upload/v2/rooms/suite-a.jpg'",
  ).get());
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM media_assets").get() as any).n, 1);
  assert.equal(cloudinaryCalls, 1);
});

test("R2 inventory adapter lists tenant-prefixed objects with a configured public base", async () => {
  const listed: Array<{ prefix?: string; cursor?: string }> = [];
  const bucket = {
    async list(options: { prefix?: string; cursor?: string }) {
      listed.push(options);
      return {
        objects: [
          {
            key: "media/urban-cowboy/cabin.jpg",
            size: 9001,
            etag: "etag-1",
            uploaded: new Date("2026-12-01T00:00:00Z"),
            httpMetadata: { contentType: "image/jpeg" },
          },
          { key: "media/urban-cowboy/notes.txt", size: 12, etag: "etag-2" },
        ],
        truncated: false,
        cursor: undefined,
      };
    },
  };
  const h = harness({
    provider: "r2",
    env: { MEDIA_BUCKET: bucket, MEDIA_PUBLIC_BASE_URL: "https://media.urbancowboy.com" },
  });
  const res = await h.request();
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.provider, "r2");
  assert.equal(body.counts.added, 1);
  assert.deepEqual(listed[0].prefix, "media/urban-cowboy/");
  const row = h.db.prepare(
    "SELECT id, squarespace_asset_id, squarespace_url FROM media_assets",
  ).get() as any;
  assert.notEqual(row.squarespace_asset_id, "media/urban-cowboy/cabin.jpg", "R2 identity must not be stored in the legacy Squarespace column");
  assert.equal(row.squarespace_url, "https://media.urbancowboy.com/media/urban-cowboy/cabin.jpg");
  assert.ok(h.db.prepare("SELECT id FROM media_aliases WHERE alias_type = 'r2_object_key'").get());
});

test("R2 inventory listing honors the inventory abort signal", async () => {
  let listCalls = 0;
  const stalledBucket = {
    async list() {
      listCalls += 1;
      return new Promise(() => {}); // intentionally never resolves
    },
  } as unknown as R2Bucket;
  const adapter = new R2InventoryAdapter(stalledBucket, "https://media.urbancowboy.com", "media/urban-cowboy/");
  const controller = new AbortController();
  const pending = adapter.listImages(controller.signal);
  controller.abort();
  await assert.rejects(pending, (error: any) => error?.code === "inventory_timeout");
  assert.equal(listCalls, 1);
});

test("distinct provider IDs that slug-collide do not overwrite each other", async () => {
  const h = harness({
    provider: "cloudinary",
    env: { CLOUDINARY_API_KEY: "cloud-key", CLOUDINARY_API_SECRET: "cloud-secret" },
  });
  setCloudinaryCloudName(h.db, "urban-cowboy-demo");
  h.setFetch((async () => new Response(JSON.stringify({
    resources: [
      {
        public_id: "folder/a-b",
        secure_url: "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/folder/a-b.jpg",
        width: 100, height: 100, format: "jpg",
      },
      {
        public_id: "folder/a/b",
        secure_url: "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/folder/a-b-2.jpg",
        width: 200, height: 200, format: "jpg",
      },
    ],
  }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch);

  const res = await h.request();
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.counts.added, 2);
  assert.equal(body.counts.failed, 0);
  const ids = new Set(body.items.added.map((item: any) => item.mediaAssetId));
  assert.equal(ids.size, 2, "colliding provider IDs must map to distinct media assets");
  const rows = h.db.prepare("SELECT squarespace_url, alt_text FROM media_assets ORDER BY id").all() as any[];
  assert.equal(rows.length, 2);
  const urls = rows.map((r) => r.squarespace_url).sort();
  assert.deepEqual(urls, [
    "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/folder/a-b-2.jpg",
    "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/folder/a-b.jpg",
  ]);
});

test("portfolio admin selecting a property scopes Cloudinary inventory to that property", async () => {
  const h = harness({
    provider: "cloudinary",
    env: { CLOUDINARY_API_KEY: "cloud-key", CLOUDINARY_API_SECRET: "cloud-secret" },
  });
  setCloudinaryCloudName(h.db, "urban-cowboy-demo");
  const prefixes: string[] = [];
  h.setFetch((async (input: unknown) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    prefixes.push(url.searchParams.get("prefix") ?? "");
    return new Response(JSON.stringify({ resources: [] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch);

  const res = await h.request({ locationId: "catskills" }, portfolioJwt);
  assert.equal(res.status, 200);
  assert.deepEqual(prefixes, ["urban-cowboy/catskills/"]);
});

test("portfolio admin selecting a property scopes R2 inventory to that property", async () => {
  const listedPrefixes: string[] = [];
  const bucket = {
    async list(options: { prefix?: string }) {
      listedPrefixes.push(options.prefix ?? "");
      return { objects: [], truncated: false, cursor: undefined };
    },
  };
  const h = harness({
    provider: "r2",
    env: { MEDIA_BUCKET: bucket, MEDIA_PUBLIC_BASE_URL: "https://media.urbancowboy.com" },
  });
  const res = await h.request({ locationId: "catskills" }, portfolioJwt);
  assert.equal(res.status, 200);
  assert.deepEqual(listedPrefixes, ["media/urban-cowboy/catskills/"]);
});

test("existing editorial alt text is never claimed as provider-managed on sync", async () => {
  const h = harness({
    provider: "cloudinary",
    env: { CLOUDINARY_API_KEY: "cloud-key", CLOUDINARY_API_SECRET: "cloud-secret" },
  });
  setCloudinaryCloudName(h.db, "urban-cowboy-demo");
  // Seed an existing asset with editorial alt text but no provider sync revision metadata.
  h.db.prepare(`
    INSERT INTO media_assets (id, tenant_id, kind, original_filename, width, height, alt_text)
    VALUES ('asset-editorial', '${TENANT}', 'image', 'photo.jpg', 100, 100, 'Staff editorial alt')
  `).run();
  h.db.prepare(`
    INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status)
    VALUES ('asset-editorial', '${TENANT}', 'active')
  `).run();
  h.db.prepare(`
    INSERT INTO media_aliases (id, tenant_id, media_asset_id, alias_type, alias_value)
    VALUES ('alias-editorial', '${TENANT}', 'asset-editorial', 'cloudinary_public_id', 'urban-cowboy/rooms/editorial')
  `).run();

  const makeFetch = () => (async () => new Response(JSON.stringify({
    resources: [{
      public_id: "urban-cowboy/rooms/editorial",
      secure_url: "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/rooms/editorial.jpg",
      width: 100, height: 100, format: "jpg",
      context: { custom: { alt_text: "Provider alt" } },
    }],
  }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;

  h.setFetch(makeFetch());
  const first = await h.request();
  assert.equal(first.status, 200);
  const afterFirst = h.db.prepare("SELECT alt_text FROM media_assets WHERE id = 'asset-editorial'").get() as any;
  assert.equal(afterFirst.alt_text, "Staff editorial alt", "editorial alt must not be overwritten on first pass");

  // Second pass: still must not overwrite, and must not churn.
  h.setFetch(makeFetch());
  const second = await h.request();
  assert.equal(second.status, 200);
  const secondBody = await second.json() as any;
  const afterSecond = h.db.prepare("SELECT alt_text FROM media_assets WHERE id = 'asset-editorial'").get() as any;
  assert.equal(afterSecond.alt_text, "Staff editorial alt", "editorial alt must not be overwritten on second pass");
  assert.equal(secondBody.counts.added, 0);
});

test("stale alias from superseded provider ID does not report matched asset as missing", async () => {
  const h = harness({
    provider: "cloudinary",
    env: { CLOUDINARY_API_KEY: "cloud-key", CLOUDINARY_API_SECRET: "cloud-secret" },
  });
  setCloudinaryCloudName(h.db, "urban-cowboy-demo");
  // Asset currently identified by new-id but still has stale alias old-id.
  h.db.prepare(`
    INSERT INTO media_assets (id, tenant_id, kind, original_filename, width, height, alt_text)
    VALUES ('asset-stale', '${TENANT}', 'image', 'photo.jpg', 100, 100, null)
  `).run();
  h.db.prepare(`
    INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status)
    VALUES ('asset-stale', '${TENANT}', 'active')
  `).run();
  h.db.prepare(`
    INSERT INTO media_aliases (id, tenant_id, media_asset_id, alias_type, alias_value) VALUES
      ('alias-current', '${TENANT}', 'asset-stale', 'cloudinary_public_id', 'urban-cowboy/rooms/new-id'),
      ('alias-stale', '${TENANT}', 'asset-stale', 'cloudinary_public_id', 'urban-cowboy/rooms/old-id')
  `).run();

  h.setFetch((async () => new Response(JSON.stringify({
    resources: [{
      public_id: "urban-cowboy/rooms/new-id",
      secure_url: "https://res.cloudinary.com/urban-cowboy-demo/image/upload/v1/rooms/new-id.jpg",
      width: 100, height: 100, format: "jpg",
    }],
  }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch);

  const res = await h.request();
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.counts.missing, 0, "matched asset must not be reported missing due to stale alias");
  assert.equal(body.items.missing.length, 0);
});

test("audit log write failure returns explicit partial status without fabricated audit ID", async () => {
  const h = harness({
    provider: "squarespace",
    env: { SQUARESPACE_API_KEY: "sqsp-test-key" },
  });
  h.setFetch(squarespaceInventoryFetch({
    "sqsp-product-lodge": [sqspImage("img-audit-fail", "audit.jpg")],
    "sqsp-product-nash": [],
  }));
  // Force audit_logs insert to fail after reconciliation succeeds.
  h.db.exec(`CREATE TRIGGER fail_audit_insert BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit write blocked'); END;`);

  const res = await h.request();
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.ok, false);
  assert.equal(body.auditId, null);
  assert.equal(body.auditError, "audit_log_write_failed");
  // Reconciliation still happened.
  assert.equal(body.counts.added, 1);
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM media_assets").get() as any).n, 1);
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as any).n, 0);
});

test("endpoint is exposed through the Admin Portal proxy allowlist and rejects unsupported methods", async () => {
  assert.equal(isAllowedDashboardApiPath("/api/admin/data-sync/cdn-images"), true);
  const h = harness({ provider: "none" });
  const res = await syncCdnImages(
    new Request("https://book.urbancowboy.com/api/admin/data-sync/cdn-images", { method: "GET" }),
    h.env as any,
  );
  assert.equal(res.status, 405);
  assert.equal((await res.json() as any).error, "method_not_allowed");
});
