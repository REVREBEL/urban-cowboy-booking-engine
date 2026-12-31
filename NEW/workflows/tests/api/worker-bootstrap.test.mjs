import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import worker, { app, bootstrapOpenApi } from "../../../worker/src/index.ts";
import { MIGRATED_ROUTES } from "../../../worker/src/routes/bootstrap-manifest.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const TENANT_ID = "urban-cowboy";
const LOCATION_ID = "loc-catskills";
const OTHER_LOCATION_ID = "loc-nashville";
const HOTEL_ID = "mews-hotel-catskills";
const CONFIG_ID = "mews-config-catskills";
const GLOBAL_ICON_ID = "11111111-1111-4111-8111-111111111111";
const SCOPED_ICON_ID = "22222222-2222-4222-8222-222222222222";
const INACTIVE_ICON_ID = "33333333-3333-4333-8333-333333333333";

function createD1Adapter(sqliteDb) {
  return {
    prepare(sql) {
      let params = [];
      const stmt = {
        bind(...values) {
          params = values.map((v) => (v === undefined ? null : v));
          return stmt;
        },
        async first() {
          const row = sqliteDb.prepare(sql).get(...params);
          return row ?? null;
        },
        async all() {
          const results = sqliteDb.prepare(sql).all(...params);
          return { results, success: true };
        },
        async run() {
          const info = sqliteDb.prepare(sql).run(...params);
          return { success: true, meta: { changes: Number(info.changes) } };
        },
      };
      return stmt;
    },
  };
}

let sqlite;
let db;

