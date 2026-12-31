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
const OTHER_LOCATION_ID = "loc-nashville";
const HOTEL_ID = "mews-hotel-catskills";
const CONFIG_ID = "mews-config-catskills";
const POLICY_ITEM_ID = "ci-policy-catskills";
const POLICY_REV_ID = "cr-policy-catskills-1";
const RATE_PUB_ID = "rate-pub-1";
const RATE_DRAFT_ID = "rate-draft-1";
const CARD_DEFAULT_ID = "card-default-1";
const CARD_UNSAFE_ID = "card-unsafe-1";
const MEWS_RATE_ID = "dc6e0dbd-e472-4688-882f-b4bf01204ab4";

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
const ctx = { waitUntil() {}, passThroughOnException() {} };

function baseEnv(extra = {}) {
  return {
    DB: db,
    TENANT_ID,
    MEWS_HOTEL_ID: HOTEL_ID,
    MEWS_CONFIG_ID: CONFIG_ID,
    ...extra,
  };
}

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
  sqlite
    .prepare(
      `INSERT INTO locations (id, tenant_id, slug, name, full_name, city, state, time_zone, mews_hotel_id)
       VALUES (?, ?, 'nashville', 'Nashville', 'Urban Cowboy Nashville', 'Nashville', 'TN', 'America/Chicago', 'mews-hotel-nash')`,
    )
    .run(OTHER_LOCATION_ID, TENANT_ID);

  // Seed published policy-language content item + complete revision.
  sqlite
    .prepare(
      `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
       VALUES (?, ?, ?, 'policy', 'policy-language', 'published', ?)`,
    )
    .run(POLICY_ITEM_ID, TENANT_ID, LOCATION_ID, POLICY_REV_ID);
  const fullPolicy = {
    "refundable-language": "Free Cancellation",
    "refundable-language-sub-title": "Full deposit returned",
    "partially-refundable-language": "Deposit Kept",
    "partially-refundable-language-sub-title": "Deposit non-refundable",
    "non-refundable-language": "Non-Refundable",
    "non-refundable-language-sub-title": "Full stay charged",
    "at-time-of-booking": "Due Today",
    "at-time-of-booking-sub-title": "Charged on confirmation",
    "next-due-date": "Balance Due",
    "next-due-date-sub-title": "Auto-charged prior to arrival",
  };
  sqlite
    .prepare(
      `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at)
       VALUES (?, ?, 1, ?, datetime('now'))`,
    )
    .run(POLICY_REV_ID, POLICY_ITEM_ID, JSON.stringify(fullPolicy));

  // Ensure Wordsmith policy-language override rows (use existing seeded sys_app_copy if present).
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO sys_app_copy_groups (id, name, description, sort_order)
       VALUES ('policy-language', 'Policy Language', 'Policy copy', 10)`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO sys_app_copy (copy_key, group_id, group_name, portal_name, default_text, value_type, is_global, sort_order)
       VALUES ('policy_language.refundable_language', 'policy-language', 'Policy Language', 'Refundable', 'System Default', 'text', 0, 1)`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO sys_app_copy (copy_key, group_id, group_name, portal_name, default_text, value_type, is_global, sort_order)
       VALUES ('policy_language.non_refundable_language', 'policy-language', 'Policy Language', 'Non-Refundable', 'System NR', 'text', 0, 2)`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO app_copy (id, tenant_id, copy_key, is_global, value_type, custom_text)
       VALUES ('ac-ref', ?, 'policy_language.refundable_language', 0, 'text', 'Tenant Refundable')`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO app_copy (id, tenant_id, copy_key, is_global, value_type, custom_text)
       VALUES ('ac-nr', ?, 'policy_language.non_refundable_language', 0, 'text', '   ')`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO app_copy_locations (tenant_id, copy_id, location_id, global_flag, value_type, custom_text)
       VALUES (?, 'ac-ref', ?, 0, 'text', 'Catskills Refundable')`,
    )
    .run(TENANT_ID, LOCATION_ID);

  // Seed colors, font, theme, rate cards, rates, and assignment.
  sqlite
    .prepare(
      `INSERT INTO ref_colors (tenant_id, code, name, hex_value) VALUES (?, 'paper', 'Paper', '#F7F3EA')`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO ref_colors (tenant_id, code, name, hex_value) VALUES (?, 'bandana-red', 'Bandana Red', '#D65241')`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO ref_themes (tenant_id, code, name, button_style_code, border_style_code, button_color_code, text_color_code, accent_color_code)
       VALUES (?, 'default-cowboy', 'Default Cowboy', 'outline', 'double', 'paper', 'paper', 'bandana-red')`,
    )
    .run(TENANT_ID);
  sqlite
    .prepare(
      `INSERT INTO rate_cards (tenant_id, id, name, headline, description, full_card_path, compact_card_path, theme_id, is_default_theme, default_card)
       VALUES (?, ?, 'Fallback Theme Card', 'Stay Direct', 'Default description', 'https://cdn.prod.website-files.com/hero.jpg', 'javascript:alert(1)', 'default-cowboy', 1, 1)`,
    )
    .run(TENANT_ID, CARD_DEFAULT_ID);
  sqlite
    .prepare(
      `INSERT INTO rate_cards (tenant_id, id, name, headline, description, full_card_path, theme_id, is_default_theme, default_card)
       VALUES (?, ?, 'Draft Card', 'Hidden Draft', 'Must not leak', 'https://cdn.prod.website-files.com/draft.jpg', NULL, 0, 0)`,
    )
    .run(TENANT_ID, CARD_UNSAFE_ID);
  sqlite
    .prepare(
      `INSERT INTO rates (id, tenant_id, location_id, name, headline, description, rate_product_id, status)
       VALUES (?, ?, ?, 'Flexible Stay', 'Ride Easy', 'Flexible booking terms.', ?, 'published')`,
    )
    .run(RATE_PUB_ID, TENANT_ID, LOCATION_ID, MEWS_RATE_ID);
  sqlite
    .prepare(
      `INSERT INTO rates (id, tenant_id, location_id, name, headline, description, rate_product_id, status)
       VALUES (?, ?, ?, 'Draft Rate', 'Hidden', 'Draft terms.', 'draft-mews-id', 'draft')`,
    )
    .run(RATE_DRAFT_ID, TENANT_ID, LOCATION_ID);
  sqlite
    .prepare(
      `INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES (?, ?, ?)`,
    )
    .run(TENANT_ID, RATE_PUB_ID, CARD_DEFAULT_ID);
  sqlite
    .prepare(
      `INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES (?, ?, ?)`,
    )
    .run(TENANT_ID, RATE_DRAFT_ID, CARD_UNSAFE_ID);

  db = createD1Adapter(sqlite);
});

