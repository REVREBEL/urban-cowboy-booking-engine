import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import worker from "../../../worker/src/index.ts";
import { resetCalendarEngineCache } from "../../../worker/src/lib/mews-calendar.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const TENANT_ID = "urban-cowboy";
const LOCATION_ID = "loc-catskills";
const HOTEL_ID = "mews-hotel-catskills";
const CONFIG_ID = "mews-config-catskills";
const SERVICE_ID = "mews-service-stay";
const GLOBAL_ICON_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SCOPED_ICON_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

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

  sqlite.prepare(`INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)`).run(
    TENANT_ID,
    "urban-cowboy",
    "Urban Cowboy",
  );
  sqlite.prepare(
    `INSERT INTO locations (id, tenant_id, slug, name, full_name, city, state, time_zone, mews_hotel_id)
     VALUES (?, ?, 'catskills', 'Catskills', 'Urban Cowboy Lodge Catskills', 'Big Indian', 'NY', 'America/New_York', ?)`,
  ).run(LOCATION_ID, TENANT_ID, HOTEL_ID);

  // Seed icons and Wordsmith copy groups/definitions.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
  sqlite.prepare(
    `INSERT INTO icons (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, view_box, is_global, status)
     VALUES (?, ?, 'Hammock', 'hammock-test', 'rooms', 'rooms', ?, 'h-global', 'nh-global', '0 0 24 24', 1, 'active')`,
  ).run(GLOBAL_ICON_ID, TENANT_ID, svg);
  sqlite.prepare(
    `INSERT INTO icons (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, view_box, is_global, status)
     VALUES (?, ?, 'Sauna', 'sauna-test', 'rooms', 'rooms', ?, 'h-scoped', 'nh-scoped', '0 0 24 24', 0, 'active')`,
  ).run(SCOPED_ICON_ID, TENANT_ID, svg);
  sqlite.prepare(
    `INSERT INTO icon_locations (tenant_id, icon_id, location_id) VALUES (?, ?, ?)`,
  ).run(TENANT_ID, SCOPED_ICON_ID, LOCATION_ID);

  sqlite.prepare(
    `INSERT INTO sys_app_copy_groups (id, name, description, sort_order)
     VALUES ('arrival-test', 'Feature Test', 'Test copy group', 1)
     ON CONFLICT(id) DO NOTHING`,
  ).run();
  sqlite.prepare(
    `INSERT INTO sys_app_copy (copy_key, group_name, group_id, portal_name, default_text, value_type, default_icon_path, is_global, sort_order)
     VALUES
       ('test.headline_1', 'Feature Test', 'arrival-test', 'Headline 1', 'System Headline', 'text', NULL, 0, 1),
       ('test.paragraph_1', 'Feature Test', 'arrival-test', 'Paragraph 1', 'System Body', 'text', NULL, 0, 2),
       ('test.icon_1', 'Feature Test', 'arrival-test', 'Icon 1', '', 'icon', '/assets/icons/icons-simple/hammock.svg', 0, 3)
     ON CONFLICT(copy_key) DO NOTHING`,
  ).run();

  // Tenant override on headline_1; property override on headline_1 (blank -> inherits tenant!) and icon_1.
  sqlite.prepare(
    `INSERT INTO app_copy (id, tenant_id, copy_key, is_global, value_type, custom_text, icon_id)
     VALUES
       ('ac-h1', ?, 'test.headline_1', 0, 'text', 'Tenant Headline', NULL),
       ('ac-p1', ?, 'test.paragraph_1', 0, 'text', 'Tenant Body', NULL),
       ('ac-i1', ?, 'test.icon_1', 0, 'icon', NULL, ?)`,
  ).run(TENANT_ID, TENANT_ID, TENANT_ID, GLOBAL_ICON_ID);
  sqlite.prepare(
    `INSERT INTO app_copy_locations (tenant_id, copy_id, location_id, global_flag, value_type, custom_text, icon_id)
     VALUES
       (?, 'ac-h1', ?, 0, 'text', '   ', NULL),
       (?, 'ac-p1', ?, 0, 'text', 'Property Body', NULL),
       (?, 'ac-i1', ?, 0, 'icon', NULL, ?)`,
  ).run(TENANT_ID, LOCATION_ID, TENANT_ID, LOCATION_ID, TENANT_ID, LOCATION_ID, SCOPED_ICON_ID);

  db = createD1Adapter(sqlite);
});

