// COW-155: Rates + Offers and reusable Rate Cards lifecycle & contract tests.
// Verifies:
// - Migration 0014 schema: sys_overlay_positions seeds (low/normal/high), rate_cards table, configurable_rate_cards view.
// - Commercial Rate Identity: rates table owns Mews authority (rate_product_id), pricing/commercial metadata, property scoping.
// - Reusable Rate Card Catalog: rate_cards table owns presentation (theme_id, overlay positions, artwork paths, default flags).
// - Independent lifecycles: deleting a rate card preserves the commercial rate; deleting a rate cascades to the card.
// - Constraints: unique default_card and is_default_theme per tenant; valid overlay positions.
// - Feature flag governance: booking.configurable_rate_cards governs mutations and guest display.
// - Guest resolution: disabled returns empty cards; enabled returns mapped D1 cards or falls back to Webflow if empty.
// - Tenant isolation: rates and cards are tenant-scoped.
// - Artwork upload: slot handling, image validation, and storage path persistence.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  listAdminRates,
  getAdminRate,
  createAdminRate,
  updateAdminRate,
  deleteAdminRate,
  listAdminRateCards,
  getAdminRateCard,
  saveAdminRateCard,
  deleteAdminRateCard,
  getRateCardLookups,
  resolveGuestRateCards,
  uploadRateCardArtwork,
  getRateCardArtworkFile,
  type RateCardsAdminCtx,
  type RateCardsAdminAuthorize,
} from "../worker/rate-cards-admin.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (relPath: string) => readFileSync(new URL(relPath, root), "utf8");

const TENANT_A = "urban-cowboy";
const TENANT_B = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const migrationFiles = readdirSync(new URL("../migration-history/0001-0048/", import.meta.url))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of migrationFiles) {
    const sql = read(`migration-history/0001-0048/${file}`);
    db.exec(sql);
  }

  // Seed Tenants & Locations
  db.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
      ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
      ('${TENANT_B}', 'other-tenant', 'Other Tenant');

    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'The Catskills'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Urban Cowboy Nashville');
  `);

  // Ensure configurable rate cards feature flag is enabled by default
  db.exec(`
    UPDATE app_settings
    SET value = 'true', enabled = 1
    WHERE setting_key = 'booking.configurable_rate_cards';
  `);

  // Seed Reference Theme for TENANT_A and TENANT_B
  for (const tid of [TENANT_A, TENANT_B]) {
    db.exec(`
      INSERT OR IGNORE INTO ref_colors(tenant_id, code, name, hex_value, active, sort_order, is_system_owned) VALUES
        ('${tid}', 'midnight', 'Midnight Black', '#111111', 1, 10, 0),
        ('${tid}', 'cowboy_gold', 'Cowboy Gold', '#FFB200', 1, 20, 0),
        ('${tid}', 'canvas', 'Canvas Beige', '#E2E4DD', 1, 30, 0);

      INSERT OR IGNORE INTO ref_fonts(tenant_id, code, name, css_family, fallback_font_code, active, is_system_owned) VALUES
        ('${tid}', 'sf_mono', 'SFMono Display', 'SFMono, monospace', 'monospace', 1, 0),
        ('${tid}', 'system_sans', 'System Sans Body', 'system-ui, sans-serif', 'sans_serif', 1, 0);

      INSERT OR IGNORE INTO ref_font_pairs(tenant_id, code, name, primary_font_code, secondary_font_code, is_system_owned) VALUES
        ('${tid}', 'cowboy_modern', 'Cowboy Modern Display', 'sf_mono', 'system_sans', 0);

      INSERT OR IGNORE INTO ref_themes(tenant_id, code, name, button_color_code, text_color_code, accent_color_code, card_fill_color_code, font_pair_code, button_style_code, border_style_code, is_system_owned) VALUES
        ('${tid}', 'cowboy_default', 'Default Cowboy Theme', 'cowboy_gold', 'midnight', 'cowboy_gold', 'canvas', 'cowboy_modern', 'filled', 'single', 0);
    `);
  }

  return db;
}

function makeD1Adapter(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return bound; },
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async all() {
          const rows = db.prepare(sql).all(...bound);
          return { results: rows };
        },
        async first(col?: string) {
          const row = db.prepare(sql).get(...bound) as Record<string, unknown> | undefined;
          if (!row) return null;
          if (col) return row[col] ?? null;
          return row;
        },
        async run() {
          const res = db.prepare(sql).run(...bound);
          return {
            success: true,
            meta: { changes: res.changes, last_row_id: Number(res.lastInsertRowid) },
          };
        },
      };
    },
    async batch(statements: any[]) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
    async exec(rawSql: string) {
      db.exec(rawSql);
      return { count: 1, duration: 0 };
    },
  };
}

function makeMockBucket() {
  const store = new Map<string, { body: Uint8Array; headers: Record<string, string> }>();
  return {
    store,
    async get(key: string) {
      const found = store.get(key);
      if (!found) return null;
      return {
        arrayBuffer: async () => found.body.buffer,
        body: found.body,
        httpMetadata: { contentType: found.headers["content-type"] },
      };
    },
    async put(key: string, data: ArrayBuffer | Uint8Array, opts?: any) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      store.set(key, {
        body: bytes,
        headers: { "content-type": opts?.httpMetadata?.contentType || "image/jpeg" },
      });
      return { key, size: bytes.length };
    },
  };
}

function makeCtx(db: any, req: Request, storageMock?: any, tenantId: string = TENANT_A): RateCardsAdminCtx {
  return {
    request: req,
    env: { DB: db, MEDIA_BUCKET: storageMock, TENANT_ID: tenantId } as any,
    waitUntil: () => {},
  };
}

function makeAuth(principal: Principal): RateCardsAdminAuthorize {
  return async () => principal;
}

const adminPrincipal: Principal = {
  sub: "admin-123",
  email: "admin@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT_A,
};

const otherTenantAdmin: Principal = {
  sub: "other-456",
  email: "admin@other.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT_B,
};

test("Migration 0018: sys_overlay_positions seeds and constraints", () => {
  const db = makeDb();
  const positions = db.prepare("SELECT * FROM sys_overlay_positions ORDER BY sort_order ASC").all() as any[];
  assert.equal(positions.length, 3);
  assert.deepEqual(
    positions.map((p) => p.code),
    ["low", "normal", "high"]
  );
  assert.equal(positions[0].name, "Low");
  assert.equal(positions[1].name, "Normal");
  assert.equal(positions[2].name, "High");
});

test("Migration 0018: rate_cards table constraints & unique default flags", () => {
  const db = makeDb();
  // Insert rate
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id)
    VALUES ('rate-1', '${TENANT_A}', 'Standard Rate', 'mews-prod-1')
  `).run();

  // Valid rate card in catalog
  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, name, theme_id, desktop_overlay_position_code, mobile_overlay_position_code, default_card, is_default_theme)
    VALUES ('${TENANT_A}', 'card-1', 'Standard Card', 'cowboy_default', 'normal', 'high', 1, 1)
  `).run();

  // Assign card to rate
  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-1', 'card-1')
  `).run();

  const card = db.prepare("SELECT * FROM rate_cards WHERE id = 'card-1'").get() as any;
  assert.ok(card);
  assert.equal(card.default_card, 1);
  assert.equal(card.is_default_theme, 1);

  // Constraint: invalid overlay position rejected
  assert.throws(() => {
    db.prepare(`
      INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code)
      VALUES ('${TENANT_A}', 'card-2', 'cowboy_default', 'invalid_pos', 'high')
    `).run();
  });

  // Unique constraint: second card with default_card = 1 for same tenant rejected
  assert.throws(() => {
    db.prepare(`
      INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code, default_card)
      VALUES ('${TENANT_A}', 'card-3', 'cowboy_default', 'normal', 'high', 1)
    `).run();
  });
});

test("Commercial Rate CRUD & Mews rate product authority", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Create Rate with Mews Authority
  const createReq = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "rate-best-flex",
      name: "Best Flexible Rate",
      rateProductId: "mews-product-flex-101",
      eyebrow: "Most Flexible",
      headline: "Book now, pay later",
      description: "Cancel up to 48 hours before arrival without penalty.",
      ctaLabel: "Reserve Room",
      memberOnly: false,
      status: "active",
    }),
  });

  const createRes = await createAdminRate(makeCtx(d1Adapter, createReq), auth);
  assert.equal(createRes.status, 201);
  const createdJson = (await createRes.json()) as any;
  assert.equal(createdJson.item.name, "Best Flexible Rate");
  assert.equal(createdJson.item.rateProductId, "mews-product-flex-101");

  // Missing Mews authority (rateProductId) is rejected
  const invalidReq = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Missing Authority Rate",
      // rateProductId missing
    }),
  });
  const invalidRes = await createAdminRate(makeCtx(d1Adapter, invalidReq), auth);
  assert.equal(invalidRes.status, 400);

  // Get Rate
  const getReq = new Request("http://localhost/api/admin/rates/rate-best-flex");
  const getRes = await getAdminRate(makeCtx(d1Adapter, getReq), "rate-best-flex", auth);
  assert.equal(getRes.status, 200);
  const getJson = (await getRes.json()) as any;
  assert.equal(getJson.rate.rateProductId, "mews-product-flex-101");
  assert.equal(getJson.rate.ctaLabel, "Reserve Room");

  // Update Rate
  const updateReq = new Request("http://localhost/api/admin/rates/rate-best-flex", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Best Flexible Rate (Updated)",
      ctaLabel: "Select Flexible Rate",
    }),
  });
  const updateRes = await updateAdminRate(makeCtx(d1Adapter, updateReq), "rate-best-flex", auth);
  assert.equal(updateRes.status, 200);
  const updateJson = (await updateRes.json()) as any;
  assert.equal(updateJson.item.name, "Best Flexible Rate (Updated)");
  assert.equal(updateJson.item.ctaLabel, "Select Flexible Rate");
  // Mews product authority preserved
  assert.equal(updateJson.item.rateProductId, "mews-product-flex-101");

  // List Rates
  const listReq = new Request("http://localhost/api/admin/rates");
  const listRes = await listAdminRates(makeCtx(d1Adapter, listReq), auth);
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as any;
  assert.equal(listJson.items.length, 1);
});