before(() => {
  sqlite = new DatabaseSync(":memory:");
  const migrationsDir = resolve(repoRoot, "OLD/migrations");
  const manifest = JSON.parse(readFileSync(resolve(migrationsDir, "manifest.json"), "utf8"));
  for (const migration of manifest.migrations) {
    sqlite.exec(readFileSync(resolve(migrationsDir, migration.file), "utf8"));
  }

  // Seed tenant, hostname, published theme, location, site settings, media, icons, and settings.
  sqlite.prepare(`INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)`).run(
    TENANT_ID,
    "urban-cowboy",
    "Urban Cowboy",
  );
  sqlite.prepare(
    `INSERT INTO tenant_hostnames (hostname, tenant_id) VALUES (?, ?)`,
  ).run("book.urbancowboy.test", TENANT_ID);

  // Insert a custom theme and revision matching the authoritative DDL.
  sqlite.prepare(
    `INSERT INTO custom_themes (id, tenant_id, name, theme_key, created_by, updated_by)
     VALUES (?, ?, ?, ?, 'test', 'test')`,
  ).run("theme-uc-1", TENANT_ID, "UC Lodge", "uc-lodge");
  sqlite.prepare(
    `INSERT INTO custom_theme_revisions
      (theme_id, version, light_tokens_json, dark_tokens_json, dimensions_json, actor)
     VALUES (?, 1, ?, ?, ?, 'test')`,
  ).run(
    "theme-uc-1",
    JSON.stringify({ "--primary": "oklch(28% 0.05 152)" }),
    JSON.stringify({ "--background": "oklch(20% 0.01 140)" }),
    JSON.stringify({ "--radius": "14px" }),
  );
  sqlite.prepare(
    `UPDATE custom_themes SET published_version = 1, published_at = '2026-01-01T00:00:00Z' WHERE id = ?`,
  ).run("theme-uc-1");

  sqlite.prepare(
    `INSERT INTO locations (id, tenant_id, slug, name, full_name, city, state, time_zone, mews_hotel_id, privacy_policy, terms_conditions, accessibility)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    LOCATION_ID,
    TENANT_ID,
    "catskills",
    "Catskills",
    "Urban Cowboy Lodge Catskills",
    "Big Indian",
    "NY",
    "America/New_York",
    HOTEL_ID,
    "https://urbancowboy.com/privacy",
    "https://urbancowboy.com/terms",
    "https://urbancowboy.com/accessibility",
  );
  sqlite.prepare(
    `INSERT INTO location_publications (tenant_id, location_id, status, state_source)
     VALUES (?, ?, 'published', 'editor')`,
  ).run(TENANT_ID, LOCATION_ID);

  sqlite.prepare(
    `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
     VALUES (?, ?, ?, 'site_settings', 'site-settings', 'published', ?)`,
  ).run("ci-site-1", TENANT_ID, LOCATION_ID, "cr-site-1");
  sqlite.prepare(
    `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at)
     VALUES (?, ?, 1, ?, '2026-01-01T00:00:00Z')`,
  ).run(
    "cr-site-1",
    "ci-site-1",
    JSON.stringify({
      productionLayout: "photo",
      demoLayout: "card",
      enableDemoEngine: true,
      enableEventDatesQuickSelection: false,
      enableFeatureSection: false,
      multiRoomLayout: "list",
    }),
  );

  sqlite.prepare(
    `INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url)
     VALUES (?, ?, ?, 'image', 'hero.jpg', 'https://images.squarespace-cdn.com/hero.jpg')`,
  ).run("ma-hero-1", TENANT_ID, LOCATION_ID);
  sqlite.prepare(
    `INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status)
     VALUES (?, ?, 'active')`,
  ).run("ma-hero-1", TENANT_ID);
  sqlite.prepare(
    `INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order)
     VALUES (?, ?, ?, 'locations', ?, 'hero', 0)`,
  ).run("mp-hero-1", TENANT_ID, "ma-hero-1", LOCATION_ID);

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
  sqlite.prepare(
    `INSERT INTO icons (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, view_box, is_global, status)
     VALUES (?, ?, 'Global Star', 'global-star', 'rooms', 'rooms', ?, 'hash-global', 'norm-global', '0 0 24 24', 1, 'active')`,
  ).run(GLOBAL_ICON_ID, TENANT_ID, svg);
  sqlite.prepare(
    `INSERT INTO icons (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, view_box, is_global, status)
     VALUES (?, ?, 'Scoped Tub', 'scoped-tub', 'rooms', 'rooms', ?, 'hash-scoped', 'norm-scoped', '0 0 24 24', 0, 'active')`,
  ).run(SCOPED_ICON_ID, TENANT_ID, svg);
  sqlite.prepare(
    `INSERT INTO icon_locations (tenant_id, icon_id, location_id) VALUES (?, ?, ?)`,
  ).run(TENANT_ID, SCOPED_ICON_ID, LOCATION_ID);
  sqlite.prepare(
    `INSERT INTO icons (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, view_box, is_global, status)
     VALUES (?, ?, 'Retired Icon', 'retired-icon', 'rooms', 'rooms', ?, 'hash-retired', 'norm-retired', '0 0 24 24', 1, 'inactive')`,
  ).run(INACTIVE_ICON_ID, TENANT_ID, svg);

  for (const [id, key, type, val] of [
    ["s-provider", "images.provider", "string", JSON.stringify("squarespace")],
    ["s-storage", "images.storage_provider", "string", JSON.stringify("squarespace")],
    ["s-quality", "images.quality", "number", "85"],
    ["s-widths", "images.widths", "json", JSON.stringify([300, 750, 1500])],
    ["s-rate-cards", "booking.configurable_rate_cards", "boolean", "true"],
  ]) {
    sqlite.prepare(
      `INSERT INTO app_settings (id, tenant_id, setting_key, group_name, portal_name, value_type, default_value, value, enabled, is_global, target_table)
       VALUES (?, ?, ?, 'test', ?, ?, ?, ?, 1, 1, NULL)
       ON CONFLICT (tenant_id, setting_key) DO UPDATE SET
         value = excluded.value,
         default_value = excluded.default_value,
         enabled = 1,
         is_global = 1,
         target_table = NULL,
         target_id = NULL`,
    ).run(id, TENANT_ID, key, key, type, val, val);
  }

  db = createD1Adapter(sqlite);
});

after(() => {
  sqlite?.close();
});

const envWithDb = () => ({
  DB: db,
  TENANT_ID,
  MEWS_HOTEL_ID: HOTEL_ID,
  MEWS_CONFIG_ID: CONFIG_ID,
});

test("unknown /api/* route fails explicitly with 404 not_found", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/does-not-exist"), {}, {});
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("bootstrap D1 routes fail closed with 503 when DB binding is missing", async () => {
  for (const path of [
    "/api/theme.css",
    `/api/icons/${GLOBAL_ICON_ID}.svg`,
    "/api/engine-options/flags?include=image-config&scope=guest",
    "/api/content/site-settings",
    "/api/content/locations?cmsVersion=7",
    "/api/studio/config?property=hotel",
  ]) {
    const response = await worker.fetch(new Request(`https://example.test${path}`), {}, {});
    assert.equal(response.status, 503, `Expected 503 for ${path}`);
    assert.equal((await response.json()).error, "d1_not_configured");
  }
});