after(() => {
  sqlite?.close();
});

test("GET /api/content/policy-language returns 503 without DB or incomplete content", async () => {
  const noDbRes = await worker.fetch(
    new Request("https://book.example.test/api/content/policy-language"),
    baseEnv({ DB: undefined }),
    ctx,
  );
  assert.equal(noDbRes.status, 503);

  const missingLocRes = await worker.fetch(
    new Request(`https://book.example.test/api/content/policy-language?location=${OTHER_LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(missingLocRes.status, 503);
  assert.deepEqual(await missingLocRes.json(), { error: "d1_content_incomplete" });
});

test("GET /api/content/policy-language merges property overrides and ignores blank ones", async () => {
  const res = await worker.fetch(
    new Request(`https://book.example.test/api/content/policy-language?location=${LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Content-Source"), "d1");
  const body = await res.json();
  assert.equal(body.language.refundableLanguage, "Catskills Refundable");
  assert.equal(body.language.nonRefundableLanguage, "Non-Refundable");
  assert.equal(body.language.atTimeOfBooking, "Due Today");
});

test("GET /api/content/rate-cards enforces DB, property scope, draft exclusion, and artwork sanitization", async () => {
  const noDbRes = await worker.fetch(
    new Request("https://book.example.test/api/content/rate-cards"),
    baseEnv({ DB: undefined }),
    ctx,
  );
  assert.equal(noDbRes.status, 503);

  // Unconfigured trigger default (value = NULL) serves published cards.
  const res = await worker.fetch(
    new Request(`https://book.example.test/api/content/rate-cards?location=${LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Content-Source"), "d1");
  const body = await res.json();
  assert.equal(body.cards.length, 1);
  assert.equal(body.cards[0].mewsRateId, MEWS_RATE_ID);
  assert.equal(body.cards[0].buttonStyle, "outline");
  assert.equal(body.cards[0].borderStyle, "double");
  assert.equal(body.cards[0].desktopArtworkUrl, "https://cdn.prod.website-files.com/hero.jpg");
  assert.equal(body.cards[0].mobileArtworkUrl, null);

  // Ambiguous scope (both location and property) returns 400.
  const ambiguousRes = await worker.fetch(
    new Request(`https://book.example.test/api/content/rate-cards?location=${LOCATION_ID}&property=hotel`),
    baseEnv(),
    ctx,
  );
  assert.equal(ambiguousRes.status, 400);
  assert.deepEqual(await ambiguousRes.json(), { error: "invalid_property_scope" });

  // Unknown property returns 404.
  const unknownRes = await worker.fetch(
    new Request("https://book.example.test/api/content/rate-cards?property=unknown"),
    baseEnv(),
    ctx,
  );
  assert.equal(unknownRes.status, 404);
  assert.deepEqual(await unknownRes.json(), { error: "property_not_found" });

  // Explicitly disabled feature flag returns empty array with no-store.
  sqlite
    .prepare(
      `UPDATE app_settings SET value = 'false' WHERE tenant_id = ? AND setting_key = 'booking.configurable_rate_cards'`,
    )
    .run(TENANT_ID);
  const disabledRes = await worker.fetch(
    new Request(`https://book.example.test/api/content/rate-cards?location=${LOCATION_ID}`),
    baseEnv(),
    ctx,
  );
  assert.equal(disabledRes.status, 200);
  assert.equal(disabledRes.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await disabledRes.json(), { cards: [] });
});