test("Reusable Rate Cards: assignment, theme, overlay positions & artwork paths", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Seed rate
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id, eyebrow, headline, description)
    VALUES ('rate-romance', '${TENANT_A}', 'Romance Package', 'mews-prod-romance', 'Couples', 'Special Getaway', 'Includes wine')
  `).run();

  // Lookups endpoint returns overlay positions and themes
  const lookupsReq = new Request("http://localhost/api/admin/rate-cards/lookups");
  const lookupsRes = await getRateCardLookups(makeCtx(d1Adapter, lookupsReq), auth);
  assert.equal(lookupsRes.status, 200);
  const lookupsJson = (await lookupsRes.json()) as any;
  assert.equal(lookupsJson.overlayPositions.length, 3);
  assert.ok(lookupsJson.themes.length >= 1);

  // Assign Rate Card Presentation
  const saveReq = new Request("http://localhost/api/admin/rate-cards/rate-romance", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      themeId: "cowboy_default",
      desktopOverlayPositionCode: "high",
      mobileOverlayPositionCode: "normal",
      fullCardPath: "/assets/rates/romance-full.jpg",
      compactCardPath: "/assets/rates/romance-compact.jpg",
      horizontalCardPath: "/assets/rates/romance-horiz.jpg",
      defaultCard: true,
      isDefaultTheme: true,
    }),
  });

  const saveRes = await saveAdminRateCard(makeCtx(d1Adapter, saveReq), "rate-romance", auth);
  if (saveRes.status !== 200) {
    console.error("saveAdminRateCard failed:", await saveRes.json());
  }
  assert.equal(saveRes.status, 200);
  const saveJson = (await saveRes.json()) as any;
  assert.equal(saveJson.item.rateId, "rate-romance");
  assert.equal(saveJson.item.desktopOverlayPositionCode, "high");
  assert.equal(saveJson.item.mobileOverlayPositionCode, "normal");
  assert.equal(saveJson.item.fullCardPath, "/assets/rates/romance-full.jpg");
  assert.equal(saveJson.item.themeId, "cowboy_default");

  // Get Rate Card
  const getReq = new Request("http://localhost/api/admin/rate-cards/rate-romance");
  const getRes = await getAdminRateCard(makeCtx(d1Adapter, getReq), "rate-romance", auth);
  assert.equal(getRes.status, 200);
  const getJson = (await getRes.json()) as any;
  assert.equal(getJson.card.rateName, "Romance Package");
  assert.equal(getJson.card.rateProductId, "mews-prod-romance");

  // List Rate Cards
  const listReq = new Request("http://localhost/api/admin/rate-cards");
  const listRes = await listAdminRateCards(makeCtx(d1Adapter, listReq), auth);
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as any;
  assert.equal(listJson.items.length, 1);
});

test("Deleting Rate Card removes presentation only; commercial rate is preserved", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id)
    VALUES ('rate-preserve', '${TENANT_A}', 'Preserved Rate', 'mews-preserve-1')
  `).run();

  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code)
    VALUES ('${TENANT_A}', 'rate-preserve', 'cowboy_default', 'normal', 'normal')
  `).run();

  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-preserve', 'rate-preserve')
  `).run();

  // Delete Card Presentation
  const delReq = new Request("http://localhost/api/admin/rate-cards/rate-preserve", {
    method: "DELETE",
  });
  const delRes = await deleteAdminRateCard(makeCtx(d1Adapter, delReq), "rate-preserve", auth);
  assert.equal(delRes.status, 200);

  // Rate card presentation assignment is gone
  const assignRow = db.prepare("SELECT * FROM rate_card_assignments WHERE rate_id = 'rate-preserve'").get();
  assert.equal(assignRow, undefined);

  // Commercial rate is intact
  const rateRow = db.prepare("SELECT * FROM rates WHERE id = 'rate-preserve'").get() as any;
  assert.ok(rateRow);
  assert.equal(rateRow.name, "Preserved Rate");
  assert.equal(rateRow.rate_product_id, "mews-preserve-1");
});

test("Deleting Rate cascades and deletes associated card presentation", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id)
    VALUES ('rate-cascade', '${TENANT_A}', 'Cascade Rate', 'mews-cascade-1')
  `).run();

  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code)
    VALUES ('${TENANT_A}', 'rate-cascade', 'cowboy_default', 'normal', 'normal')
  `).run();

  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-cascade', 'rate-cascade')
  `).run();

  // Delete Rate
  const delReq = new Request("http://localhost/api/admin/rates/rate-cascade", {
    method: "DELETE",
  });
  const delRes = await deleteAdminRate(makeCtx(d1Adapter, delReq), "rate-cascade", auth);
  assert.equal(delRes.status, 200);

  // Both rate and card presentation are deleted
  const rateRow = db.prepare("SELECT * FROM rates WHERE id = 'rate-cascade'").get();
  assert.equal(rateRow, undefined);
  const assignRow = db.prepare("SELECT * FROM rate_card_assignments WHERE rate_id = 'rate-cascade'").get();
  assert.equal(assignRow, undefined);
  const cardRow = db.prepare("SELECT * FROM rate_cards WHERE id = 'rate-cascade'").get();
  assert.equal(cardRow, undefined);
});

test("Feature Flag OFF: guest resolver returns empty cards & preserves D1 data", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Seed rate and rate card
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id, headline)
    VALUES ('rate-flag-test', '${TENANT_A}', 'Flagged Rate', 'mews-flag-1', 'Test Headline')
  `).run();
  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code)
    VALUES ('${TENANT_A}', 'rate-flag-test', 'cowboy_default', 'high', 'low')
  `).run();
  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-flag-test', 'rate-flag-test')
  `).run();

  // Turn feature flag OFF
  db.prepare(`
    UPDATE app_settings SET value = 'false', enabled = 0
    WHERE tenant_id = ? AND setting_key = 'booking.configurable_rate_cards'
  `).run(TENANT_A);

  const env = { DB: d1Adapter, TENANT_ID: TENANT_A };

  // Guest resolver returns empty cards when flag is off
  const guestRes = await resolveGuestRateCards(env);
  const guestResult = (await guestRes.json()) as any;
  assert.deepEqual(guestResult, { cards: [] });

  // D1 data is preserved
  const storedCard = db.prepare("SELECT * FROM rate_cards WHERE id = 'rate-flag-test'").get() as any;
  assert.ok(storedCard, "Rate card in D1 must not be deleted when flag is off");
  assert.equal(storedCard.desktop_overlay_position_code, "high");

  // Admin card mutation fails closed when flag is off
  const saveReq = new Request("http://localhost/api/admin/rate-cards/rate-flag-test", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      themeId: "cowboy_default",
      desktopOverlayPositionCode: "normal",
      mobileOverlayPositionCode: "normal",
    }),
  });
  const saveRes = await saveAdminRateCard(makeCtx(d1Adapter, saveReq), "rate-flag-test", auth);
  assert.equal(saveRes.status, 404);
  const saveJson = (await saveRes.json()) as any;
  assert.equal(saveJson.error, "feature_disabled");
});

test("Feature Flag ON: guest resolver maps D1 rate cards to RateCardConfig", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);

  // Seed rate and rate card
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id, eyebrow, headline, description, cta_label, status)
    VALUES ('rate-guest-on', '${TENANT_A}', 'Guest Rate On', 'mews-on-1', 'Eyebrow Text', 'Headline Text', 'Desc Text', 'Select Plan', 'published')
  `).run();
  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code, full_card_path, default_card)
    VALUES ('${TENANT_A}', 'rate-guest-on', 'cowboy_default', 'high', 'normal', '/img/guest.jpg', 1)
  `).run();
  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-guest-on', 'rate-guest-on')
  `).run();

  // Flag is ON (from makeDb)
  const env = { DB: d1Adapter, TENANT_ID: TENANT_A };
  const guestRes = await resolveGuestRateCards(env);
  const guestResult = (await guestRes.json()) as any;
  assert.ok(guestResult.cards.length >= 1);
  const matched = guestResult.cards.find((c: any) => c.id === "rate-guest-on");
  assert.ok(matched);
  assert.equal(matched.name, "Guest Rate On");
  assert.equal(matched.eyebrow, "Eyebrow Text");
  assert.equal(matched.headline, "Headline Text");
  assert.equal(matched.ctaLabel, "Select Plan");
  assert.equal(matched.desktopOverlayPosition, "high");
  assert.equal(matched.mobileOverlayPosition, "normal");
  assert.equal(matched.desktopArtworkUrl, "/img/guest.jpg");
  assert.equal(matched.isDefault, true);
});

test("guest rate cards honor the selected property and retain tenant-wide cards", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-catskills-only', '${TENANT_A}', 'loc-catskills', 'Catskills Only', 'mews-cat', 'published'),
      ('rate-nashville-only', '${TENANT_A}', 'loc-nashville', 'Nashville Only', 'mews-nash', 'published'),
      ('rate-tenant-wide', '${TENANT_A}', NULL, 'Tenant Wide', 'mews-global', 'published');
    INSERT INTO rate_cards (tenant_id, id, name) VALUES
      ('${TENANT_A}', 'card-catskills-only', 'Catskills Card'),
      ('${TENANT_A}', 'card-nashville-only', 'Nashville Card'),
      ('${TENANT_A}', 'card-tenant-wide', 'Tenant Wide Card');
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES
      ('${TENANT_A}', 'rate-catskills-only', 'card-catskills-only'),
      ('${TENANT_A}', 'rate-nashville-only', 'card-nashville-only'),
      ('${TENANT_A}', 'rate-tenant-wide', 'card-tenant-wide');
  `);

  const response = await resolveGuestRateCards(
    { DB: d1Adapter, TENANT_ID: TENANT_A },
    new Request("https://example.test/api/content/rate-cards?location=loc-catskills"),
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { cards: Array<{ id: string }> };
  assert.deepEqual(body.cards.map((card) => card.id).sort(), [
    "rate-catskills-only",
    "rate-tenant-wide",
  ]);

  db.prepare("UPDATE locations SET mews_hotel_id = 'mews-cat' WHERE tenant_id = ?1 AND id = 'loc-catskills'")
    .run(TENANT_A);
  const defaultPropertyResponse = await resolveGuestRateCards(
    { DB: d1Adapter, TENANT_ID: TENANT_A, MEWS_CONFIG_ID: "mews-cat" },
    new Request("https://example.test/api/content/rate-cards"),
  );
  assert.equal(defaultPropertyResponse.status, 200);
  const defaultBody = await defaultPropertyResponse.json() as { cards: Array<{ id: string }> };
  assert.deepEqual(defaultBody.cards.map((card) => card.id).sort(), [
    "rate-catskills-only",
    "rate-tenant-wide",
  ]);
  db.close();
});