test("GET /api/theme.css serves published CSS, ETag/304, and 404 for unknown host", async () => {
  const res = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/theme.css"),
    envWithDb(),
    {},
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type") ?? "", /^text\/css/);
  const css = await res.text();
  assert.match(css, /--primary: oklch\(28% 0\.05 152\);/);
  assert.match(css, /--radius: 14px;/);
  assert.equal(res.headers.get("X-Theme-Source"), "custom");

  const etag = res.headers.get("ETag");
  assert.ok(etag);
  const notModified = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/theme.css", {
      headers: { "If-None-Match": etag },
    }),
    envWithDb(),
    {},
  );
  assert.equal(notModified.status, 304);

  const missingHost = await worker.fetch(
    new Request("https://unknown.example.test/api/theme.css"),
    envWithDb(),
    {},
  );
  assert.equal(missingHost.status, 404);
});

test("GET /api/icons/:id.svg enforces global, location scope, status, and ETag/304", async () => {
  const globalRes = await worker.fetch(
    new Request(`https://book.urbancowboy.test/api/icons/${GLOBAL_ICON_ID}.svg`),
    envWithDb(),
    {},
  );
  assert.equal(globalRes.status, 200);
  assert.match(globalRes.headers.get("Content-Type") ?? "", /^image\/svg\+xml/);
  assert.equal(globalRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(await globalRes.text(), /^<svg/);

  const global304 = await worker.fetch(
    new Request(`https://book.urbancowboy.test/api/icons/${GLOBAL_ICON_ID}.svg`, {
      headers: { "If-None-Match": '"hash-global"' },
    }),
    envWithDb(),
    {},
  );
  assert.equal(global304.status, 304);

  const scopedOk = await worker.fetch(
    new Request(
      `https://book.urbancowboy.test/api/icons/${SCOPED_ICON_ID}.svg?location=${LOCATION_ID}`,
    ),
    envWithDb(),
    {},
  );
  assert.equal(scopedOk.status, 200);

  const scopedDenied = await worker.fetch(
    new Request(
      `https://book.urbancowboy.test/api/icons/${SCOPED_ICON_ID}.svg?location=${OTHER_LOCATION_ID}`,
    ),
    envWithDb(),
    {},
  );
  assert.equal(scopedDenied.status, 404);

  const inactive = await worker.fetch(
    new Request(`https://book.urbancowboy.test/api/icons/${INACTIVE_ICON_ID}.svg`),
    envWithDb(),
    {},
  );
  assert.equal(inactive.status, 404);
});

test("GET /api/engine-options/flags resolves guest flags + imageConfig and rejects admin scope", async () => {
  const flagsRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/engine-options/flags?include=image-config&scope=guest"),
    envWithDb(),
    {},
  );
  assert.equal(flagsRes.status, 200);
  const body = await flagsRes.json();
  assert.equal(body.rateCardsEnabled, true);
  assert.equal(body.rateCardsState, "enabled");
  assert.deepEqual(body.imageConfig, {
    provider: "squarespace",
    storageProvider: "squarespace",
    widths: [300, 750, 1500],
    quality: 85,
  });

  const adminRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/engine-options/flags?scope=admin"),
    envWithDb(),
    {},
  );
  assert.equal(adminRes.status, 401);
});

