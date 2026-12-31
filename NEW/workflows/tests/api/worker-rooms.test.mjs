import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import worker from "../../../worker/src/index.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const TENANT_ID = "urban-cowboy";
const LOCATION_ID = "loc-catskills";
const HOTEL_ID = "mews-hotel-catskills";
const CONFIG_ID = "mews-config-catskills";
const BUILDING_ID = "bldg-alpine";
const ROOM_ID = "rt-alpine-suite";
const DRAFT_ROOM_ID = "rt-draft-suite";
const MEWS_CAT_ID = "9cbb022a-742f-4abe-9586-b10600706caf";
const DRAFT_MEWS_CAT_ID = "11111111-1111-4111-8111-111111111111";
const AMENITY_PUBLIC_ID = "am-tub";
const AMENITY_RESTRICTED_ID = "am-secret";
const MEDIA_ASSET_ID = "ma-alpine-1";
const PLACEMENT_ID = "mp-alpine-1";
const RATE_FLEX_ID = "rate-mews-flex";
const RATE_INTL_ID = "rate-mews-intl";
const D1_RATE_INTL_ID = "d1-rate-intl";
const PHOTO_URL =
  "https://cdn.prod.website-files.com/6abc810fd801e90511049adb/6ac89730346974fa55ed2a44_alpine-tub.jpg";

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
const originalFetch = globalThis.fetch;