test("Artwork upload: slot handling, image validation & storage persistence", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const bucket = makeMockBucket();
  const auth = makeAuth(adminPrincipal);

  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id)
    VALUES ('rate-art', '${TENANT_A}', 'Artwork Rate', 'mews-art-1')
  `).run();
  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code)
    VALUES ('${TENANT_A}', 'rate-art', 'cowboy_default', 'normal', 'normal')
  `).run();
  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-art', 'rate-art')
  `).run();

  // Upload valid JPEG image
  const fakeJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const formData = new FormData();
  formData.append("file", new Blob([fakeJpegBytes], { type: "image/jpeg" }), "hero.jpg");
  formData.append("slot", "full");

  const uploadReq = new Request("http://localhost/api/admin/rate-cards/artwork/rate-art", {
    method: "POST",
    body: formData,
  });

  const uploadRes = await uploadRateCardArtwork(makeCtx(d1Adapter, uploadReq, bucket), auth);
  assert.equal(uploadRes.status, 200);
  const uploadJson = (await uploadRes.json()) as any;
  assert.ok(uploadJson.path.startsWith("/assets/rate-cards/"));
  assert.equal(uploadJson.slot, "full");

  // Verify rate_cards record was updated in D1
  const cardRow = db.prepare("SELECT * FROM rate_cards WHERE id = 'rate-art'").get() as any;
  assert.equal(cardRow.full_card_path, uploadJson.path);

  // Non-image upload rejected
  const badFormData = new FormData();
  badFormData.append("file", new Blob(["not-an-image"], { type: "text/plain" }), "test.txt");
  badFormData.append("slot", "compact");
  const badReq = new Request("http://localhost/api/admin/rate-cards/artwork/rate-art", {
    method: "POST",
    body: badFormData,
  });
  const badRes = await uploadRateCardArtwork(makeCtx(d1Adapter, badReq, bucket), auth);
  assert.equal(badRes.status, 400);
});

test("Tenant isolation: rates and rate cards are scoped per tenant", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const authA = makeAuth(adminPrincipal);
  const authB = makeAuth(otherTenantAdmin);

  // Tenant A rate
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id)
    VALUES ('rate-a', '${TENANT_A}', 'Tenant A Rate', 'mews-a-1')
  `).run();

  // Tenant B rate
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id)
    VALUES ('rate-b', '${TENANT_B}', 'Tenant B Rate', 'mews-b-1')
  `).run();

  const listA = await (await listAdminRates(makeCtx(d1Adapter, new Request("http://localhost/api/admin/rates"), undefined, TENANT_A), authA)).json() as any;
  assert.equal(listA.items.length, 1);
  assert.equal(listA.items[0].id, "rate-a");

  const listB = await (await listAdminRates(makeCtx(d1Adapter, new Request("http://localhost/api/admin/rates"), undefined, TENANT_B), authB)).json() as any;
  assert.equal(listB.items.length, 1);
  assert.equal(listB.items[0].id, "rate-b");

  // Tenant A cannot mutate Tenant B rate
  const mutateReq = new Request("http://localhost/api/admin/rates/rate-b", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Hacked Rate" }),
  });
  const mutateRes = await updateAdminRate(makeCtx(d1Adapter, mutateReq, undefined, TENANT_A), "rate-b", authA);
  assert.equal(mutateRes.status, 404);
});

test("Rate Cards partial update preserves existing copy and artwork paths", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Seed rate with initial editorial copy
  db.prepare(`
    INSERT INTO rates (id, tenant_id, name, rate_product_id, eyebrow, headline, description, cta_label)
    VALUES ('rate-preserve', '${TENANT_A}', 'Preserved Rate', 'mews-p-1', 'Initial Eyebrow', 'Initial Headline', 'Initial Description', 'Initial CTA')
  `).run();

  // Seed rate card with initial artwork paths and card copy
  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code, eyebrow, headline, description, cta_label, full_card_path, compact_card_path)
    VALUES ('${TENANT_A}', 'rate-preserve', 'cowboy_default', 'normal', 'normal', 'Card Eyebrow', 'Card Headline', 'Card Description', 'Card CTA', '/img/existing-full.webp', '/img/existing-compact.webp')
  `).run();
  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES ('${TENANT_A}', 'rate-preserve', 'rate-preserve')
  `).run();

  // Partial update payload omitting copy fields and artwork paths (like RateCardsPanel does when updating theme/overlay)
  const partialPayload = {
    theme_id: "cowboy_default",
    desktop_overlay_position_code: "low",
    mobile_overlay_position_code: "high",
  };

  const req = new Request("http://localhost/api/admin/rate-cards/rate-preserve", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(partialPayload),
  });

  const res = await saveAdminRateCard(makeCtx(d1Adapter, req), "rate-preserve", auth);
  assert.equal(res.status, 200);
  const data = (await res.json()) as any;
  const card = data.card;

  // Verify copy is NOT erased
  assert.equal(card.eyebrow, "Card Eyebrow");
  assert.equal(card.headline, "Card Headline");
  assert.equal(card.description, "Card Description");
  assert.equal(card.cta_label, "Card CTA");

  // Verify artwork paths are NOT erased
  assert.equal(card.full_card_path, "/img/existing-full.webp");
  assert.equal(card.compact_card_path, "/img/existing-compact.webp");

  // Verify database row
  const dbCard = db.prepare("SELECT * FROM rate_cards WHERE id = 'rate-preserve'").get() as any;
  assert.equal(dbCard.eyebrow, "Card Eyebrow");
  assert.equal(dbCard.headline, "Card Headline");
  assert.equal(dbCard.description, "Card Description");
  assert.equal(dbCard.cta_label, "Card CTA");
  assert.equal(dbCard.full_card_path, "/img/existing-full.webp");
  assert.equal(dbCard.desktop_overlay_position_code, "low");
  assert.equal(dbCard.mobile_overlay_position_code, "high");
});

test("Location scoping on listAdminRateCards and getRateCardLookups", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);

  const scopedPrincipal: Principal = {
    sub: "scoped-user",
    email: "manager@catskills.com",
    groups: ["admin"],
    roles: ["viewer", "admin"],
    authorizedProperties: ["loc-catskills"],
    tenantId: TENANT_A,
  };
  const scopedAuth = makeAuth(scopedPrincipal);

  // Seed rates for Catskills and Nashville
  db.prepare(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id)
    VALUES
      ('rate-catskills', '${TENANT_A}', 'loc-catskills', 'Catskills Rate', 'mews-cat-1'),
      ('rate-nashville', '${TENANT_A}', 'loc-nashville', 'Nashville Rate', 'mews-nash-1')
  `).run();

  db.prepare(`
    INSERT INTO rate_cards (tenant_id, id, theme_id, desktop_overlay_position_code, mobile_overlay_position_code)
    VALUES
      ('${TENANT_A}', 'rate-catskills', 'cowboy_default', 'normal', 'normal'),
      ('${TENANT_A}', 'rate-nashville', 'cowboy_default', 'normal', 'normal')
  `).run();
  db.prepare(`
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id)
    VALUES
      ('${TENANT_A}', 'rate-catskills', 'rate-catskills'),
      ('${TENANT_A}', 'rate-nashville', 'rate-nashville')
  `).run();

  // 1. Querying foreign locationId explicitly returns 403 forbidden_property_scope
  const forbiddenReq = new Request("http://localhost/api/admin/rate-cards?locationId=loc-nashville");
  const forbiddenRes = await listAdminRateCards(makeCtx(d1Adapter, forbiddenReq), scopedAuth);
  assert.equal(forbiddenRes.status, 403);
  const forbiddenJson = (await forbiddenRes.json()) as any;
  assert.equal(forbiddenJson.error, "forbidden_property_scope");

  // 2. Querying own locationId explicitly returns 200 with only own items
  const allowedReq = new Request("http://localhost/api/admin/rate-cards?locationId=loc-catskills");
  const allowedRes = await listAdminRateCards(makeCtx(d1Adapter, allowedReq), scopedAuth);
  assert.equal(allowedRes.status, 200);
  const allowedJson = (await allowedRes.json()) as any;
  assert.equal(allowedJson.items.length, 1);
  assert.equal(allowedJson.items[0].rate_id, "rate-catskills");

  // 3. Querying without locationId filters automatically by authorizedProperties
  const autoReq = new Request("http://localhost/api/admin/rate-cards");
  const autoRes = await listAdminRateCards(makeCtx(d1Adapter, autoReq), scopedAuth);
  assert.equal(autoRes.status, 200);
  const autoJson = (await autoRes.json()) as any;
  assert.equal(autoJson.items.length, 1);
  assert.equal(autoJson.items[0].rate_id, "rate-catskills");

  // 4. Lookups endpoint filters rates by authorizedProperties and provides theme id
  const lookupsRes = await getRateCardLookups(makeCtx(d1Adapter, new Request("http://localhost/api/admin/rate-cards/lookups")), scopedAuth);
  assert.equal(lookupsRes.status, 200);
  const lookupsJson = (await lookupsRes.json()) as any;
  assert.equal(lookupsJson.rates.length, 1);
  assert.equal(lookupsJson.rates[0].id, "rate-catskills");
  assert.equal(lookupsJson.rates[0].locationId, "loc-catskills");
  assert.equal(lookupsJson.rates[0].rateProductId, "mews-cat-1");
  assert.ok(lookupsJson.themes.length > 0);
  assert.equal(lookupsJson.themes[0].id, lookupsJson.themes[0].code);
});