test("GET /api/content/site-settings, locations, and studio/config read real D1 state and enforce scope", async () => {
  const settingsRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/content/site-settings?property=hotel"),
    envWithDb(),
    {},
  );
  assert.equal(settingsRes.status, 200);
  assert.equal(settingsRes.headers.get("X-Content-Source"), "d1");
  const settingsBody = await settingsRes.json();
  assert.equal(settingsBody.source, "d1");
  assert.equal(settingsBody.settings.productionLayout, "photo");

  const ambiguous = await worker.fetch(
    new Request(
      `https://book.urbancowboy.test/api/content/site-settings?location=${LOCATION_ID}&property=hotel`,
    ),
    envWithDb(),
    {},
  );
  assert.equal(ambiguous.status, 400);

  const locationsRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/content/locations?cmsVersion=7"),
    envWithDb(),
    {},
  );
  assert.equal(locationsRes.status, 200);
  assert.equal(locationsRes.headers.get("X-Content-Source"), "d1");
  const locationsBody = await locationsRes.json();
  assert.equal(locationsBody.locations.hotel.fullLocationName, "Urban Cowboy Lodge Catskills");
  assert.equal(locationsBody.locations.hotel.heroImageUrl, "https://images.squarespace-cdn.com/hero.jpg");

  const badProp = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/content/locations?property=nonexistent"),
    envWithDb(),
    {},
  );
  assert.equal(badProp.status, 404);

  const studioRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/studio/config?property=hotel"),
    envWithDb(),
    {},
  );
  assert.equal(studioRes.status, 200);
  assert.deepEqual(await studioRes.json(), {
    enabled: true,
    property: "hotel",
    demoLayout: "card",
  });
});