before(() => {
  sqlite = new DatabaseSync(":memory:");
  const migrationsDir = resolve(repoRoot, "OLD/migrations");
  const manifest = JSON.parse(readFileSync(resolve(migrationsDir, "manifest.json"), "utf8"));
  for (const migration of manifest.migrations) {
    sqlite.exec(readFileSync(resolve(migrationsDir, migration.file), "utf8"));
  }

  sqlite
    .prepare(`INSERT INTO tenants (id, slug, name) VALUES (?, 'urban-cowboy', 'Urban Cowboy')`)
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO locations (id, tenant_id, slug, name, full_name, city, state, time_zone, mews_hotel_id)
       VALUES (?, ?, 'catskills', 'Catskills', 'Urban Cowboy Lodge Catskills', 'Big Indian', 'NY', 'America/New_York', ?)`,
    )
    .run(LOCATION_ID, TENANT_ID, HOTEL_ID);

  // Seed published building + group junction + hero media placement.
  sqlite
    .prepare(
      `INSERT INTO buildings (id, tenant_id, location_id, name, slug, subheadline, short_description, feature_benefits, sort_order, status)
       VALUES (?, ?, ?, 'Alpine Haus', 'alpine-haus', 'The Iconic Indoor Soak', 'Hillside suites overlooking the woods.', '21+ only', 1, 'published')`,
    )
    .run(BUILDING_ID, TENANT_ID, LOCATION_ID);
  sqlite
    .prepare(
      `INSERT INTO room_type_groups (tenant_id, location_id, id, name, sort_order, section_status, distance_from_lodge_feet, core_proximity, privacy_level)
       VALUES (?, ?, 'alpine', 'Alpine Haus', 1, 'designed', 288, 'near-core', 'standard')`,
    )
    .run(TENANT_ID, LOCATION_ID);
  sqlite
    .prepare(
      `INSERT INTO room_type_group_buildings (tenant_id, location_id, group_id, building_id)
       VALUES (?, ?, 'alpine', ?)`,
    )
    .run(TENANT_ID, LOCATION_ID, BUILDING_ID);

  // Seed published + draft room types.
  sqlite
    .prepare(
      `INSERT INTO room_types (id, tenant_id, location_id, building_id, mews_room_category_id, name, slug, short_description, long_description, sort_order)
       VALUES
         (?, ?, ?, ?, ?, 'Alpine Bathing Suite', 'alpine-bathing-suite', 'Short alpine copy', 'Long alpine copy', 1),
         (?, ?, ?, ?, ?, 'Draft Suite', 'draft-suite', 'Draft short', 'Draft long', 2)`,
    )
    .run(
      ROOM_ID,
      TENANT_ID,
      LOCATION_ID,
      BUILDING_ID,
      MEWS_CAT_ID,
      DRAFT_ROOM_ID,
      TENANT_ID,
      LOCATION_ID,
      BUILDING_ID,
      DRAFT_MEWS_CAT_ID,
    );
  sqlite
    .prepare(
      `INSERT INTO room_type_publications (tenant_id, room_type_id, status, state_source)
       VALUES (?, ?, 'published', 'editor'), (?, ?, 'draft', 'editor')`,
    )
    .run(TENANT_ID, ROOM_ID, TENANT_ID, DRAFT_ROOM_ID);

  // Seed building policy (one active guest-visible, one member-only hidden).
  sqlite
    .prepare(
      `INSERT INTO policies (id, tenant_id, type_id, name, slug, active, sort_order)
       VALUES
         ('pol-21', ?, 'room_type', 'Guests 21+ Only', 'guests_21_only', 1, 1),
         ('pol-member', ?, 'room_type', 'Members Only', 'members_only', 1, 2)`,
    )
    .run(TENANT_ID, TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, is_global, room_type_id, enabled, member_only, display_order, override_priority)
       VALUES
         ('pa-21', ?, 'pol-21', 'room_type', 0, ?, 1, 0, 1, 1),
         ('pa-member', ?, 'pol-member', 'room_type', 0, ?, 1, 1, 2, 2)`,
    )
    .run(TENANT_ID, ROOM_ID, TENANT_ID, ROOM_ID);

  // Seed media asset + building hero placement + room placement.
  sqlite
    .prepare(
      `INSERT INTO media_assets (id, tenant_id, location_id, kind, squarespace_url, squarespace_asset_id, original_filename)
       VALUES
         ('ma-bldg-hero', ?, ?, 'image', 'https://cdn.prod.website-files.com/hero.jpg', '6ac89730346974fa55ed2a99', 'alpine-hero.jpg'),
         (?, ?, ?, 'image', ?, '6ac89730346974fa55ed2a44', 'alpine-tub.jpg')`,
    )
    .run(TENANT_ID, LOCATION_ID, MEDIA_ASSET_ID, TENANT_ID, LOCATION_ID, PHOTO_URL);
  sqlite
    .prepare(
      `INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order)
       VALUES
         ('mp-bldg-hero', ?, 'ma-bldg-hero', 'buildings', ?, 'hero', 0),
         (?, ?, ?, 'room_types', ?, 'gallery', 0)`,
    )
    .run(TENANT_ID, BUILDING_ID, PLACEMENT_ID, TENANT_ID, MEDIA_ASSET_ID, ROOM_ID);

  // Seed published + draft room reviews.
  sqlite
    .prepare(`INSERT INTO review_sources (tenant_id, id, name, sort_order) VALUES (?, 'rs-exp', 'Expedia', 1)`)
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO room_type_reviews (id, tenant_id, room_type_id, review, review_source, review_url, review_date, reviewer_name_or_handle, status)
       VALUES
         ('rev-1', ?, ?, 'Unforgettable clawfoot soak.', 'rs-exp', 'https://example.com/rev', '2026-02-01T00:00:00.000Z', 'Alex', 'published'),
         ('rev-draft', ?, ?, 'Should not appear.', 'rs-exp', 'https://example.com/draft', '2026-02-02T00:00:00.000Z', 'Hidden', 'draft')`,
    )
    .run(TENANT_ID, ROOM_ID, TENANT_ID, ROOM_ID);

  // Seed published roomAmenities and roomGallery content_items + immutable snapshots.
  sqlite
    .prepare(
      `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status)
       VALUES
         ('ci-am-1', ?, ?, 'room_amenities', ?, 'published'),
         ('ci-gal-1', ?, ?, 'room_gallery', ?, 'published')`,
    )
    .run(TENANT_ID, LOCATION_ID, ROOM_ID, TENANT_ID, LOCATION_ID, ROOM_ID);

  const amenitiesSnapshot = JSON.stringify({
    items: [
      {
        id: ROOM_ID,
        payload: {
          mewsRoomCategoryId: MEWS_CAT_ID,
          migrated: true,
          amenities: [
            {
              amenityId: AMENITY_PUBLIC_ID,
              name: "Clawfoot Tub",
              shortName: "Clawfoot Tub",
              shortDescription: "Soak by the forest window",
              longDescription: "Long description",
              imagePath: "assets/icons/icons-simple/tub.svg",
              imageName: "tub.svg",
              displayOrder: 1,
              excluded: false,
            },
            {
              amenityId: AMENITY_RESTRICTED_ID,
              name: "Hidden Amenity",
              shortName: "Hidden Amenity",
              shortDescription: "Restricted unless hotspot",
              longDescription: null,
              imagePath: null,
              imageName: null,
              displayOrder: 2,
              excluded: true,
            },
          ],
        },
      },
    ],
  });
  const gallerySnapshot = JSON.stringify({
    items: [
      {
        id: ROOM_ID,
        payload: {
          mewsRoomCategoryId: MEWS_CAT_ID,
          items: [{ mediaAssetId: MEDIA_ASSET_ID, sourceUrl: PHOTO_URL }],
        },
      },
      {
        id: DRAFT_ROOM_ID,
        payload: {
          mewsRoomCategoryId: DRAFT_MEWS_CAT_ID,
          items: [{ mediaAssetId: "ma-draft", sourceUrl: "https://example.com/draft.jpg" }],
        },
      },
    ],
  });

  sqlite
    .prepare(
      `INSERT INTO published_snapshots (tenant_id, location_id, collection, version, payload_json, item_count, checksum)
       VALUES
         (?, '', 'roomAmenities', 'v1', ?, 1, 'chk-am'),
         (?, '', 'roomGallery', 'v1', ?, 2, 'chk-gal')`,
    )
    .run(TENANT_ID, amenitiesSnapshot, TENANT_ID, gallerySnapshot);
  sqlite
    .prepare(
      `INSERT INTO snapshot_pointers (tenant_id, location_id, collection, current_version)
       VALUES
         (?, '', 'roomAmenities', 'v1'),
         (?, '', 'roomGallery', 'v1')`,
    )
    .run(TENANT_ID, TENANT_ID);

  // Seed published approved hotspot + draft hotspot on same photo.
  sqlite
    .prepare(
      `INSERT INTO amenities_features (id, tenant_id, name, sort_order, active, is_global)
       VALUES (?, ?, 'Clawfoot Tub', 1, 1, 1)`,
    )
    .run(AMENITY_PUBLIC_ID, TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url)
       VALUES ('mv-alpine-1', ?, 1, '6ac89730346974fa55ed2a44', ?)`,
    )
    .run(MEDIA_ASSET_ID, PHOTO_URL);
  sqlite
    .prepare(
      `INSERT INTO photo_hotspot_mappings (id, tenant_id, placement_id, media_asset_id, amenity_id, source_x, source_y, source_version_id, display_order, source_width, source_height, exif_orientation, crop_left, crop_top, crop_width, crop_height, status, review_state, review_reason)
       VALUES
         ('hs-1', ?, ?, ?, ?, 0.5, 0.5, 'mv-alpine-1', 0, 1000, 1000, 1, 0, 0, 1000, 1000, 'published', 'approved', NULL),
         ('hs-draft', ?, ?, ?, ?, 0.2, 0.2, 'mv-alpine-1', 1, 1000, 1000, 1, 0, 0, 1000, 1000, 'draft', 'approved', NULL)`,
    )
    .run(TENANT_ID, PLACEMENT_ID, MEDIA_ASSET_ID, AMENITY_PUBLIC_ID, TENANT_ID, PLACEMENT_ID, MEDIA_ASSET_ID, AMENITY_PUBLIC_ID);

  // Seed COW-157 rate geo targeting rule excluding US for RATE_INTL_ID.
  sqlite
    .prepare(
      `INSERT INTO app_settings (id, tenant_id, setting_key, portal_name, value_type, default_value, value, enabled, is_global)
       VALUES ('set-geo', ?, 'booking.rate_geo_targeting', 'Rate Geo Targeting', 'boolean', 'false', 'true', 1, 0)
       ON CONFLICT(tenant_id, setting_key) DO UPDATE SET value = 'true', enabled = 1`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id)
       VALUES (?, ?, ?, 'Intl Exclusive', ?)`,
    )
    .run(D1_RATE_INTL_ID, TENANT_ID, LOCATION_ID, RATE_INTL_ID);
  sqlite
    .prepare(`INSERT INTO ref_geo_rules (tenant_id, rate_id, mode) VALUES (?, ?, 'exclude_us')`)
    .run(TENANT_ID, D1_RATE_INTL_ID);

  db = createD1Adapter(sqlite);
});

after(() => {
  globalThis.fetch = originalFetch;
  sqlite?.close();
});

const baseEnv = () => ({
  DB: db,
  TENANT_ID,
  MEWS_BASE_URL: "https://mews.example.test",
  MEWS_CLIENT: "TestClient",
  MEWS_HOTEL_ID: HOTEL_ID,
  MEWS_CONFIG_ID: CONFIG_ID,
});

const ctx = { waitUntil() {}, passThroughOnException() {} };

test("POST /api/mews/availability rejects invalid/rollover dates and inverted range", async () => {
  for (const body of [
    { startUtc: "2027-13-01", endUtc: "2027-13-03" },
    { startUtc: "2027-02-29", endUtc: "2027-03-02" },
    { startUtc: "2027-02-29T05:00:00.000Z", endUtc: "2027-03-02T05:00:00.000Z" },
    { startUtc: "2027-05-05", endUtc: "2027-05-05" },
  ]) {
    const res = await worker.fetch(
      new Request("https://book.example.test/api/mews/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      baseEnv(),
      ctx,
    );
    assert.equal(res.status, 400);
  }
});

test("POST /api/mews/availability accepts full UTC ISO timestamps from toPropertyUtc", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ RateGroups: [], Rates: [], RoomCategoryAvailabilities: [], ViolatedRestrictions: [] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  const res = await worker.fetch(
    new Request("https://book.example.test/api/mews/availability", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startUtc: "2027-01-08T05:00:00.000Z",
        endUtc: "2027-01-10T05:00:00.000Z",
        adults: 2,
        currencyCode: "USD",
        languageCode: "en-US",
      }),
    }),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 200);
});

test("POST /api/mews/availability blocks /booking/studio referer with 403", async () => {
  const res = await worker.fetch(
    new Request("https://book.example.test/api/mews/availability", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Referer: "https://book.example.test/booking/studio?roomLayout=photo",
      },
      body: JSON.stringify({ startUtc: "2027-07-10", endUtc: "2027-07-12" }),
    }),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "studio_live_api_disabled" });
});

test("POST /api/mews/availability merges Mews payload and applies COW-157 geo rate filtering", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        RateGroups: [{ Id: "rg-1", Name: { "en-US": "Flexible" } }],
        Rates: [
          { Id: RATE_FLEX_ID, Name: { "en-US": "Flex" }, GroupId: "rg-1" },
          { Id: RATE_INTL_ID, Name: { "en-US": "Intl Only" }, GroupId: "rg-1" },
        ],
        RoomCategoryAvailabilities: [
          {
            RoomCategoryId: MEWS_CAT_ID,
            AvailableRoomCount: 2,
            RoomOccupancyAvailabilities: [
              {
                Pricing: [
                  { RateId: RATE_FLEX_ID, Price: { TotalAmount: { USD: { GrossValue: 400 } } } },
                  { RateId: RATE_INTL_ID, Price: { TotalAmount: { USD: { GrossValue: 300 } } } },
                ],
              },
            ],
          },
        ],
        ViolatedRestrictions: [],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  // US visitor: RATE_INTL_ID filtered out.
  const usReq = new Request("https://book.example.test/api/mews/availability", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ startUtc: "2027-07-10", endUtc: "2027-07-12", adults: 2, currencyCode: "USD" }),
  });
  Object.defineProperty(usReq, "cf", { value: { country: "US" } });
  const usRes = await worker.fetch(usReq, baseEnv(), ctx);
  assert.equal(usRes.status, 200);
  const usBody = await usRes.json();
  assert.deepEqual(
    usBody.Rates.map((r) => r.Id),
    [RATE_FLEX_ID],
  );
  assert.deepEqual(
    usBody.RoomCategoryAvailabilities[0].RoomOccupancyAvailabilities[0].Pricing.map((p) => p.RateId),
    [RATE_FLEX_ID],
  );

  // FR visitor: both rates kept.
  const frReq = new Request("https://book.example.test/api/mews/availability", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ startUtc: "2027-07-10", endUtc: "2027-07-12", adults: 2, currencyCode: "USD" }),
  });
  Object.defineProperty(frReq, "cf", { value: { country: "FR" } });
  const frRes = await worker.fetch(frReq, baseEnv(), ctx);
  assert.equal(frRes.status, 200);
  const frBody = await frRes.json();
  assert.equal(frBody.Rates.length, 2);
});

test("GET /api/content/buildings returns published buildings, media, and guest-visible policies", async () => {
  const missingDbRes = await worker.fetch(
    new Request("https://book.example.test/api/content/buildings"),
    { ...baseEnv(), DB: undefined },
    ctx,
  );
  assert.equal(missingDbRes.status, 503);

  const res = await worker.fetch(
    new Request(`https://book.example.test/api/content/buildings?location=${LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Content-Source"), "d1");
  const body = await res.json();
  assert.equal(body.buildings.alpine.name, "Alpine Haus");
  assert.equal(body.buildings.alpine.heroImageUrl, "https://cdn.prod.website-files.com/hero.jpg");
  assert.deepEqual(
    body.buildings.alpine.policy.map((p) => p.slug),
    ["guests_21_only"],
  );
});