test("Artwork upload scopes property authorization and serves non-immutable cache headers", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const bucket = makeMockBucket();

  const scopedPrincipal: Principal = {
    sub: "scoped-user",
    email: "manager@catskills.com",
    groups: ["admin"],
    roles: ["viewer", "admin"],
    authorizedProperties: ["loc-catskills"],
    tenantId: TENANT_A,
  };
  const scopedAuth = makeAuth(scopedPrincipal);

  db.prepare(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id)
    VALUES
      ('rate-cat-art', '${TENANT_A}', 'loc-catskills', 'Catskills Art Rate', 'mews-ca-1'),
      ('rate-nash-art', '${TENANT_A}', 'loc-nashville', 'Nashville Art Rate', 'mews-na-1')
  `).run();

  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const formA = new FormData();
  formA.append("file", new Blob([fakeJpeg], { type: "image/jpeg" }), "hero.jpg");
  formA.append("slot", "full");

  // 1. Scoped user attempting upload to unauthorized property rate returns 403
  const badReq = new Request("http://localhost/api/admin/rate-cards/artwork/rate-nash-art", {
    method: "POST",
    body: formA,
  });
  const badRes = await uploadRateCardArtwork(makeCtx(d1Adapter, badReq, bucket), scopedAuth);
  assert.equal(badRes.status, 403);
  const badJson = (await badRes.json()) as any;
  assert.equal(badJson.error, "forbidden_property_scope");

  // 2. Scoped user uploading to authorized property rate succeeds with timestamped versioned key
  const formB = new FormData();
  formB.append("file", new Blob([fakeJpeg], { type: "image/jpeg" }), "hero.jpg");
  formB.append("slot", "full");
  const okReq = new Request("http://localhost/api/admin/rate-cards/artwork/rate-cat-art", {
    method: "POST",
    body: formB,
  });
  const okRes = await uploadRateCardArtwork(makeCtx(d1Adapter, okReq, bucket), scopedAuth);
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as any;
  assert.match(okJson.storageKey, /rate-cards\/urban-cowboy\/rate-cat-art\/full\/\d+-hero\.jpg/);

  // 3. getRateCardArtworkFile returns non-immutable cache headers with max-age=86400 and stale-while-revalidate
  const fileReq = new Request(`http://localhost${okJson.path}`);
  const fileRes = await getRateCardArtworkFile(makeCtx(d1Adapter, fileReq, bucket));
  assert.equal(fileRes.status, 200);
  const cacheControl = fileRes.headers.get("Cache-Control");
  assert.ok(cacheControl?.includes("max-age=86400"));
  assert.ok(cacheControl?.includes("stale-while-revalidate=604800"));
  assert.ok(!cacheControl?.includes("immutable"));
});

test("Rate creation and update accepts snake_case and active status", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Create rate with snake_case and status="active"
  const createPayload = {
    name: "Summer Special",
    rate_product_id: "mews-summer-prod",
    status: "active",
    member_only: 1,
    eyebrow: "Limited Time",
    cta_label: "Book Special",
  };

  const createReq = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createPayload),
  });

  const createRes = await createAdminRate(makeCtx(d1Adapter, createReq), auth);
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as any;
  const rateId = createJson.rate.id;

  // Verify status is mapped to "published" and both camelCase/snake_case are populated
  assert.equal(createJson.rate.status, "published");
  assert.equal(createJson.rate.rateProductId, "mews-summer-prod");

  // Get rate
  const getReq = new Request(`http://localhost/api/admin/rates/${rateId}`);
  const getRes = await getAdminRate(makeCtx(d1Adapter, getReq), rateId, auth);
  const getJson = (await getRes.json()) as any;
  assert.equal(getJson.item.rate_product_id, "mews-summer-prod");
  assert.equal(getJson.item.rateProductId, "mews-summer-prod");
  assert.equal(getJson.item.status, "published");
  assert.equal(getJson.item.member_only, 1);
  assert.equal(getJson.item.memberOnly, true);
  assert.equal(getJson.item.cta_label, "Book Special");
  assert.equal(getJson.item.ctaLabel, "Book Special");
});

test("Rate update clears fields to SQL NULL when passed null (not string 'null')", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // 1. Create a rate with initial fields
  const createPayload = {
    name: "Winter Special",
    rate_product_id: "mews-winter-prod",
    status: "published",
    eyebrow: "Limited Time Offer",
    headline: "Stay Warm in Catskills",
    description: "Enjoy winter in the mountains",
    cta_label: "Reserve Now",
  };
  const createReq = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createPayload),
  });
  const createRes = await createAdminRate(makeCtx(d1Adapter, createReq), auth);
  assert.equal(createRes.status, 201);
  const rateId = ((await createRes.json()) as any).rate.id;

  // 2. Update the rate with explicit null values
  const updatePayload = {
    eyebrow: null,
    headline: null,
    description: null,
    cta_label: null,
    starts_at: null,
    ends_at: null,
  };
  const updateReq = new Request(`http://localhost/api/admin/rates/${rateId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updatePayload),
  });
  const updateRes = await updateAdminRate(makeCtx(d1Adapter, updateReq), rateId, auth);
  assert.equal(updateRes.status, 200);
  const updateJson = (await updateRes.json()) as any;

  assert.equal(updateJson.item.eyebrow, null);
  assert.equal(updateJson.item.headline, null);
  assert.equal(updateJson.item.description, null);
  assert.equal(updateJson.item.cta_label, null);

  // 3. Verify in SQLite directly that values are NULL, not the string "null"
  const row = db.prepare("SELECT eyebrow, headline, description, cta_label FROM rates WHERE id = ?").get(rateId) as any;
  assert.strictEqual(row.eyebrow, null);
  assert.strictEqual(row.headline, null);
  assert.strictEqual(row.description, null);
  assert.strictEqual(row.cta_label, null);
});

test("Setting a second defaultCard replaces previous default without unique constraint 500", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Create Rate 1 and Rate 2
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-card-def-1', '${TENANT_A}', 'loc-catskills', 'Rate Def 1', 'prod-1', 'published'),
      ('rate-card-def-2', '${TENANT_A}', 'loc-catskills', 'Rate Def 2', 'prod-2', 'published');
  `);

  // Save Card 1 as default
  const card1Req = new Request("http://localhost/api/admin/rate-cards/rate-card-def-1", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ defaultCard: true }),
  });
  const card1Res = await saveAdminRateCard(makeCtx(d1Adapter, card1Req), "rate-card-def-1", auth);
  assert.equal(card1Res.status, 200);

  const card1Row = db.prepare("SELECT default_card FROM rate_cards WHERE id = 'rate-card-def-1'").get() as any;
  assert.equal(card1Row.default_card, 1);

  // Save Card 2 as default (must reset Card 1 and not violate idx_rate_cards_default_card)
  const card2Req = new Request("http://localhost/api/admin/rate-cards/rate-card-def-2", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ defaultCard: true }),
  });
  const card2Res = await saveAdminRateCard(makeCtx(d1Adapter, card2Req), "rate-card-def-2", auth);
  assert.equal(card2Res.status, 200);

  const card1RowAfter = db.prepare("SELECT default_card FROM rate_cards WHERE id = 'rate-card-def-1'").get() as any;
  const card2RowAfter = db.prepare("SELECT default_card FROM rate_cards WHERE id = 'rate-card-def-2'").get() as any;
  assert.equal(card1RowAfter.default_card, 0);
  assert.equal(card2RowAfter.default_card, 1);
});