after(() => {
  sqlite?.close();
});

const mewsEnv = () => ({
  DB: db,
  TENANT_ID,
  MEWS_BASE_URL: "https://api.mews.test",
  MEWS_CLIENT: "test-client",
  MEWS_HOTEL_ID: HOTEL_ID,
  MEWS_CONFIG_ID: CONFIG_ID,
});

test("GET /api/content/app-copy enforces system/tenant/property precedence, blank inheritance, and scoped icons", async () => {
  const noDb = await worker.fetch(new Request("https://book.test/api/content/app-copy"), {}, {});
  assert.equal(noDb.status, 503);
  assert.equal((await noDb.json()).error, "d1_not_configured");

  const badLocation = await worker.fetch(
    new Request("https://book.test/api/content/app-copy?location=nonexistent"),
    mewsEnv(),
    {},
  );
  assert.equal(badLocation.status, 400);

  const badProp = await worker.fetch(
    new Request("https://book.test/api/content/app-copy?property=unknown"),
    mewsEnv(),
    {},
  );
  assert.equal(badProp.status, 404);

  const ok = await worker.fetch(
    new Request("https://book.test/api/content/app-copy?property=hotel"),
    mewsEnv(),
    {},
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "public, max-age=60, s-maxage=300");
  const body = await ok.json();
  const byKey = new Map(body.items.map((item) => [item.copyKey, item]));
  assert.equal(byKey.get("test.headline_1")?.text, "Tenant Headline");
  assert.equal(byKey.get("test.paragraph_1")?.text, "Property Body");
  assert.equal(
    byKey.get("test.icon_1")?.iconPath,
    `/api/icons/${SCOPED_ICON_ID}.svg?location=${LOCATION_ID}`,
  );
});