test("GET /api/content/room-type-reviews returns published reviews, snapshots, and room-scoped hotspots", async () => {
  const res = await worker.fetch(
    new Request(`https://book.example.test/api/content/room-type-reviews?location=${LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Content-Source"), "d1");
  const body = await res.json();

  assert.equal(body.amenitySource, "d1-published");
  assert.deepEqual(body.hotspots, {});
  assert.equal(body.reviews[MEWS_CAT_ID].quote, "Unforgettable clawfoot soak.");
  assert.equal(body.descriptions[MEWS_CAT_ID].shortDescription, "Short alpine copy");
  assert.equal(body.galleries[MEWS_CAT_ID].images[0], PHOTO_URL);
  assert.equal(body.galleries[DRAFT_MEWS_CAT_ID], undefined);

  assert.equal(body.amenities[MEWS_CAT_ID].length, 2);
  assert.equal(body.amenities[MEWS_CAT_ID][0].iconPath, "/assets/icons/icons-simple/tub.svg");
  assert.equal(body.amenities[MEWS_CAT_ID][1].restricted, true);

  const roomHotspots = body.hotspotsByRoom[MEWS_CAT_ID]["file:6ac89730346974fa55ed2a44"];
  assert.equal(body.hotspotsByRoom[ROOM_ID], undefined);
  assert.equal(roomHotspots.length, 1);
  assert.equal(roomHotspots[0].id, "hs-1");
  assert.equal(roomHotspots[0].x, 50);
  assert.equal(roomHotspots[0].y, 50);
  assert.equal(body.hotspotSourceCount, 1);
});

test("POST /api/mews/availability defaults to USD/en-US and returns 502 when all Mews calls fail", async () => {
  const capturedBodies = [];
  globalThis.fetch = async (_url, init) => {
    capturedBodies.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(JSON.stringify({ Message: "upstream boom" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  };
  const res = await worker.fetch(
    new Request("https://book.example.test/api/mews/availability", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startUtc: "2027-07-10",
        endUtc: "2027-07-12",
        adults: 2,
      }),
    }),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "mews_upstream_error" });
  assert.ok(capturedBodies.length > 0);
  for (const sent of capturedBodies) {
    assert.equal(sent.CurrencyCode, "USD");
    assert.equal(sent.LanguageCode, "en-US");
  }
});