test("GET /api/mews/hotel curates Mews payload, handles upstream failure, and fails closed without env", async () => {
  const missing = await worker.fetch(new Request("https://example.test/api/mews/hotel?lang=en"), {}, {});
  assert.equal(missing.status, 503);
  assert.deepEqual(await missing.json(), { error: "mews_not_configured" });

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          ImageBaseUrl: "https://cdn.mews.test/images",
          CurrencyCode: "USD",
          Configurations: [
            {
              Id: CONFIG_ID,
              Enterprise: {
                Id: HOTEL_ID,
                Name: { "en-US": "Urban Cowboy Lodge" },
                Categories: [
                  {
                    Id: "cat-1",
                    Name: { "en-US": "Suite" },
                    ImageIds: ["img-b", "img-a"],
                    NormalBedCount: 1,
                    ExtraBedCount: 0,
                    SpaceType: "Suite",
                  },
                ],
                CategoryImageAssignments: [
                  { CategoryId: "cat-1", ImageId: "img-a", Ordering: 0 },
                  { CategoryId: "cat-1", ImageId: "img-b", Ordering: 1 },
                ],
                Products: [],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const okRes = await worker.fetch(
      new Request("https://example.test/api/mews/hotel?lang=en"),
      {
        MEWS_BASE_URL: "https://api.mews.test",
        MEWS_CLIENT: "test-client",
        MEWS_HOTEL_ID: HOTEL_ID,
        MEWS_CONFIG_ID: CONFIG_ID,
      },
      {},
    );
    assert.equal(okRes.status, 200);
    const hotel = await okRes.json();
    assert.equal(hotel.DefaultCurrencyCode, "USD");
    assert.deepEqual(hotel.RoomCategories[0].ImageIds, ["img-a", "img-b"]);

    globalThis.fetch = async () => new Response("boom", { status: 500 });
    const badRes = await worker.fetch(
      new Request("https://example.test/api/mews/hotel?lang=en"),
      {
        MEWS_BASE_URL: "https://api.mews.test",
        MEWS_CLIENT: "test-client",
        MEWS_HOTEL_ID: HOTEL_ID,
        MEWS_CONFIG_ID: CONFIG_ID,
      },
      {},
    );
    assert.equal(badRes.status, 502);
    assert.deepEqual(await badRes.json(), { error: "config_failed", status: 500 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Chanfana OpenAPI router exports cleanly and registers every manifest route", () => {
  assert.ok(bootstrapOpenApi);
  const registered = new Set(
    app.routes.map((route) => `${route.method.toUpperCase()} ${route.path}`),
  );
  for (const entry of MIGRATED_ROUTES) {
    const key = `${entry.method.toUpperCase()} ${entry.path}`;
    assert.ok(
      registered.has(key),
      `Manifest route not registered on worker app.routes: ${key}`,
    );
  }
});

test("GET /api/content/locations orders features by slot/slug, sanitizes iconUrl, falls back to icon placements, and skips when disabled", async () => {
  // Seed feature section & two published location_feature items (feature-2 inserted before feature-1).
  sqlite.prepare(
    `INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind)
     VALUES (?, ?, 'sec-lf', 'location-feature', 'Location Features', 'ci-site-1', 'enableFeatureSection', 'site_settings')`,
  ).run(TENANT_ID, LOCATION_ID);

  sqlite.prepare(
    `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
     VALUES
       ('ci-lf-2', ?, ?, 'location_feature', 'feature-2', 'published', 'cr-lf-2'),
       ('ci-lf-1', ?, ?, 'location_feature', 'feature-1', 'published', 'cr-lf-1')`,
  ).run(TENANT_ID, LOCATION_ID, TENANT_ID, LOCATION_ID);
  sqlite.prepare(
    `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at)
     VALUES
       ('cr-lf-2', 'ci-lf-2', 1, ?, '2026-01-01T00:00:00Z'),
       ('cr-lf-1', 'ci-lf-1', 1, ?, '2026-01-01T00:00:00Z')`,
  ).run(
    JSON.stringify({ headline: "Second Slot", paragraph: "Body 2", iconUrl: "javascript:alert(1)" }),
    JSON.stringify({ headline: "First Slot", paragraph: "Body 1", iconUrl: "//evil.example/a.svg" }),
  );
  sqlite.prepare(
    `INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind)
     VALUES
       (?, ?, 'sec-lf', 'ci-lf-2', 'location_feature'),
       (?, ?, 'sec-lf', 'ci-lf-1', 'location_feature')`,
  ).run(TENANT_ID, LOCATION_ID, TENANT_ID, LOCATION_ID);
  sqlite.prepare(
    `INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url)
     VALUES ('ma-icon-1', ?, ?, 'image', 'icon1.svg', 'https://images.squarespace-cdn.com/icon1.svg')`,
  ).run(TENANT_ID, LOCATION_ID);
  sqlite.prepare(
    `INSERT INTO media_assets_metadata (media_asset_id, tenant_id, status)
     VALUES ('ma-icon-1', ?, 'active')`,
  ).run(TENANT_ID);
  sqlite.prepare(
    `INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order)
     VALUES ('mp-icon-0', ?, 'ma-icon-1', 'locations', ?, 'icon', 0)`,
  ).run(TENANT_ID, LOCATION_ID);

  // Disabled -> features array stays empty.
  sqlite.prepare(
    `INSERT INTO app_settings (id, tenant_id, setting_key, group_name, portal_name, value_type, default_value, value, enabled, is_global, target_table)
     VALUES ('s-feat', ?, 'booking.enable_feature_section', 'test', 'Feature Section', 'boolean', 'false', 'false', 1, 1, NULL)
     ON CONFLICT (tenant_id, setting_key) DO UPDATE SET value = 'false', enabled = 1`,
  ).run(TENANT_ID);
  const disabledRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/content/locations?cmsVersion=7"),
    envWithDb(),
    {},
  );
  assert.equal(disabledRes.status, 200);
  assert.deepEqual((await disabledRes.json()).locations.hotel.features, []);

  // Enabled -> sorted by slot (feature-1 before feature-2), unsafe iconUrls stripped, placement icon fills slot 1.
  sqlite.prepare(
    `UPDATE app_settings SET value = 'true' WHERE tenant_id = ? AND setting_key = 'booking.enable_feature_section'`,
  ).run(TENANT_ID);
  const enabledRes = await worker.fetch(
    new Request("https://book.urbancowboy.test/api/content/locations?cmsVersion=7"),
    envWithDb(),
    {},
  );
  assert.equal(enabledRes.status, 200);
  const features = (await enabledRes.json()).locations.hotel.features;
  assert.deepEqual(features, [
    {
      headline: "First Slot",
      paragraph: "Body 1",
      iconUrl: "https://images.squarespace-cdn.com/icon1.svg",
    },
    {
      headline: "Second Slot",
      paragraph: "Body 2",
      iconUrl: null,
    },
  ]);
});