test("POST /api/mews/calendar validates input, blocks studio Referer, infers Min 2 LOS, maps restrictions, and caches", async () => {
  resetCalendarEngineCache();

  const studio = await worker.fetch(
    new Request("https://book.test/api/mews/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: "https://book.test/booking/studio" },
      body: JSON.stringify({ startDate: "2027-06-01", endDate: "2027-06-03" }),
    }),
    mewsEnv(),
    {},
  );
  assert.equal(studio.status, 403);
  assert.equal((await studio.json()).error, "studio_live_api_disabled");

  const invalid = await worker.fetch(
    new Request("https://book.test/api/mews/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "bad", endDate: "2027-06-03" }),
    }),
    mewsEnv(),
    {},
  );
  assert.equal(invalid.status, 400);

  for (const [startDate, endDate] of [
    ["2027-13-01", "2027-13-03"],
    ["2027-02-29", "2027-03-01"],
  ]) {
    const badCalendarDate = await worker.fetch(
      new Request("https://book.test/api/mews/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate, endDate }),
      }),
      mewsEnv(),
      {},
    );
    assert.equal(badCalendarDate.status, 400, `Expected 400 for ${startDate}..${endDate}`);
    assert.equal((await badCalendarDate.json()).error, "missing_or_invalid_dates");
  }

  const tooWide = await worker.fetch(
    new Request("https://book.test/api/mews/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2027-06-01", endDate: "2027-09-01" }),
    }),
    mewsEnv(),
    {},
  );
  assert.equal(tooWide.status, 400);
  assert.equal((await tooWide.json()).error, "calendar_range_out_of_bounds");

  const badProp = await worker.fetch(
    new Request("https://book.test/api/mews/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2027-06-01", endDate: "2027-06-03", property: "nope" }),
    }),
    mewsEnv(),
    {},
  );
  assert.equal(badProp.status, 400);

  const missingEnv = await worker.fetch(
    new Request("https://book.test/api/mews/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2027-06-01", endDate: "2027-06-03" }),
    }),
    {},
    {},
  );
  assert.equal(missingEnv.status, 503);

  const originalFetch = globalThis.fetch;
  let availabilityCalls = 0;
  try {
    globalThis.fetch = async (url, init) => {
      const target = String(url);
      if (target.endsWith("/configuration/get")) {
        return new Response(
          JSON.stringify({
            Configurations: [{ Id: CONFIG_ID, ServiceId: SERVICE_ID, Enterprise: { Id: HOTEL_ID } }],
            Services: [{ Id: SERVICE_ID, EnterpriseId: HOTEL_ID, IsActive: true }],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/services/getAvailability")) {
        return new Response(
          JSON.stringify({
            ApplicableRestrictions: [
              {
                Conditions: {
                  Type: "ClosedToArrival",
                  ResourceCategoryId: "cat-1",
                  StartUtc: "2027-06-01T04:00:00Z",
                  EndUtc: "2027-06-02T04:00:00Z",
                },
                Exceptions: { MinLength: "P0M2DT0H0M0S" },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/hotels/getAvailability")) {
        availabilityCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}"));
        const startDay = String(body.StartUtc).slice(0, 10);
        const endDay = String(body.EndUtc).slice(0, 10);
        const span = Math.round((Date.parse(endDay) - Date.parse(startDay)) / 86_400_000);
        // June 1 requires 2 nights; June 2 is available for 1 night at $420.
        if (startDay === "2027-06-01" && span === 1) {
          return new Response(JSON.stringify({ RoomCategoryAvailabilities: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            RoomCategoryAvailabilities: [
              {
                RoomCategoryId: "cat-1",
                RoomOccupancyAvailabilities: [
                  { Pricing: [{ Price: { TotalAmount: { USD: { NetValue: 420 } } } }] },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${target}`);
    };

    const coldRes = await worker.fetch(
      new Request("https://book.test/api/mews/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate: "2027-06-01", endDate: "2027-06-03", property: "hotel" }),
      }),
      mewsEnv(),
      {},
    );
    assert.equal(coldRes.status, 200);
    const cold = await coldRes.json();
    assert.equal(cold.dates["2027-06-01"]?.available, true);
    assert.equal(cold.dates["2027-06-01"]?.minNights, 2);
    assert.equal(cold.dates["2027-06-01"]?.restrictions?.[0]?.type, "ClosedToArrival");
    assert.equal(cold.dates["2027-06-02"]?.amount, 420);
    const callsAfterCold = availabilityCalls;
    assert.ok(callsAfterCold >= 3);

    const warmRes = await worker.fetch(
      new Request("https://book.test/api/mews/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate: "2027-06-01", endDate: "2027-06-03", property: "hotel" }),
      }),
      mewsEnv(),
      {},
    );
    assert.equal(warmRes.status, 200);
    assert.equal(availabilityCalls, callsAfterCold, "Warm cache should not re-query Mews");
  } finally {
    globalThis.fetch = originalFetch;
    resetCalendarEngineCache();
  }
});

test("POST /api/mews/voucher validates input, blocks studio Referer, fails closed without env, and proxies Mews", async () => {
  const studio = await worker.fetch(
    new Request("https://book.test/api/mews/voucher", {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: "https://book.test/booking/studio/" },
      body: JSON.stringify({ voucherCode: "FALL2026" }),
    }),
    mewsEnv(),
    {},
  );
  assert.equal(studio.status, 403);

  const missingCode = await worker.fetch(
    new Request("https://book.test/api/mews/voucher", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voucherCode: "   " }),
    }),
    mewsEnv(),
    {},
  );
  assert.equal(missingCode.status, 400);

  const noEnv = await worker.fetch(
    new Request("https://book.test/api/mews/voucher", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voucherCode: "FALL2026" }),
    }),
    {},
    {},
  );
  assert.equal(noEnv.status, 503);

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, init) => {
      const sent = JSON.parse(String(init?.body ?? "{}"));
      assert.equal(sent.HotelId, HOTEL_ID);
      assert.equal(sent.VoucherCode, "SUMMER");
      return new Response(JSON.stringify({ IsValid: true, RateIds: ["rate-1"] }), { status: 200 });
    };
    const ok = await worker.fetch(
      new Request("https://book.test/api/mews/voucher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voucherCode: "  SUMMER  " }),
      }),
      mewsEnv(),
      {},
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { IsValid: true, RateIds: ["rate-1"] });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