test("deleteAdminRate preserves card configuration when feature flag is disabled", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // Seed rate and card configuration
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-preserve-test', '${TENANT_A}', 'loc-catskills', 'Preserve Test', 'prod-pres', 'published');
    INSERT INTO rate_cards (tenant_id, id, headline) VALUES
      ('${TENANT_A}', 'rate-preserve-test', 'Preserved Card Headline');
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES
      ('${TENANT_A}', 'rate-preserve-test', 'rate-preserve-test');
  `);

  // Disable feature flag
  db.exec(`
    UPDATE app_settings
    SET value = 'false', enabled = 0
    WHERE setting_key = 'booking.configurable_rate_cards';
  `);

  // Attempt delete while feature flag is disabled: should return 404 feature_disabled and NOT delete
  const delReq = new Request("http://localhost/api/admin/rates/rate-preserve-test", { method: "DELETE" });
  const delRes = await deleteAdminRate(makeCtx(d1Adapter, delReq), "rate-preserve-test", auth);
  assert.equal(delRes.status, 404);
  const delJson = (await delRes.json()) as any;
  assert.equal(delJson.error, "feature_disabled");

  // Verify rate and rate_cards still exist in database
  const cardStillExists = db.prepare("SELECT headline FROM rate_cards WHERE id = 'rate-preserve-test'").get() as any;
  assert.equal(cardStillExists.headline, "Preserved Card Headline");

  // Re-enable feature flag
  db.exec(`
    UPDATE app_settings
    SET value = 'true', enabled = 1
    WHERE setting_key = 'booking.configurable_rate_cards';
  `);

  // Delete now succeeds and deletes both rate and card
  const delReq2 = new Request("http://localhost/api/admin/rates/rate-preserve-test", { method: "DELETE" });
  const delRes2 = await deleteAdminRate(makeCtx(d1Adapter, delReq2), "rate-preserve-test", auth);
  assert.equal(delRes2.status, 200);

  const cardGone = db.prepare("SELECT headline FROM rate_cards WHERE id = 'rate-preserve-test'").get();
  assert.equal(cardGone, undefined);
  assert.equal(cardGone, undefined);
  const rateGone = db.prepare("SELECT name FROM rates WHERE id = 'rate-preserve-test'").get();
  assert.equal(rateGone, undefined);
});

test("SVG artwork upload sanitizes malicious scripts and sets CSP sandbox headers", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const bucket = makeMockBucket();
  const auth = makeAuth(adminPrincipal);

  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-svg-test', '${TENANT_A}', 'loc-catskills', 'SVG Test', 'prod-svg', 'published');
  `);

  // 1. Attempt upload of SVG with script tag - must be rejected with 400 unsafe_svg_content
  const maliciousSvg = new TextEncoder().encode("<svg><script>alert('xss')</script><circle r='10'/></svg>");
  const badForm = new FormData();
  badForm.append("file", new Blob([maliciousSvg], { type: "image/svg+xml" }), "xss.svg");
  badForm.append("slot", "full");

  const badReq = new Request("http://localhost/api/admin/rate-cards/artwork/rate-svg-test", {
    method: "POST",
    body: badForm,
  });
  const badRes = await uploadRateCardArtwork(makeCtx(d1Adapter, badReq, bucket), auth);
  assert.equal(badRes.status, 400);
  const badJson = (await badRes.json()) as any;
  assert.equal(badJson.error, "unsafe_svg_content");

  // 2. Safe SVG upload succeeds
  const safeSvg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><circle cx='10' cy='10' r='5'/></svg>");
  const okForm = new FormData();
  okForm.append("file", new Blob([safeSvg], { type: "image/svg+xml" }), "safe.svg");
  okForm.append("slot", "full");

  const okReq = new Request("http://localhost/api/admin/rate-cards/artwork/rate-svg-test", {
    method: "POST",
    body: okForm,
  });
  const okRes = await uploadRateCardArtwork(makeCtx(d1Adapter, okReq, bucket), auth);
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as any;

  // 3. getRateCardArtworkFile serves SVG with CSP sandbox and nosniff
  const fileReq = new Request(`http://localhost${okJson.path}`);
  const fileRes = await getRateCardArtworkFile(makeCtx(d1Adapter, fileReq, bucket));
  assert.equal(fileRes.status, 200);
  assert.equal(fileRes.headers.get("Content-Type"), "image/svg+xml");
  assert.equal(fileRes.headers.get("Content-Security-Policy"), "default-src 'none'; sandbox");
  assert.equal(fileRes.headers.get("X-Content-Type-Options"), "nosniff");
});

test("Requirement 1: Independent, reusable Rate Card catalog without rate assignment & multi-rate assignment", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // 1. Create a standalone rate card in catalog without any rate assignment
  const standaloneReq = new Request("http://localhost/api/admin/rate-cards/card-standalone-1", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Seasonal Autumn Special",
      headline: "Autumn Getaway",
      theme: "rustic",
      assignedRateIds: [],
    }),
  });
  const standaloneRes = await saveAdminRateCard(makeCtx(d1Adapter, standaloneReq), "card-standalone-1", auth);
  assert.equal(standaloneRes.status, 200);

  // Verify standalone card exists in catalog and has no assignments
  const listReq1 = new Request("http://localhost/api/admin/rate-cards");
  const listRes1 = await listAdminRateCards(makeCtx(d1Adapter, listReq1), auth);
  assert.equal(listRes1.status, 200);
  const listJson1 = (await listRes1.json()) as any;
  const foundStandalone = listJson1.items.find((c: any) => c.id === "card-standalone-1");
  assert.ok(foundStandalone, "Standalone card must be present in catalog");
  assert.deepEqual(foundStandalone.assignedRateIds, []);

  // 2. Create two separate commercial rates
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-multi-1', '${TENANT_A}', 'loc-catskills', 'Rate 1', 'prod-m1', 'published'),
      ('rate-multi-2', '${TENANT_A}', 'loc-catskills', 'Rate 2', 'prod-m2', 'published');
  `);

  // 3. Assign both rates to the same catalog card
  const assignReq = new Request("http://localhost/api/admin/rate-cards/card-standalone-1", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      assignedRateIds: ["rate-multi-1", "rate-multi-2"],
    }),
  });
  const assignRes = await saveAdminRateCard(makeCtx(d1Adapter, assignReq), "card-standalone-1", auth);
  assert.equal(assignRes.status, 200);

  // Inspect card details
  const getCardReq = new Request("http://localhost/api/admin/rate-cards/card-standalone-1");
  const getCardRes = await getAdminRateCard(makeCtx(d1Adapter, getCardReq), "card-standalone-1", auth);
  assert.equal(getCardRes.status, 200);
  const getCardJson = (await getCardRes.json()) as any;
  assert.equal(getCardJson.item.id, "card-standalone-1");
  assert.deepEqual(getCardJson.item.assignedRateIds.sort(), ["rate-multi-1", "rate-multi-2"]);

  // 4. Verify rates list shows both rates linked to this card
  const rate1Req = new Request("http://localhost/api/admin/rates/rate-multi-1");
  const rate1Res = await getAdminRate(makeCtx(d1Adapter, rate1Req), "rate-multi-1", auth);
  assert.equal(rate1Res.status, 200);
  const rate1Json = (await rate1Res.json()) as any;
  assert.equal(rate1Json.rate.cardId, "card-standalone-1");

  // 5. Delete rate-multi-1: assignment is removed, but card remains in catalog and still assigned to rate-multi-2
  const delRateReq = new Request("http://localhost/api/admin/rates/rate-multi-1", { method: "DELETE" });
  const delRateRes = await deleteAdminRate(makeCtx(d1Adapter, delRateReq), "rate-multi-1", auth);
  assert.equal(delRateRes.status, 200);

  const cardStillInCatalog = db.prepare("SELECT id, name FROM rate_cards WHERE id = 'card-standalone-1'").get() as any;
  assert.ok(cardStillInCatalog, "Card must remain in catalog after one of its rates is deleted");

  const assignmentsLeft = db.prepare("SELECT rate_id FROM rate_card_assignments WHERE card_id = 'card-standalone-1'").all() as any[];
  assert.equal(assignmentsLeft.length, 1);
  assert.equal(assignmentsLeft[0].rate_id, "rate-multi-2");
});

test("Requirement 2: Protection against clearing the Mews product ID", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // 1. Create a commercial rate with rate_product_id
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-mews-guard', '${TENANT_A}', 'loc-catskills', 'Mews Rate', 'mews-prod-123', 'published');
  `);

  // 2. Attempt update with rate_product_id = null -> reject 400
  const nullReq = new Request("http://localhost/api/admin/rates/rate-mews-guard", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rate_product_id: null }),
  });
  const nullRes = await updateAdminRate(makeCtx(d1Adapter, nullReq), "rate-mews-guard", auth);
  assert.equal(nullRes.status, 400);
  const nullJson = (await nullRes.json()) as any;
  assert.equal(nullJson.error, "rate_product_id_cannot_be_cleared");

  // 3. Attempt update with rate_product_id = "" -> reject 400
  const emptyReq = new Request("http://localhost/api/admin/rates/rate-mews-guard", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rate_product_id: "   " }),
  });
  const emptyRes = await updateAdminRate(makeCtx(d1Adapter, emptyReq), "rate-mews-guard", auth);
  assert.equal(emptyRes.status, 400);
  const emptyJson = (await emptyRes.json()) as any;
  assert.equal(emptyJson.error, "rate_product_id_cannot_be_cleared");

  // 4. Attempt update with camelCase rateProductId = null -> reject 400
  const camelNullReq = new Request("http://localhost/api/admin/rates/rate-mews-guard", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rateProductId: null }),
  });
  const camelNullRes = await updateAdminRate(makeCtx(d1Adapter, camelNullReq), "rate-mews-guard", auth);
  assert.equal(camelNullRes.status, 400);
  const camelNullJson = (await camelNullRes.json()) as any;
  assert.equal(camelNullJson.error, "rate_product_id_cannot_be_cleared");

  // 5. Normal update without rate_product_id in payload preserves existing mews-prod-123
  const normalReq = new Request("http://localhost/api/admin/rates/rate-mews-guard", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Updated Mews Rate" }),
  });
  const normalRes = await updateAdminRate(makeCtx(d1Adapter, normalReq), "rate-mews-guard", auth);
  assert.equal(normalRes.status, 200);
  const normalJson = (await normalRes.json()) as any;
  assert.equal(normalJson.item.rate_product_id, "mews-prod-123");

  // 6. Valid replacement of rate_product_id succeeds
  const updateIdReq = new Request("http://localhost/api/admin/rates/rate-mews-guard", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rate_product_id: "mews-prod-456" }),
  });
  const updateIdRes = await updateAdminRate(makeCtx(d1Adapter, updateIdReq), "rate-mews-guard", auth);
  assert.equal(updateIdRes.status, 200);
  const updateIdJson = (await updateIdRes.json()) as any;
  assert.equal(updateIdJson.item.rate_product_id, "mews-prod-456");
});

test("Requirement 3: Separation of commercial rate and merchandising copy ownership", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  // 1. Create commercial rate with commercial copy
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, eyebrow, headline, description, cta_label, status) VALUES
      ('rate-copy-sep', '${TENANT_A}', 'loc-catskills', 'Base Rate', 'prod-sep', 'Commercial Eyebrow', 'Commercial Headline', 'Commercial Description', 'Book Commercial', 'published');
  `);

  // 2. Create card with distinct merchandising copy and assign to rate
  const cardReq = new Request("http://localhost/api/admin/rate-cards/card-copy-sep", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      eyebrow: "Merch Card Eyebrow",
      headline: "Merch Card Headline",
      description: "Merch Card Description",
      cta_label: "Merch Card CTA",
      assignedRateIds: ["rate-copy-sep"],
    }),
  });
  const cardRes = await saveAdminRateCard(makeCtx(d1Adapter, cardReq), "card-copy-sep", auth);
  assert.equal(cardRes.status, 200);

  // 3. Verify in SQLite that saving the card did NOT mutate the rates table
  const rateRow = db.prepare("SELECT eyebrow, headline, description, cta_label FROM rates WHERE id = 'rate-copy-sep'").get() as any;
  assert.equal(rateRow.eyebrow, "Commercial Eyebrow");
  assert.equal(rateRow.headline, "Commercial Headline");
  assert.equal(rateRow.description, "Commercial Description");
  assert.equal(rateRow.cta_label, "Book Commercial");

  // 4. Update the rate copy via updateAdminRate
  const updateRateReq = new Request("http://localhost/api/admin/rates/rate-copy-sep", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      eyebrow: "Updated Commercial Eyebrow",
      headline: "Updated Commercial Headline",
    }),
  });
  const updateRateRes = await updateAdminRate(makeCtx(d1Adapter, updateRateReq), "rate-copy-sep", auth);
  assert.equal(updateRateRes.status, 200);

  // 5. Verify rate_cards copy was NOT mutated by the rate update
  const cardRow = db.prepare("SELECT eyebrow, headline, description, cta_label FROM rate_cards WHERE id = 'card-copy-sep'").get() as any;
  assert.equal(cardRow.eyebrow, "Merch Card Eyebrow");
  assert.equal(cardRow.headline, "Merch Card Headline");
  assert.equal(cardRow.description, "Merch Card Description");
  assert.equal(cardRow.cta_label, "Merch Card CTA");

  // 6. Test guest resolver:
  // With card copy present, guest resolver reflects card copy
  const env = { DB: d1Adapter, TENANT_ID: TENANT_A };
  const guestRes = await resolveGuestRateCards(env);
  const guestJson = (await guestRes.json()) as any;
  const guestCard = guestJson.cards.find((c: any) => c.id === "rate-copy-sep");
  assert.ok(guestCard);
  assert.equal(guestCard.headline, "Merch Card Headline");
  assert.equal(guestCard.eyebrow, "Merch Card Eyebrow");

  // If card headline is null, guest resolver falls back to rate headline without altering DB
  db.exec(`UPDATE rate_cards SET headline = NULL WHERE id = 'card-copy-sep';`);
  const guestResFallback = await resolveGuestRateCards(env);
  const guestJsonFallback = (await guestResFallback.json()) as any;
  const guestCardFallback = guestJsonFallback.cards.find((c: any) => c.id === "rate-copy-sep");
  assert.ok(guestCardFallback);
  assert.equal(guestCardFallback.headline, "Updated Commercial Headline");
});

test("Finding P1: Property-scoped administrators cannot modify or delete shared cards assigned to unauthorized properties", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);

  // Scoped principal only authorized for loc-catskills
  const scopedPrincipal: Principal = {
    sub: "user-scoped-catskills",
    tenantId: TENANT_A,
    roles: ["admin"],
    authorizedProperties: ["loc-catskills"],
  };
  const scopedAuth = makeAuth(scopedPrincipal);

  // Seed two rates: one at loc-catskills and one at loc-nashville
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-catskills-shared', '${TENANT_A}', 'loc-catskills', 'Catskills Rate', 'prod-cat-1', 'published'),
      ('rate-nashville-shared', '${TENANT_A}', 'loc-nashville', 'Nashville Rate', 'prod-nash-1', 'published');
    INSERT INTO rate_cards (tenant_id, id, name, headline) VALUES
      ('${TENANT_A}', 'card-shared-cross', 'Shared Cross-Property Card', 'Shared Headline');
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES
      ('${TENANT_A}', 'rate-catskills-shared', 'card-shared-cross'),
      ('${TENANT_A}', 'rate-nashville-shared', 'card-shared-cross');
  `);

  // 1. Attempt to modify the shared card as Catskills-only admin -> must return 403 forbidden_property_scope
  const editReq = new Request("http://localhost/api/admin/rate-cards/card-shared-cross", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ headline: "Hacked Headline" }),
  });
  const editRes = await saveAdminRateCard(makeCtx(d1Adapter, editReq), "card-shared-cross", scopedAuth);
  assert.equal(editRes.status, 403);
  const editJson = (await editRes.json()) as any;
  assert.equal(editJson.error, "forbidden_property_scope");

  // 2. Attempt to delete the shared card as Catskills-only admin -> must return 403 forbidden_property_scope
  const delReq = new Request("http://localhost/api/admin/rate-cards/card-shared-cross", { method: "DELETE" });
  const delRes = await deleteAdminRateCard(makeCtx(d1Adapter, delReq), "card-shared-cross", scopedAuth);
  assert.equal(delRes.status, 403);
  const delJson = (await delRes.json()) as any;
  assert.equal(delJson.error, "forbidden_property_scope");

  // 3. Verify card still intact in database
  const cardRow = db.prepare("SELECT headline FROM rate_cards WHERE id = 'card-shared-cross'").get() as any;
  assert.equal(cardRow.headline, "Shared Headline");
});

test("Finding P1: Card details redact unauthorized property assignments in getAdminRateCard", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);

  const scopedPrincipal: Principal = {
    sub: "user-scoped-catskills",
    tenantId: TENANT_A,
    roles: ["viewer"],
    authorizedProperties: ["loc-catskills"],
  };
  const scopedAuth = makeAuth(scopedPrincipal);

  // Card assigned to both Catskills and Nashville
  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-cat-visible', '${TENANT_A}', 'loc-catskills', 'Catskills Rate', 'prod-cat-v', 'published'),
      ('rate-nash-hidden', '${TENANT_A}', 'loc-nashville', 'Nashville Rate', 'prod-nash-h', 'published');
    INSERT INTO rate_cards (tenant_id, id, name, headline) VALUES
      ('${TENANT_A}', 'card-details-scope', 'Multi Property Card', 'Multi Headline');
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES
      ('${TENANT_A}', 'rate-cat-visible', 'card-details-scope'),
      ('${TENANT_A}', 'rate-nash-hidden', 'card-details-scope');
  `);

  // Request card details as Catskills viewer
  const getReq = new Request("http://localhost/api/admin/rate-cards/card-details-scope");
  const getRes = await getAdminRateCard(makeCtx(d1Adapter, getReq), "card-details-scope", scopedAuth);
  assert.equal(getRes.status, 200);
  const getJson = (await getRes.json()) as any;

  // Must only contain rate-cat-visible, NOT rate-nash-hidden
  assert.deepEqual(getJson.item.assignedRateIds, ["rate-cat-visible"]);
  assert.equal(getJson.item.assignedRates.length, 1);
  assert.equal(getJson.item.assignedRates[0].id, "rate-cat-visible");
  assert.equal(getJson.item.assignedRates[0].locationId, "loc-catskills");
});

test("Finding P1: Artwork uploads reject standalone card IDs and shared cards for property-scoped admins", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const bucket = makeMockBucket();

  const scopedPrincipal: Principal = {
    sub: "user-scoped-catskills",
    tenantId: TENANT_A,
    roles: ["admin"],
    authorizedProperties: ["loc-catskills"],
  };
  const scopedAuth = makeAuth(scopedPrincipal);

  // Standalone card with no assignments
  db.exec(`
    INSERT INTO rate_cards (tenant_id, id, name, headline) VALUES
      ('${TENANT_A}', 'card-standalone-unassigned', 'Unassigned Card', 'Unassigned Headline');
  `);

  const fakeImage = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const form = new FormData();
  form.append("file", new Blob([fakeImage], { type: "image/webp" }), "test.webp");
  form.append("slot", "full");

  // 1. Property-scoped admin uploads artwork to standalone card ID -> must reject with 403
  const standaloneReq = new Request("http://localhost/api/admin/rate-cards/artwork/card-standalone-unassigned", {
    method: "POST",
    body: form,
  });
  const standaloneRes = await uploadRateCardArtwork(makeCtx(d1Adapter, standaloneReq, bucket), scopedAuth);
  assert.equal(standaloneRes.status, 403);
  const standaloneJson = (await standaloneRes.json()) as any;
  assert.equal(standaloneJson.error, "forbidden_property_scope");

  // 2. Global admin can upload to standalone card ID
  const globalAuth = makeAuth(adminPrincipal);
  const form2 = new FormData();
  form2.append("file", new Blob([fakeImage], { type: "image/webp" }), "test.webp");
  form2.append("slot", "full");
  const globalReq = new Request("http://localhost/api/admin/rate-cards/artwork/card-standalone-unassigned", {
    method: "POST",
    body: form2,
  });
  const globalRes = await uploadRateCardArtwork(makeCtx(d1Adapter, globalReq, bucket), globalAuth);
  assert.equal(globalRes.status, 200);
});

test("Finding P2: Card deletion cleans up legacy rate_card_configuration records without orphans", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const auth = makeAuth(adminPrincipal);

  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-legacy-clean-1', '${TENANT_A}', 'loc-catskills', 'Rate 1', 'prod-l1', 'published'),
      ('rate-legacy-clean-2', '${TENANT_A}', 'loc-catskills', 'Rate 2', 'prod-l2', 'published');
    INSERT INTO rate_cards (tenant_id, id, name) VALUES
      ('${TENANT_A}', 'card-legacy-clean', 'Legacy Clean Card');
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES
      ('${TENANT_A}', 'rate-legacy-clean-1', 'card-legacy-clean'),
      ('${TENANT_A}', 'rate-legacy-clean-2', 'card-legacy-clean');
    INSERT INTO rate_card_configuration (tenant_id, rate_id, desktop_overlay_position, mobile_overlay_position) VALUES
      ('${TENANT_A}', 'rate-legacy-clean-1', 'high', 'normal'),
      ('${TENANT_A}', 'rate-legacy-clean-2', 'low', 'high');
  `);

  // Delete card by card ID
  const delReq = new Request("http://localhost/api/admin/rate-cards/card-legacy-clean", { method: "DELETE" });
  const delRes = await deleteAdminRateCard(makeCtx(d1Adapter, delReq), "card-legacy-clean", auth);
  assert.equal(delRes.status, 200);

  // Verify rate_card_configuration has no leftover records for these rates
  const leftOverConfigs = db.prepare("SELECT * FROM rate_card_configuration WHERE rate_id IN ('rate-legacy-clean-1', 'rate-legacy-clean-2')").all();
  assert.equal(leftOverConfigs.length, 0, "No orphaned legacy configuration records should remain after card deletion");
});

test("Finding P2: Migration 0018 backfill handles duplicate defaults, missing rates and invalid values without failure", async () => {
  // Fresh memory db testing migration 0018 with messy legacy data
  const testDb = new DatabaseSync(":memory:");
  testDb.exec("PRAGMA foreign_keys = ON");

  // Run migrations 0001 through 0017
  const migrationFiles = readdirSync(new URL("../migration-history/0001-0048/", import.meta.url))
    .filter((f) => f.endsWith(".sql") && f < "0018")
    .sort();
  for (const file of migrationFiles) {
    testDb.exec(read(`migration-history/0001-0048/${file}`));
  }

  // Seed tenant, location, and rates
  testDb.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name) VALUES ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy');
    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES ('loc-catskills', '${TENANT_A}', 'catskills', 'Catskills');
    INSERT OR IGNORE INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('legacy-rate-1', '${TENANT_A}', 'loc-catskills', 'Rate 1', 'prod-1', 'published'),
      ('legacy-rate-2', '${TENANT_A}', 'loc-catskills', 'Rate 2', 'prod-2', 'published');
  `);

  // Simulate dirty legacy state with duplicate defaults and orphan record
  testDb.exec("PRAGMA foreign_keys = OFF");
  testDb.exec(`
    INSERT INTO rate_card_configuration (tenant_id, rate_id, default_card, desktop_overlay_position, mobile_overlay_position) VALUES
      ('${TENANT_A}', 'legacy-rate-1', 1, 'high', 'normal'),
      ('${TENANT_A}', 'legacy-rate-2', 1, 'weird_position', 'another_weird'),
      ('${TENANT_A}', 'legacy-orphan-rate', 1, 'low', 'low');
  `);
  testDb.exec("PRAGMA foreign_keys = ON");

  // Now apply migration 0018 - must NOT throw any unique constraint or foreign key errors
  const mig0018 = read("migration-history/0001-0048/0018_rate_cards_catalog.sql");
  assert.doesNotThrow(() => {
    testDb.exec(mig0018);
  }, "Migration 0018 must apply cleanly over legacy data with duplicates and orphans");

  // Verify cards exist in rate_cards
  const card1 = testDb.prepare("SELECT * FROM rate_cards WHERE id = 'legacy-rate-1'").get() as any;
  const card2 = testDb.prepare("SELECT * FROM rate_cards WHERE id = 'legacy-rate-2'").get() as any;
  const orphanCard = testDb.prepare("SELECT * FROM rate_cards WHERE id = 'legacy-orphan-rate'").get() as any;

  assert.ok(card1);
  assert.equal(card1.default_card, 1);
  assert.ok(card2);
  assert.equal(card2.default_card, 0, "Second duplicate default must be set to 0 to prevent index violation");
  assert.equal(card2.desktop_overlay_position_code, "normal", "Invalid overlay position must fall back to normal");
  assert.ok(orphanCard);
  assert.equal(orphanCard.default_card, 0);

  // Verify assignments: only legacy-rate-1 and legacy-rate-2 are assigned (orphan was not assigned because not in rates)
  const assignments = testDb.prepare("SELECT * FROM rate_card_assignments").all() as any[];
  assert.equal(assignments.length, 2);
  assert.ok(assignments.some((a) => a.rate_id === "legacy-rate-1"));
  assert.ok(assignments.some((a) => a.rate_id === "legacy-rate-2"));
});

test("Finding P1: Property-scoped administrators cannot change tenant-wide default designations or effective theme, leaving canonical and legacy defaults unchanged", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);

  // Seed two locations and a second theme
  db.exec(`
    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'Catskills'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Nashville');

    INSERT OR IGNORE INTO ref_themes(tenant_id, code, name, button_color_code, text_color_code, accent_color_code, card_fill_color_code, font_pair_code, button_style_code, border_style_code, is_system_owned) VALUES
      ('${TENANT_A}', 'neon_cowboy', 'Neon Cowboy', 'cowboy_gold', 'midnight', 'cowboy_gold', 'canvas', 'cowboy_modern', 'filled', 'single', 0);
  `);

  const globalAuth = makeAuth(adminPrincipal);
  const scopedPrincipal: Principal = {
    sub: "user-nash",
    email: "admin-nash@urbancowboy.com",
    groups: ["admin"],
    roles: ["admin"],
    tenantId: TENANT_A,
    authorizedProperties: ["loc-nashville"],
  };
  const scopedAuth = makeAuth(scopedPrincipal);

  // 1. Setup rates and cards across two properties: loc-catskills and loc-nashville
  const saveRateCatsReq = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "rate-catskills", name: "Catskills Rate", locationId: "loc-catskills", rateProductId: "prod-cats" }),
  });
  const saveRateCats = await createAdminRate(makeCtx(d1Adapter, saveRateCatsReq), globalAuth);
  assert.equal(saveRateCats.status, 201);

  const saveRateNashReq = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "rate-nashville", name: "Nashville Rate", locationId: "loc-nashville", rateProductId: "prod-nash" }),
  });
  const saveRateNash = await createAdminRate(makeCtx(d1Adapter, saveRateNashReq), globalAuth);
  assert.equal(saveRateNash.status, 201);

  const saveRateNash2Req = new Request("http://localhost/api/admin/rates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "rate-nashville-2", name: "Nashville Rate 2", locationId: "loc-nashville", rateProductId: "prod-nash-2" }),
  });
  const saveRateNash2 = await createAdminRate(makeCtx(d1Adapter, saveRateNash2Req), globalAuth);
  assert.equal(saveRateNash2.status, 201);

  // Catskills card is the portfolio default card and default theme
  const saveCardCatsReq = new Request("http://localhost/api/admin/rate-cards/card-catskills", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-catskills",
      name: "Catskills Default Card",
      rateId: "rate-catskills",
      themeId: "cowboy_default",
      defaultCard: true,
      isDefaultTheme: true,
    }),
  });
  const saveCardCats = await saveAdminRateCard(makeCtx(d1Adapter, saveCardCatsReq), "card-catskills", globalAuth);
  assert.equal(saveCardCats.status, 200);

  // Nashville card is a normal non-default card
  const saveCardNashReq = new Request("http://localhost/api/admin/rate-cards/card-nashville", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nashville",
      name: "Nashville Standard Card",
      rateId: "rate-nashville",
      themeId: "cowboy_default",
      defaultCard: false,
      isDefaultTheme: false,
    }),
  });
  const saveCardNash = await saveAdminRateCard(makeCtx(d1Adapter, saveCardNashReq), "card-nashville", globalAuth);
  assert.equal(saveCardNash.status, 200);

  // Verify baseline state
  const baselineCats = db.prepare("SELECT default_card, is_default_theme FROM rate_cards WHERE id = 'card-catskills'").get() as any;
  const baselineNash = db.prepare("SELECT default_card, is_default_theme FROM rate_cards WHERE id = 'card-nashville'").get() as any;
  const baselineLegacyCats = db.prepare("SELECT default_card FROM rate_card_configuration WHERE rate_id = 'rate-catskills'").get() as any;
  const baselineLegacyNash = db.prepare("SELECT default_card FROM rate_card_configuration WHERE rate_id = 'rate-nashville'").get() as any;

  assert.equal(baselineCats.default_card, 1);
  assert.equal(baselineCats.is_default_theme, 1);
  assert.equal(baselineNash.default_card, 0);
  assert.equal(baselineNash.is_default_theme, 0);
  assert.equal(baselineLegacyCats.default_card, 1);
  assert.equal(baselineLegacyNash.default_card, 0);

  // 2. Restricted Nashville admin attempts to designate Nashville card as defaultCard = true
  const trySetDefaultCardReq = new Request("http://localhost/api/admin/rate-cards/card-nashville", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nashville",
      defaultCard: true,
    }),
  });
  const trySetDefaultCard = await saveAdminRateCard(makeCtx(d1Adapter, trySetDefaultCardReq), "card-nashville", scopedAuth);
  assert.equal(trySetDefaultCard.status, 403, "Property-scoped admin must be forbidden from changing default card designation");
  const errCardBody = (await trySetDefaultCard.json()) as any;
  assert.equal(errCardBody.error, "forbidden_property_scope");

  // Verify both canonical and legacy defaults are unchanged!
  const afterTryCard = db.prepare("SELECT default_card FROM rate_cards WHERE id = 'card-catskills'").get() as any;
  const afterTryLegacy = db.prepare("SELECT default_card FROM rate_card_configuration WHERE rate_id = 'rate-catskills'").get() as any;
  assert.equal(afterTryCard.default_card, 1, "Catskills card must remain canonical default");
  assert.equal(afterTryLegacy.default_card, 1, "Catskills legacy config must remain default");

  // 3. Restricted Nashville admin attempts to designate Nashville card as isDefaultTheme = true
  const trySetDefaultThemeReq = new Request("http://localhost/api/admin/rate-cards/card-nashville", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nashville",
      isDefaultTheme: true,
    }),
  });
  const trySetDefaultTheme = await saveAdminRateCard(makeCtx(d1Adapter, trySetDefaultThemeReq), "card-nashville", scopedAuth);
  assert.equal(trySetDefaultTheme.status, 403, "Property-scoped admin must be forbidden from changing default theme designation");
  const errThemeBody = (await trySetDefaultTheme.json()) as any;
  assert.equal(errThemeBody.error, "forbidden_property_scope");

  // Verify canonical default theme is unchanged
  const afterTryTheme = db.prepare("SELECT is_default_theme FROM rate_cards WHERE id = 'card-catskills'").get() as any;
  assert.equal(afterTryTheme.is_default_theme, 1, "Catskills card must remain default theme");

  // 4. Restricted admin attempts to edit theme of an authorized card designated as default theme
  // Set up a default-theme card assigned to Nashville
  const saveDefThemeNashReq = new Request("http://localhost/api/admin/rate-cards/card-nash-def", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nash-def",
      name: "Nashville Default Theme Card",
      rateId: "rate-nashville-2",
      themeId: "cowboy_default",
      isDefaultTheme: true,
    }),
  });
  const saveDefThemeNash = await saveAdminRateCard(makeCtx(d1Adapter, saveDefThemeNashReq), "card-nash-def", globalAuth);
  assert.equal(saveDefThemeNash.status, 200);

  // Restricted admin tries to change its theme from cowboy_default to another theme
  const tryChangeThemeReq = new Request("http://localhost/api/admin/rate-cards/card-nash-def", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nash-def",
      themeId: "neon_cowboy",
    }),
  });
  const tryChangeTheme = await saveAdminRateCard(makeCtx(d1Adapter, tryChangeThemeReq), "card-nash-def", scopedAuth);
  assert.equal(tryChangeTheme.status, 403, "Property-scoped admin must be forbidden from changing effective theme of default card");
  const errChangeThemeBody = (await tryChangeTheme.json()) as any;
  assert.equal(errChangeThemeBody.error, "forbidden_property_scope");

  // 5. Restricted admin attempts to delete default cards
  // Deleting Catskills default card (unauthorized property) -> 403
  const tryDelCatsCardReq = new Request("http://localhost/api/admin/rate-cards/card-catskills", { method: "DELETE" });
  const tryDelCatsCard = await deleteAdminRateCard(makeCtx(d1Adapter, tryDelCatsCardReq), "card-catskills", scopedAuth);
  assert.equal(tryDelCatsCard.status, 403);

  // Deleting Nashville default-theme card (authorized property, but default theme) -> 403
  const tryDelNashDefReq = new Request("http://localhost/api/admin/rate-cards/card-nash-def", { method: "DELETE" });
  const tryDelNashDef = await deleteAdminRateCard(makeCtx(d1Adapter, tryDelNashDefReq), "card-nash-def", scopedAuth);
  assert.equal(tryDelNashDef.status, 403, "Property-scoped admin must be forbidden from deleting default card");

  // 6. Preserve ordinary property-scoped card editing
  // Restricted Nashville admin updates ordinary presentation (headline, description, overlay positions) on non-default card
  const updateNashOrdinaryReq = new Request("http://localhost/api/admin/rate-cards/card-nashville", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nashville",
      headline: "Restricted Nashville Special",
      description: "Updated by authorized Nashville manager",
      desktopOverlayPosition: "high",
      defaultCard: false,
      isDefaultTheme: false,
    }),
  });
  const updateNashOrdinary = await saveAdminRateCard(makeCtx(d1Adapter, updateNashOrdinaryReq), "card-nashville", scopedAuth);
  assert.equal(updateNashOrdinary.status, 200, "Ordinary property-scoped card editing must succeed");
  const updatedData = db.prepare("SELECT headline, description, desktop_overlay_position_code FROM rate_cards WHERE id = 'card-nashville'").get() as any;
  assert.equal(updatedData.headline, "Restricted Nashville Special");
  assert.equal(updatedData.description, "Updated by authorized Nashville manager");
  assert.equal(updatedData.desktop_overlay_position_code, "high");

  // 7. Portfolio admin CAN update default designations
  const portfolioSetDefaultReq = new Request("http://localhost/api/admin/rate-cards/card-nashville", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "card-nashville",
      defaultCard: true,
    }),
  });
  const portfolioSetDefault = await saveAdminRateCard(makeCtx(d1Adapter, portfolioSetDefaultReq), "card-nashville", globalAuth);
  assert.equal(portfolioSetDefault.status, 200, "Portfolio admin must be permitted to change default card designation");
  const finalNash = db.prepare("SELECT default_card FROM rate_cards WHERE id = 'card-nashville'").get() as any;
  const finalCats = db.prepare("SELECT default_card FROM rate_cards WHERE id = 'card-catskills'").get() as any;
  const finalLegacyNash = db.prepare("SELECT default_card FROM rate_card_configuration WHERE rate_id = 'rate-nashville'").get() as any;
  const finalLegacyCats = db.prepare("SELECT default_card FROM rate_card_configuration WHERE rate_id = 'rate-catskills'").get() as any;

  assert.equal(finalNash.default_card, 1);
  assert.equal(finalCats.default_card, 0);
  assert.equal(finalLegacyNash.default_card, 1);
  assert.equal(finalLegacyCats.default_card, 0);
});

test("Catalog deletion protects legacy defaults keyed by assigned rate IDs", async () => {
  const db = makeDb();
  const d1Adapter = makeD1Adapter(db);
  const scopedAuth = makeAuth({
    ...adminPrincipal,
    authorizedProperties: ["loc-catskills"],
  });

  db.exec(`
    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-legacy-guard-a', '${TENANT_A}', 'loc-catskills', 'Rate A', 'prod-guard-a', 'published'),
      ('rate-legacy-guard-b', '${TENANT_A}', 'loc-catskills', 'Rate B', 'prod-guard-b', 'published');
    INSERT INTO rate_cards (tenant_id, id, name, default_card, is_default_theme) VALUES
      ('${TENANT_A}', 'card-legacy-guard', 'Legacy Guard', 0, 0);
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES
      ('${TENANT_A}', 'rate-legacy-guard-a', 'card-legacy-guard'),
      ('${TENANT_A}', 'rate-legacy-guard-b', 'card-legacy-guard');
    INSERT INTO rate_card_configuration (tenant_id, rate_id, default_card, desktop_overlay_position, mobile_overlay_position) VALUES
      ('${TENANT_A}', 'rate-legacy-guard-a', 0, 'normal', 'normal'),
      ('${TENANT_A}', 'rate-legacy-guard-b', 1, 'normal', 'normal');
  `);

  const targetId = "card-legacy-guard";
  const request = () => new Request(`http://localhost/api/admin/rate-cards/${targetId}`, { method: "DELETE" });
  const snapshot = () => ({
    cards: db.prepare("SELECT * FROM rate_cards WHERE tenant_id = ? AND id = ?").all(TENANT_A, targetId),
    assignments: db.prepare("SELECT * FROM rate_card_assignments WHERE tenant_id = ? AND card_id = ? ORDER BY rate_id").all(TENANT_A, targetId),
    legacy: db.prepare("SELECT * FROM rate_card_configuration WHERE tenant_id = ? AND rate_id IN ('rate-legacy-guard-a','rate-legacy-guard-b') ORDER BY rate_id").all(TENANT_A),
  });
  const before = snapshot();

  const denied = await deleteAdminRateCard(makeCtx(d1Adapter, request()), targetId, scopedAuth);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json() as any).error, "forbidden_property_scope");
  assert.deepEqual(snapshot(), before, "Denied deletion must preserve card, assignments and legacy defaults");

  const allowed = await deleteAdminRateCard(makeCtx(d1Adapter, request()), targetId, makeAuth(adminPrincipal));
  assert.equal(allowed.status, 200);
  assert.deepEqual(snapshot(), { cards: [], assignments: [], legacy: [] });
});
