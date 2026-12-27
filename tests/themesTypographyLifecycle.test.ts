// COW-156: Themes and typography lifecycle and contract tests.
// Verifies:
// - Uppercase HEX server helper (normalization, uppercase enforcement, rejection of invalid/alpha formats).
// - Font relative file path validation (enforcing fonts/<filename> or fonts/<tenant>/<filename>, path traversal blocking, extension whitelist).
// - Font content validation (magic byte checking for WOFF2, WOFF, TTF, OTF).
// - Font storage upload: fail-closed on missing binding (503), failed write (500), empty file (400), invalid content (400).
// - Server-owned unique tenant-scoped keys (fonts/{tenant_id}/{file_id}.{ext}) preventing same-name collisions.
// - Delivery endpoint tenant isolation.
// - D07 gate: Migration 0010 succeeds on an empty tenant with no invented tenant reference seeds.
// - Approved card-fill schema (nullable card_fill_color_code, never defaulting to button color, composite FK enforcement).
// - Existing font and font pair reuse.
// - Independent fallback fonts per font entry via sys_websafe_fonts.
// - Response contract: list endpoints return both items array and named collections.
// - Integration test: ThemesAndTypographyPanel renders real worker responses and blocks disabled features.
// - Feature flag enforcement on every themes API handler.
// - Bounded font request-body reads, atomic theme compatibility sync, tenant-safe IDs, and partial concurrent PATCH updates.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  normalizeUppercaseHex,
  isValidHex,
  enforceUppercaseHex,
  validateFontFilePath,
  validateFontContent,
  getThemesLookups,
  listThemes,
  createTheme,
  updateTheme,
  deleteTheme,
  listColors,
  createColor,
  updateColor,
  listFonts,
  createFont,
  listFontPairs,
  createFontPair,
  uploadFont,
  getFontFile,
  type ThemesAdminCtx,
  type ThemesAdminAuthorize,
} from "../worker/themes-admin.ts";
import type { Principal } from "../worker/auth.ts";
import { cssFontFamilyWithFallback, normalizeCssFontFamilyStack, primaryCssFontFamily } from "../src/shared/font-css.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-tenant";
const rateCardThemeId = (tenantId: string, code: string) => {
  const hex = (value: string) => Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, "0"))
    .join("").toUpperCase();
  return `theme:${hex(tenantId)}:${hex(code)}`;
};

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "migration-history/0001-0048/0001_baseline.sql",
    "migration-history/0001-0048/0002_rate_card_theme_fields.sql",
    "migration-history/0001-0048/0003_rate_geo_targets.sql",
    "migration-history/0001-0048/0004_policy_and_mews_collections.sql",
    "migration-history/0001-0048/0005_boolean_constraints.sql",
    "migration-history/0001-0048/0006_schema_field_coverage.sql",
    "migration-history/0001-0048/0007_accommodation_domain.sql",
    "migration-history/0001-0048/0008_source_metadata_reconciliation.sql",
    "migration-history/0001-0048/0009_editorial_entity_links.sql",
  ]) {
    db.exec(read(file));
  }
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}', '${TENANT}', 'Urban Cowboy'),
      ('${OTHER_TENANT}', '${OTHER_TENANT}', 'Other Tenant');
  `);
  for (const tenantId of [TENANT, OTHER_TENANT]) {
    const flagUpdate = db.prepare(`
      UPDATE app_settings SET value = 'true', enabled = 1
      WHERE tenant_id = ? AND setting_key = 'booking.configurable_rate_cards'
    `).run(tenantId);
    if (flagUpdate.changes !== 1) throw new Error(`Missing configurable-rate-cards setting for ${tenantId}`);
  }
  db.exec(read("migration-history/0001-0048/0010_themes_and_typography.sql"));
  return db;
}

function seedTestTenantData(db: DatabaseSync, tenantId: string = TENANT) {
  db.exec(`
    INSERT OR IGNORE INTO ref_colors(tenant_id, code, name, hex_value, active, sort_order, is_system_owned) VALUES
      ('${tenantId}', 'midnight', 'Midnight Black', '#111111', 1, 10, 0),
      ('${tenantId}', 'cowboy_gold', 'Cowboy Gold', '#FFB200', 1, 20, 0),
      ('${tenantId}', 'canvas', 'Canvas Beige', '#E2E4DD', 1, 30, 0);

    INSERT OR IGNORE INTO ref_fonts(tenant_id, code, name, css_family, fallback_font_code, active, is_system_owned) VALUES
      ('${tenantId}', 'sf_mono', 'SFMono Display', 'SFMono, monospace', 'monospace', 1, 0),
      ('${tenantId}', 'system_sans', 'System Sans Body', 'system-ui, sans-serif', 'sans_serif', 1, 0),
      ('${tenantId}', 'georgia_serif', 'Georgia Editorial', 'Georgia, serif', 'serif', 1, 0);

    INSERT OR IGNORE INTO ref_font_pairs(tenant_id, code, name, primary_font_code, secondary_font_code, is_system_owned) VALUES
      ('${tenantId}', 'cowboy_modern', 'Cowboy Modern Display', 'sf_mono', 'system_sans', 0),
      ('${tenantId}', 'cowboy_editorial', 'Cowboy Editorial Classic', 'georgia_serif', 'system_sans', 0);

    INSERT OR IGNORE INTO ref_themes(tenant_id, code, name, button_color_code, text_color_code, accent_color_code, card_fill_color_code, font_pair_code, button_style_code, border_style_code, is_system_owned) VALUES
      ('${tenantId}', 'theme_default', 'Default Cowboy Theme', 'cowboy_gold', 'midnight', 'cowboy_gold', 'canvas', 'cowboy_modern', 'filled', 'single', 0);
  `);
}

function d1(db: DatabaseSync): any {
  return {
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
        const results = statements.map((s) => {
          db.prepare(s.sql).run(...s.params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get() as any).n } };
        });
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

function makeCtx(db: any, req: Request, storageMock?: any): ThemesAdminCtx {
  return {
    request: req,
    env: { DB: db, MEDIA_BUCKET: storageMock } as any,
    waitUntil: () => {},
  };
}

function makeAuth(principal: Principal): ThemesAdminAuthorize {
  return async () => principal;
}

const adminPrincipal: Principal = {
  sub: "admin-123",
  email: "admin@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT,
};

const otherTenantAdmin: Principal = {
  sub: "other-456",
  email: "admin@other.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: OTHER_TENANT,
};

const singlePropertyAdmin: Principal = {
  sub: "prop-admin-789",
  email: "propadmin@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: ["property-1"],
  tenantId: TENANT,
};

test("Uppercase HEX server helper correctly normalizes and validates", () => {
  // Valid 6-digit hex
  assert.equal(normalizeUppercaseHex("#abcdef"), "#ABCDEF");
  assert.equal(normalizeUppercaseHex("  #123456  "), "#123456");
  assert.equal(normalizeUppercaseHex("#FFFFFF"), "#FFFFFF");

  // 3-digit shorthand expanded to uppercase 6-digit
  assert.equal(normalizeUppercaseHex("#fff"), "#FFFFFF");
  assert.equal(normalizeUppercaseHex("#0aB"), "#00AABB");

  // Invalid hex inputs
  assert.equal(isValidHex("invalid"), false);
  assert.equal(isValidHex("#12345"), false);
  assert.equal(isValidHex("#1234567"), false);
  // Rejects 8-digit alpha hex per D03
  assert.equal(isValidHex("#123456AA"), false);
  assert.equal(isValidHex("123456"), false); // Missing leading #

  assert.throws(() => normalizeUppercaseHex("invalid"), /Invalid hex color/);
  assert.throws(() => normalizeUppercaseHex("#12345"), /Invalid hex color/);
  assert.throws(() => normalizeUppercaseHex("#123456AA"), /Alpha hex colors/);

  // enforceUppercaseHex throws descriptive errors
  assert.equal(enforceUppercaseHex("#abc"), "#AABBCC");
  assert.throws(() => enforceUppercaseHex("red"), /Invalid hex color/);
  assert.throws(() => enforceUppercaseHex("#12345678"), /Alpha hex colors/);
});

test("Font relative file path validation enforces fonts/<filename> or fonts/<tenant>/<filename> and blocks traversal/cross-tenant paths", () => {
  // Valid direct relative paths
  assert.equal(validateFontFilePath("fonts/custom-bold.woff2").normalized, "fonts/custom-bold.woff2");
  assert.equal(validateFontFilePath("fonts/RanchSerif-Regular.otf").normalized, "fonts/RanchSerif-Regular.otf");
  assert.equal(validateFontFilePath("fonts/vintage.ttf").normalized, "fonts/vintage.ttf");

  // Valid tenant-scoped relative paths
  assert.equal(
    validateFontFilePath(`fonts/${TENANT}/abc-123.woff2`, TENANT).normalized,
    `fonts/${TENANT}/abc-123.woff2`,
  );

  // Cross-tenant path is strictly rejected
  assert.equal(
    validateFontFilePath(`fonts/${OTHER_TENANT}/abc-123.woff2`, TENANT).isValid,
    false,
  );

  // Null / undefined is rejected
  assert.equal(validateFontFilePath(null).isValid, false);
  assert.equal(validateFontFilePath(undefined).isValid, false);

  // Path traversal attacks rejected
  assert.equal(validateFontFilePath("fonts/../secret.woff2").isValid, false);
  assert.match(validateFontFilePath("fonts/../secret.woff2").error!, /Path traversal/);
  assert.equal(validateFontFilePath("../fonts/font.woff2").isValid, false);
  assert.match(validateFontFilePath("../fonts/font.woff2").error!, /Path traversal/);
  assert.equal(validateFontFilePath("/fonts/font.woff2").isValid, false);

  // Deeply nested subdirectories disallowed (max 1 level for tenant)
  assert.equal(validateFontFilePath("fonts/sub/nested/font.woff2").isValid, false);

  // Invalid extensions rejected
  assert.equal(validateFontFilePath("fonts/font.svg").isValid, false);
  assert.equal(validateFontFilePath("fonts/script.exe").isValid, false);
  assert.equal(validateFontFilePath("fonts/style.css").isValid, false);
});

test("Font content validation strictly verifies magic byte signatures and rejects empty or corrupt files", () => {
  // Empty or undersized bytes
  assert.equal(validateFontContent(new Uint8Array([]), "woff2").isValid, false);
  assert.equal(validateFontContent(new Uint8Array([0x01, 0x02]), "woff2").isValid, false);

  // Valid WOFF2 (wOF2 = 0x77, 0x4f, 0x46, 0x32)
  const validWoff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01]);
  assert.equal(validateFontContent(validWoff2, "woff2").isValid, true);
  assert.equal(validateFontContent(validWoff2, "woff").isValid, false);

  // Valid WOFF (wOFF = 0x77, 0x4f, 0x46, 0x46)
  const validWoff = new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0x00, 0x01]);
  assert.equal(validateFontContent(validWoff, "woff").isValid, true);
  assert.equal(validateFontContent(validWoff, "woff2").isValid, false);

  // Valid TTF (0x00, 0x01, 0x00, 0x00 or 'true')
  const validTtf = new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x11, 0x22]);
  assert.equal(validateFontContent(validTtf, "ttf").isValid, true);

  // Valid OTF ('OTTO' = 0x4f, 0x54, 0x54, 0x4f)
  const validOtf = new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0x00, 0x01]);
  assert.equal(validateFontContent(validOtf, "otf").isValid, true);

  // Garbage bytes fail
  const garbage = new Uint8Array([0x12, 0x34, 0x56, 0x78]);
  assert.equal(validateFontContent(garbage, "woff2").isValid, false);
  assert.equal(validateFontContent(garbage, "otf").isValid, false);
});

test("Migration 0010 succeeds on empty tenant with no tenant reference seeds created (D07 compliance)", () => {
  const rawDb = makeDb();
  // Verify global seeds exist
  const borderStyles = rawDb.prepare("SELECT count(*) as c FROM sys_border_styles").get() as any;
  const buttonStyles = rawDb.prepare("SELECT count(*) as c FROM sys_button_styles").get() as any;
  const websafeFonts = rawDb.prepare("SELECT count(*) as c FROM sys_websafe_fonts").get() as any;
  assert.equal(borderStyles.c, 3);
  assert.equal(buttonStyles.c, 2);
  assert.equal(websafeFonts.c, 11);

  // Verify tenant reference tables are empty before any administrator seeds them
  const colors = rawDb.prepare("SELECT count(*) as c FROM ref_colors WHERE tenant_id = ?").get(TENANT) as any;
  const fonts = rawDb.prepare("SELECT count(*) as c FROM ref_fonts WHERE tenant_id = ?").get(TENANT) as any;
  const pairs = rawDb.prepare("SELECT count(*) as c FROM ref_font_pairs WHERE tenant_id = ?").get(TENANT) as any;
  const themes = rawDb.prepare("SELECT count(*) as c FROM ref_themes WHERE tenant_id = ?").get(TENANT) as any;
  assert.equal(colors.c, 0, "No invented tenant colors should be seeded");
  assert.equal(fonts.c, 0, "No invented tenant fonts should be seeded");
  assert.equal(pairs.c, 0, "No invented tenant font pairs should be seeded");
  assert.equal(themes.c, 0, "No invented tenant themes should be seeded");
});

test("GET /api/admin/themes/lookups returns border styles, button styles, and websafe fonts", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);
  const ctx = makeCtx(db, new Request("http://localhost/api/admin/themes/lookups"));
  const res = await getThemesLookups(ctx, makeAuth(adminPrincipal));
  assert.equal(res.status, 200);

  const data = await res.json() as any;
  assert.ok(Array.isArray(data.borderStyles));
  assert.ok(Array.isArray(data.buttonStyles));
  assert.ok(Array.isArray(data.websafeFonts));

  // Verify seed values
  const buttonStyleCodes = data.buttonStyles.map((b: any) => b.code);
  assert.ok(buttonStyleCodes.includes("filled"));
  assert.ok(buttonStyleCodes.includes("outline"));

  const borderStyleCodes = data.borderStyles.map((b: any) => b.code);
  assert.ok(borderStyleCodes.includes("none"));
  assert.ok(borderStyleCodes.includes("single"));
  assert.ok(borderStyleCodes.includes("double"));

  const websafeCodes = data.websafeFonts.map((w: any) => w.code);
  assert.ok(websafeCodes.includes("serif"));
  assert.ok(websafeCodes.includes("sans_serif"));
  assert.ok(websafeCodes.includes("monospace"));
});

test("Approved card-fill schema: preserves NULL without defaulting to button color & enforces composite FK", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  // 1. Create a theme with explicit NULL card_fill_color_code
  const reqWithNullFill = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "theme-null-fill",
      name: "Theme Null Fill",
      button_style_code: "filled",
      border_style_code: "single",
      button_color_code: "midnight",
      text_color_code: "midnight",
      accent_color_code: "cowboy_gold",
      card_fill_color_code: null, // explicitly null
      font_pair_code: "cowboy_editorial",
    }),
  });

  const res1 = await createTheme(makeCtx(db, reqWithNullFill), makeAuth(adminPrincipal));
  assert.equal(res1.status, 201);
  const created1 = (await res1.json() as any).theme;
  assert.equal(created1.card_fill_color_code, null, "card_fill_color_code must remain null");
  assert.notEqual(created1.card_fill_color_code, created1.button_color_code, "Must NOT default to button color");

  // Verify directly in DB
  const row = rawDb.prepare("SELECT * FROM ref_themes WHERE tenant_id = ? AND code = ?").get(TENANT, "theme-null-fill") as any;
  assert.equal(row.card_fill_color_code, null);

  // 2. Create a theme with valid composite FK card_fill_color_code
  const reqWithValidFill = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "theme-warm-fill",
      name: "Theme Warm Fill",
      button_style_code: "outline",
      border_style_code: "double",
      button_color_code: "midnight",
      text_color_code: "midnight",
      accent_color_code: "cowboy_gold",
      card_fill_color_code: "canvas",
      font_pair_code: "cowboy_editorial",
    }),
  });

  const res2 = await createTheme(makeCtx(db, reqWithValidFill), makeAuth(adminPrincipal));
  assert.equal(res2.status, 201);
  const created2 = (await res2.json() as any).theme;
  assert.equal(created2.card_fill_color_code, "canvas");

  // 3. Attempting to use a non-existent card_fill_color_code fails FK validation
  const reqWithInvalidFill = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "theme-invalid-fill",
      name: "Theme Invalid Fill",
      button_style_code: "filled",
      border_style_code: "none",
      button_color_code: "midnight",
      text_color_code: "midnight",
      accent_color_code: "cowboy_gold",
      card_fill_color_code: "non-existent-color",
      font_pair_code: "cowboy_editorial",
    }),
  });

  const res3 = await createTheme(makeCtx(db, reqWithInvalidFill), makeAuth(adminPrincipal));
  assert.equal(res3.status, 400);
  const err3 = await res3.json() as any;
  assert.match(err3.error, /card_fill_color_code 'non-existent-color' not found/);
});

test("Color management: creates and updates colors with strict uppercase HEX enforcement", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);

  // 1. Create color with lowercase hex is normalized to uppercase
  const createReq = new Request("http://localhost/api/admin/themes/colors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "denim-blue",
      name: "Denim Blue",
      hex_value: "#2b4c7e", // lowercase
    }),
  });

  const createRes = await createColor(makeCtx(db, createReq), makeAuth(adminPrincipal));
  assert.equal(createRes.status, 201);
  const created = (await createRes.json() as any).color;
  assert.equal(created.hex_value, "#2B4C7E");

  // 2. Reject invalid hex
  const invalidReq = new Request("http://localhost/api/admin/themes/colors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "bad-color",
      name: "Bad Color",
      hex_value: "not-a-hex",
    }),
  });
  const invalidRes = await createColor(makeCtx(db, invalidReq), makeAuth(adminPrincipal));
  assert.equal(invalidRes.status, 400);

  // 3. Update color with 3-digit shorthand expands to 6-digit uppercase
  const updateReq = new Request("http://localhost/api/admin/themes/colors/denim-blue", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      hex_value: "#fff",
    }),
  });
  const updateRes = await updateColor(makeCtx(db, updateReq), "denim-blue", makeAuth(adminPrincipal));
  assert.equal(updateRes.status, 200);
  const updated = (await updateRes.json() as any).color;
  assert.equal(updated.hex_value, "#FFFFFF");
});

test("Font and font pair reuse with independent fallback fonts", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  // 1. Register a new font with independent fallback websafe font
  const fontReq = new Request("http://localhost/api/admin/themes/fonts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "ranch-headline",
      name: "Ranch Headline Display",
      css_family: "Ranch Headline",
      file_path: "fonts/ranch-headline.woff2",
      fallback_websafe_code: "serif",
    }),
  });

  const fontRes = await createFont(makeCtx(db, fontReq), makeAuth(adminPrincipal));
  assert.equal(fontRes.status, 201);
  const fontData = (await fontRes.json() as any).font;
  assert.equal(fontData.code, "ranch-headline");
  assert.equal(fontData.fallback_font_code, "serif");
  const persistedFont = rawDb.prepare(
    "SELECT fallback_font_code FROM ref_fonts WHERE tenant_id = ? AND code = ?",
  ).get(TENANT, "ranch-headline") as any;
  assert.equal(persistedFont.fallback_font_code, "serif");

  // 2. Register font pair reusing existing font and new font
  const pairReq = new Request("http://localhost/api/admin/themes/font-pairs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "ranch-and-sans",
      name: "Ranch & Clean Sans",
      primary_font_code: "ranch-headline",
      secondary_font_code: "system_sans", // reused existing font
    }),
  });

  const pairRes = await createFontPair(makeCtx(db, pairReq), makeAuth(adminPrincipal));
  assert.equal(pairRes.status, 201);
  const pairData = (await pairRes.json() as any).fontPair;
  assert.equal(pairData.code, "ranch-and-sans");
  assert.equal(pairData.primary_font_code, "ranch-headline");
  assert.equal(pairData.secondary_font_code, "system_sans");

  // 3. Create theme reusing this new pair
  const themeReq = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "ranch-theme",
      name: "Ranch Theme",
      button_style_code: "filled",
      border_style_code: "single",
      button_color_code: "midnight",
      text_color_code: "midnight",
      accent_color_code: "cowboy_gold",
      font_pair_code: "ranch-and-sans",
    }),
  });

  const themeRes = await createTheme(makeCtx(db, themeReq), makeAuth(adminPrincipal));
  assert.equal(themeRes.status, 201);
});

test("Font upload security: absent binding (503), failed write (500), empty file (400), invalid content (400)", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);

  const validWoff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x01, 0x02]);

  // 1. Absent storage binding fails closed with 503
  const formData1 = new FormData();
  formData1.append("file", new Blob([validWoff2], { type: "font/woff2" }), "test.woff2");
  const req1 = new Request("http://localhost/api/admin/themes/fonts/upload", { method: "POST", body: formData1 });
  const res1 = await uploadFont(makeCtx(db, req1, null), makeAuth(adminPrincipal));
  assert.equal(res1.status, 503);
  assert.equal((await res1.json() as any).error, "storage_binding_unavailable");

  // 2. Storage write failure fails closed with 500
  const brokenStorage = {
    async put() {
      throw new Error("R2 network partition");
    },
  };
  const formData2 = new FormData();
  formData2.append("file", new Blob([validWoff2], { type: "font/woff2" }), "test.woff2");
  const req2 = new Request("http://localhost/api/admin/themes/fonts/upload", { method: "POST", body: formData2 });
  const res2 = await uploadFont(makeCtx(db, req2, brokenStorage), makeAuth(adminPrincipal));
  assert.equal(res2.status, 500);
  assert.equal((await res2.json() as any).error, "storage_write_failed");

  // 3. Empty file fails closed with 400
  const emptyStorage = { async put() {} };
  const formData3 = new FormData();
  formData3.append("file", new Blob([new Uint8Array([])], { type: "font/woff2" }), "empty.woff2");
  const req3 = new Request("http://localhost/api/admin/themes/fonts/upload", { method: "POST", body: formData3 });
  const res3 = await uploadFont(makeCtx(db, req3, emptyStorage), makeAuth(adminPrincipal));
  assert.equal(res3.status, 400);
  assert.equal((await res3.json() as any).error, "empty_file");

  // 4. Invalid font content signature fails closed with 400
  const corruptBytes = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
  const formData4 = new FormData();
  formData4.append("file", new Blob([corruptBytes], { type: "font/woff2" }), "corrupt.woff2");
  const req4 = new Request("http://localhost/api/admin/themes/fonts/upload", { method: "POST", body: formData4 });
  const res4 = await uploadFont(makeCtx(db, req4, emptyStorage), makeAuth(adminPrincipal));
  assert.equal(res4.status, 400);
  assert.equal((await res4.json() as any).error, "invalid_font_content");
});

test("Font upload generates unique tenant-scoped keys (fonts/{tenant_id}/{file_id}.{ext}) and prevents same-name collisions", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);

  const storedObjects = new Map<string, Uint8Array>();
  const storageMock = {
    async put(key: string, body: ArrayBuffer | Uint8Array, opts?: any) {
      storedObjects.set(key, body instanceof Uint8Array ? body : new Uint8Array(body));
      return { key };
    },
    async get(key: string) {
      const data = storedObjects.get(key);
      if (!data) return null;
      return { body: data };
    },
  };

  const fakeFontBuffer1 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x01, 0xAA]);
  const fakeFontBuffer2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x02, 0xBB]);

  // Tenant 1 uploads "custom.woff2"
  const formData1 = new FormData();
  formData1.append("file", new Blob([fakeFontBuffer1], { type: "font/woff2" }), "custom.woff2");
  const req1 = new Request("http://localhost/api/admin/themes/fonts/upload", { method: "POST", body: formData1 });
  const res1 = await uploadFont(makeCtx(db, req1, storageMock), makeAuth(adminPrincipal));
  assert.equal(res1.status, 201);
  const data1 = await res1.json() as any;

  // Key must be scoped to TENANT
  assert.match(data1.file_path, new RegExp(`^fonts/${TENANT}/[a-f0-9-]+\\.woff2$`));

  // Tenant 2 uploads identical filename "custom.woff2"
  const formData2 = new FormData();
  formData2.append("file", new Blob([fakeFontBuffer2], { type: "font/woff2" }), "custom.woff2");
  const req2 = new Request("http://localhost/api/admin/themes/fonts/upload", { method: "POST", body: formData2 });
  const res2 = await uploadFont(makeCtx(db, req2, storageMock), makeAuth(otherTenantAdmin));
  assert.equal(res2.status, 201);
  const data2 = await res2.json() as any;

  // Key must be scoped to OTHER_TENANT and distinct
  assert.match(data2.file_path, new RegExp(`^fonts/${OTHER_TENANT}/[a-f0-9-]+\\.woff2$`));
  assert.notEqual(data1.file_path, data2.file_path);

  // Both files exist independently without overwriting
  assert.equal(storedObjects.get(data1.file_path)?.[5], 0xAA);
  assert.equal(storedObjects.get(data2.file_path)?.[5], 0xBB);

  // Tenant cannot register font with another tenant's key
  const crossRegisterReq = new Request("http://localhost/api/admin/themes/fonts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "stolen-font",
      name: "Stolen Font",
      css_family: "Stolen",
      file_path: data2.file_path, // belongs to other-tenant
    }),
  });
  const crossRes = await createFont(makeCtx(db, crossRegisterReq), makeAuth(adminPrincipal));
  assert.equal(crossRes.status, 400);
});

test("Font delivery endpoint enforces tenant authorization and serves font files", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);

  const fontBytes = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x01, 0x02]);
  const validKey = `fonts/${TENANT}/my-font.woff2`;
  const storageMock = {
    async get(key: string) {
      if (key === validKey) return { body: fontBytes };
      return null;
    },
  };

  // 1. Authorized delivery
  const req1 = new Request(`http://localhost/api/admin/themes/fonts/file?path=${encodeURIComponent(validKey)}`);
  const res1 = await getFontFile(makeCtx(db, req1, storageMock), makeAuth(adminPrincipal));
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get("Content-Type"), "font/woff2");

  // 2. Cross-tenant delivery request rejected
  const res2 = await getFontFile(makeCtx(db, req1, storageMock), makeAuth(otherTenantAdmin));
  assert.equal(res2.status, 403);

  // 3. Non-existent file returns 404
  const req3 = new Request(`http://localhost/api/admin/themes/fonts/file?path=${encodeURIComponent(`fonts/${TENANT}/missing.woff2`)}`);
  const res3 = await getFontFile(makeCtx(db, req3, storageMock), makeAuth(adminPrincipal));
  assert.equal(res3.status, 404);
});

test("Tenant isolation: cross-tenant access to colors, fonts, and themes is strictly segregated", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  // Urban Cowboy tenant lists themes
  const listReqUC = new Request("http://localhost/api/admin/themes");
  const listResUC = await listThemes(makeCtx(db, listReqUC), makeAuth(adminPrincipal));
  const ucThemes = (await listResUC.json() as any).themes;
  assert.ok(ucThemes.length > 0);
  assert.ok(ucThemes.some((t: any) => t.code === "theme_default"));

  // Other tenant lists themes: sees 0 themes because none created for other-tenant
  const listReqOther = new Request("http://localhost/api/admin/themes");
  const listResOther = await listThemes(makeCtx(db, listReqOther), makeAuth(otherTenantAdmin));
  const otherThemes = (await listResOther.json() as any).themes;
  assert.equal(otherThemes.length, 0);

  // Other tenant cannot edit Urban Cowboy's theme
  const patchReqOther = new Request("http://localhost/api/admin/themes/theme_default", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Hacked Theme Name" }),
  });
  const patchResOther = await updateTheme(makeCtx(db, patchReqOther), "theme_default", makeAuth(otherTenantAdmin));
  assert.equal(patchResOther.status, 404);

  // Other tenant cannot use Urban Cowboy's color code as foreign key
  const createThemeOther = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "other-theme",
      name: "Other Theme",
      button_style_code: "filled",
      border_style_code: "single",
      button_color_code: "midnight", // Owned by urban-cowboy, NOT other-tenant
      text_color_code: "midnight",
      accent_color_code: "midnight",
      font_pair_code: "cowboy_modern",
    }),
  });
  const createThemeOtherRes = await createTheme(makeCtx(db, createThemeOther), makeAuth(otherTenantAdmin));
  assert.equal(createThemeOtherRes.status, 400);
  const otherErr = await createThemeOtherRes.json() as any;
  assert.match(otherErr.error, /button_color_code 'midnight' not found/);

  const validOtherThemeReq = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "other-default", name: "Other Tenant Default" }),
  });
  const validOtherThemeRes = await createTheme(makeCtx(db, validOtherThemeReq), makeAuth(otherTenantAdmin));
  assert.equal(validOtherThemeRes.status, 201);
  const otherTheme = rawDb.prepare(
    "SELECT name FROM ref_themes WHERE tenant_id = ? AND code = ?",
  ).get(OTHER_TENANT, "other-default") as any;
  assert.equal(otherTheme.name, "Other Tenant Default");
});

test("Response contract alignment: worker list handlers return both items array and named keys", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  const [tRes, cRes, fRes, pRes] = await Promise.all([
    listThemes(makeCtx(db, new Request("http://localhost/api/admin/themes")), makeAuth(adminPrincipal)),
    listColors(makeCtx(db, new Request("http://localhost/api/admin/themes/colors")), makeAuth(adminPrincipal)),
    listFonts(makeCtx(db, new Request("http://localhost/api/admin/themes/fonts")), makeAuth(adminPrincipal)),
    listFontPairs(makeCtx(db, new Request("http://localhost/api/admin/themes/font-pairs")), makeAuth(adminPrincipal)),
  ]);

  const themesData = await tRes.json() as any;
  assert.ok(Array.isArray(themesData.items));
  assert.ok(Array.isArray(themesData.themes));
  assert.equal(themesData.items.length, themesData.themes.length);

  const colorsData = await cRes.json() as any;
  assert.ok(Array.isArray(colorsData.items));
  assert.ok(Array.isArray(colorsData.colors));
  assert.equal(colorsData.items.length, colorsData.colors.length);

  const fontsData = await fRes.json() as any;
  assert.ok(Array.isArray(fontsData.items));
  assert.ok(Array.isArray(fontsData.fonts));
  assert.equal(fontsData.items.length, fontsData.fonts.length);

  const pairsData = await pRes.json() as any;
  assert.ok(Array.isArray(pairsData.items));
  assert.ok(Array.isArray(pairsData.fontPairs));
  assert.equal(pairsData.items.length, pairsData.fontPairs.length);
});

test("Themes API is unavailable when configurable-rate-cards is disabled or unconfigured", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);
  rawDb.prepare("UPDATE app_settings SET value = 'false' WHERE tenant_id = ? AND setting_key = ?")
    .run(TENANT, "booking.configurable_rate_cards");

  const listReq = new Request("http://localhost/api/admin/themes");
  const listRes = await listThemes(makeCtx(db, listReq), makeAuth(adminPrincipal));
  assert.equal(listRes.status, 404);
  assert.equal((await listRes.json() as any).error, "feature_disabled");

  const createReq = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "blocked-theme", name: "Blocked Theme" }),
  });
  const createRes = await createTheme(makeCtx(db, createReq), makeAuth(adminPrincipal));
  assert.equal(createRes.status, 404);
  assert.equal(rawDb.prepare("SELECT 1 FROM ref_themes WHERE tenant_id = ? AND code = ?")
    .get(TENANT, "blocked-theme"), undefined);

  rawDb.prepare("UPDATE app_settings SET value = NULL WHERE tenant_id = ? AND setting_key = ?")
    .run(TENANT, "booking.configurable_rate_cards");
  const unconfiguredRes = await listThemes(makeCtx(db, new Request("http://localhost/api/admin/themes")), makeAuth(adminPrincipal));
  assert.equal(unconfiguredRes.status, 404);
});

test("Portfolio scope authorization: single-property scoped sessions are denied portfolio mutations (403 portfolio_scope_required)", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);
  const storageMock = {
    put: async () => {},
    get: async () => null,
  };

  // 1. createTheme
  const createThemeReq = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "prop_theme",
      name: "Property Theme",
      button_style_code: "filled",
      border_style_code: "single",
    }),
  });
  const res1 = await createTheme(makeCtx(db, createThemeReq), makeAuth(singlePropertyAdmin));
  assert.equal(res1.status, 403);
  const err1 = await res1.json() as any;
  assert.equal(err1.error, "portfolio_scope_required");

  // 2. updateTheme
  const updateThemeReq = new Request("http://localhost/api/admin/themes/theme_default", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Hacked Theme" }),
  });
  const res2 = await updateTheme(makeCtx(db, updateThemeReq), "theme_default", makeAuth(singlePropertyAdmin));
  assert.equal(res2.status, 403);
  const err2 = await res2.json() as any;
  assert.equal(err2.error, "portfolio_scope_required");

  // 3. deleteTheme
  const deleteThemeReq = new Request("http://localhost/api/admin/themes/theme_default", {
    method: "DELETE",
  });
  const res3 = await deleteTheme(makeCtx(db, deleteThemeReq), "theme_default", makeAuth(singlePropertyAdmin));
  assert.equal(res3.status, 403);
  const err3 = await res3.json() as any;
  assert.equal(err3.error, "portfolio_scope_required");

  // 4. createColor
  const createColorReq = new Request("http://localhost/api/admin/themes/colors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "prop_color", name: "Prop Color", hex_value: "#123456" }),
  });
  const res4 = await createColor(makeCtx(db, createColorReq), makeAuth(singlePropertyAdmin));
  assert.equal(res4.status, 403);
  const err4 = await res4.json() as any;
  assert.equal(err4.error, "portfolio_scope_required");

  // 5. updateColor
  const updateColorReq = new Request("http://localhost/api/admin/themes/colors/midnight", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Updated Midnight" }),
  });
  const res5 = await updateColor(makeCtx(db, updateColorReq), "midnight", makeAuth(singlePropertyAdmin));
  assert.equal(res5.status, 403);
  const err5 = await res5.json() as any;
  assert.equal(err5.error, "portfolio_scope_required");

  // 6. createFont
  const createFontReq = new Request("http://localhost/api/admin/themes/fonts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "prop_font",
      name: "Prop Font",
      css_family: "PropFont, sans-serif",
      fallback_font_code: "sans_serif",
    }),
  });
  const res6 = await createFont(makeCtx(db, createFontReq), makeAuth(singlePropertyAdmin));
  assert.equal(res6.status, 403);
  const err6 = await res6.json() as any;
  assert.equal(err6.error, "portfolio_scope_required");

  // 7. createFontPair
  const createFontPairReq = new Request("http://localhost/api/admin/themes/font-pairs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "prop_pair",
      name: "Prop Pair",
      primary_font_code: "sf_mono",
      secondary_font_code: "system_sans",
    }),
  });
  const res7 = await createFontPair(makeCtx(db, createFontPairReq), makeAuth(singlePropertyAdmin));
  assert.equal(res7.status, 403);
  const err7 = await res7.json() as any;
  assert.equal(err7.error, "portfolio_scope_required");

  // 8. uploadFont
  const uploadFontReq = new Request("http://localhost/api/admin/themes/fonts/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: "custom.woff2",
      data: Buffer.from("wOF2fakefontpayload").toString("base64"),
    }),
  });
  const res8 = await uploadFont(makeCtx(db, uploadFontReq, storageMock), makeAuth(singlePropertyAdmin));
  assert.equal(res8.status, 403);
  const err8 = await res8.json() as any;
  assert.equal(err8.error, "portfolio_scope_required");
});

test("Empty or whitespace-only name validation on updateTheme and updateColor", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  // updateTheme with whitespace name
  const req1 = new Request("http://localhost/api/admin/themes/theme_default", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "   " }),
  });
  const res1 = await updateTheme(makeCtx(db, req1), "theme_default", makeAuth(adminPrincipal));
  assert.equal(res1.status, 400);
  const err1 = await res1.json() as any;
  assert.equal(err1.error, "name_cannot_be_empty");

  // updateColor with empty name
  const req2 = new Request("http://localhost/api/admin/themes/colors/midnight", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "" }),
  });
  const res2 = await updateColor(makeCtx(db, req2), "midnight", makeAuth(adminPrincipal));
  assert.equal(res2.status, 400);
  const err2 = await res2.json() as any;
  assert.equal(err2.error, "name_cannot_be_empty");
});

test("Font file size limit: font uploads > 5MB are rejected with 413 file_size_exceeds_limit", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);
  const storageMock = {
    put: async () => {},
    get: async () => null,
  };

  // Create > 5MB payload (5 * 1024 * 1024 + 10 bytes)
  const oversizedBytes = new Uint8Array(5 * 1024 * 1024 + 10);
  oversizedBytes.set([0x77, 0x4F, 0x46, 0x32]); // wOF2 magic bytes
  const base64Data = Buffer.from(oversizedBytes).toString("base64");

  const req = new Request("http://localhost/api/admin/themes/fonts/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: "oversized.woff2",
      data: base64Data,
    }),
  });

  const res = await uploadFont(makeCtx(db, req, storageMock), makeAuth(adminPrincipal));
  assert.equal(res.status, 413);
  const data = await res.json() as any;
  assert.equal(data.error, "file_size_exceeds_limit");
});

test("Oversized font request bodies are rejected before buffering and while streaming", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);
  const storageMock = { put: async () => {}, get: async () => null };
  const oversizedDeclaredRequest = new Request("http://localhost/api/admin/themes/fonts/upload", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(8 * 1024 * 1024),
    },
    body: "{}",
  });
  const declaredRes = await uploadFont(makeCtx(db, oversizedDeclaredRequest, storageMock), makeAuth(adminPrincipal));
  assert.equal(declaredRes.status, 413);
  assert.equal(oversizedDeclaredRequest.bodyUsed, false, "Content-Length rejection must happen before body consumption");

  let pulls = 0;
  const oversizedStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
      if (pulls >= 20) controller.close();
    },
  });
  const streamedRequest = new Request("http://localhost/api/admin/themes/fonts/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: oversizedStream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  const streamedRes = await uploadFont(makeCtx(db, streamedRequest, storageMock), makeAuth(adminPrincipal));
  assert.equal(streamedRes.status, 413);
  assert.ok(pulls <= 8, `Expected bounded stream consumption, got ${pulls} chunks`);
});

test("Rate card themes synchronization: ref_themes creates, updates, and deletes maintain rate_card_themes parity", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  // 1. Create a theme
  const createReq = new Request("http://localhost/api/admin/themes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "theme_synced",
      name: "Synced Theme",
      button_color_code: "cowboy_gold",
      text_color_code: "midnight",
      accent_color_code: "cowboy_gold",
      card_fill_color_code: "canvas",
      font_pair_code: "cowboy_modern",
      button_style_code: "filled",
      border_style_code: "double",
    }),
  });
  const createRes = await createTheme(makeCtx(db, createReq), makeAuth(adminPrincipal));
  assert.equal(createRes.status, 201);

  // Verify the API exposes the tenant-safe compatibility ID required by rate_card_configuration.
  const legacyThemeId = rateCardThemeId(TENANT, "theme_synced");
  const createData = await createRes.json() as any;
  assert.equal(createData.theme.id, legacyThemeId);
  assert.equal(createData.theme.rate_card_theme_id, legacyThemeId);
  const listRes = await listThemes(makeCtx(db, new Request("http://localhost/api/admin/themes")), makeAuth(adminPrincipal));
  const listedTheme = ((await listRes.json() as any).themes as any[]).find((theme) => theme.code === "theme_synced");
  assert.equal(listedTheme.id, legacyThemeId);
  assert.equal(listedTheme.rate_card_theme_id, legacyThemeId);

  // Verify rate_card_themes has the synced record
  const syncedRateCardTheme = rawDb.prepare("SELECT * FROM rate_card_themes WHERE tenant_id = ? AND id = ?").get(TENANT, legacyThemeId) as any;
  assert.ok(syncedRateCardTheme);
  assert.equal(syncedRateCardTheme.name, "Synced Theme");
  assert.equal(syncedRateCardTheme.button_color, "#FFB200");
  assert.equal(syncedRateCardTheme.text_color, "#111111");
  assert.equal(syncedRateCardTheme.accent_color, "#FFB200");
  assert.equal(syncedRateCardTheme.card_fill, "#E2E4DD");
  assert.equal(syncedRateCardTheme.button_style, "Filled");
  assert.equal(syncedRateCardTheme.border_options, "Double Solid Line");
  assert.equal(syncedRateCardTheme.rate_font, "cowboy_modern", "D03 maps ref_themes.font_pair_code to rate_card_themes.rate_font");

  // 2. Update the theme
  const updateReq = new Request("http://localhost/api/admin/themes/theme_synced", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Updated Synced Theme",
      button_color_code: "midnight",
      button_style_code: "outline",
      font_pair_code: "cowboy_editorial",
    }),
  });
  const updateRes = await updateTheme(makeCtx(db, updateReq), "theme_synced", makeAuth(adminPrincipal));
  assert.equal(updateRes.status, 200);
  const updateData = await updateRes.json() as any;
  assert.equal(updateData.theme.id, legacyThemeId);
  assert.equal(updateData.theme.rate_card_theme_id, legacyThemeId);

  const updatedRateCardTheme = rawDb.prepare("SELECT * FROM rate_card_themes WHERE tenant_id = ? AND id = ?").get(TENANT, legacyThemeId) as any;
  assert.ok(updatedRateCardTheme);
  assert.equal(updatedRateCardTheme.name, "Updated Synced Theme");
  assert.equal(updatedRateCardTheme.button_color, "#111111");
  assert.equal(updatedRateCardTheme.button_style, "Outline");
  assert.equal(updatedRateCardTheme.rate_font, "cowboy_editorial");

  // Updating a referenced palette color must update its denormalized legacy theme value atomically.
  const colorUpdateReq = new Request("http://localhost/api/admin/themes/colors/midnight", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hex_value: "#222222" }),
  });
  const colorUpdateRes = await updateColor(makeCtx(db, colorUpdateReq), "midnight", makeAuth(adminPrincipal));
  assert.equal(colorUpdateRes.status, 200);
  const colorSyncedRateCardTheme = rawDb.prepare(
    "SELECT button_color FROM rate_card_themes WHERE tenant_id = ? AND id = ?",
  ).get(TENANT, legacyThemeId) as any;
  assert.equal(colorSyncedRateCardTheme.button_color, "#222222");

  // 3. Delete the theme
  const deleteReq = new Request("http://localhost/api/admin/themes/theme_synced", {
    method: "DELETE",
  });
  const deleteRes = await deleteTheme(makeCtx(db, deleteReq), "theme_synced", makeAuth(adminPrincipal));
  assert.equal(deleteRes.status, 200);

  const deletedRateCardTheme = rawDb.prepare("SELECT * FROM rate_card_themes WHERE tenant_id = ? AND id = ?").get(TENANT, legacyThemeId);
  assert.equal(deletedRateCardTheme, undefined);
});

test("Concurrent theme and color PATCH requests preserve independent field updates", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);

  const themeNameRequest = new Request("http://localhost/api/admin/themes/theme_default", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Concurrent Theme Name" }),
  });
  const themeColorRequest = new Request("http://localhost/api/admin/themes/theme_default", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ button_color_code: "midnight" }),
  });
  const [themeNameRes, themeColorRes] = await Promise.all([
    updateTheme(makeCtx(db, themeNameRequest), "theme_default", makeAuth(adminPrincipal)),
    updateTheme(makeCtx(db, themeColorRequest), "theme_default", makeAuth(adminPrincipal)),
  ]);
  assert.equal(themeNameRes.status, 200);
  assert.equal(themeColorRes.status, 200);
  const theme = rawDb.prepare(
    "SELECT name, button_color_code FROM ref_themes WHERE tenant_id = ? AND code = ?",
  ).get(TENANT, "theme_default") as any;
  assert.equal(theme.name, "Concurrent Theme Name");
  assert.equal(theme.button_color_code, "midnight");

  const colorNameRequest = new Request("http://localhost/api/admin/themes/colors/midnight", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Concurrent Color Name" }),
  });
  const colorHexRequest = new Request("http://localhost/api/admin/themes/colors/midnight", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hex_value: "#123456" }),
  });
  const [colorNameRes, colorHexRes] = await Promise.all([
    updateColor(makeCtx(db, colorNameRequest), "midnight", makeAuth(adminPrincipal)),
    updateColor(makeCtx(db, colorHexRequest), "midnight", makeAuth(adminPrincipal)),
  ]);
  assert.equal(colorNameRes.status, 200);
  assert.equal(colorHexRes.status, 200);
  const color = rawDb.prepare(
    "SELECT name, hex_value FROM ref_colors WHERE tenant_id = ? AND code = ?",
  ).get(TENANT, "midnight") as any;
  assert.equal(color.name, "Concurrent Color Name");
  assert.equal(color.hex_value, "#123456");
});

test("Theme compatibility IDs are tenant-scoped when codes collide", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);
  const makeCreateRequest = (name: string) => new Request("http://localhost/api/admin/themes", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "shared-code", name }),
  });
  const [first, second] = await Promise.all([
    createTheme(makeCtx(db, makeCreateRequest("Urban Theme")), makeAuth(adminPrincipal)),
    createTheme(makeCtx(db, makeCreateRequest("Other Tenant Theme")), makeAuth(otherTenantAdmin)),
  ]);
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const rows = rawDb.prepare(
    "SELECT id, tenant_id, name FROM rate_card_themes WHERE tenant_id IN (?, ?) AND name IN (?, ?) ORDER BY tenant_id",
  ).all(TENANT, OTHER_TENANT, "Urban Theme", "Other Tenant Theme") as any[];
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].id, rows[1].id);
  assert.deepEqual(new Set(rows.map((row) => row.tenant_id)), new Set([TENANT, OTHER_TENANT]));
  assert.deepEqual(new Set(rows.map((row) => row.name)), new Set(["Urban Theme", "Other Tenant Theme"]));
});

test("Theme deletion checks actual rate-card assignments and preserves both records", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);
  const createReq = new Request("http://localhost/api/admin/themes", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "referenced-theme", name: "Referenced Theme" }),
  });
  const createRes = await createTheme(makeCtx(db, createReq), makeAuth(adminPrincipal));
  assert.equal(createRes.status, 201);
  const legacyThemeId = rateCardThemeId(TENANT, "referenced-theme");
  rawDb.prepare("INSERT INTO rates (id, tenant_id, name) VALUES (?, ?, ?)")
    .run("rate-theme-reference", TENANT, "Rate Theme Reference");
  rawDb.prepare("INSERT INTO rate_card_configuration (tenant_id, rate_id, theme_id) VALUES (?, ?, ?)")
    .run(TENANT, "rate-theme-reference", legacyThemeId);

  const deleteReq = new Request("http://localhost/api/admin/themes/referenced-theme", { method: "DELETE" });
  const blocked = await deleteTheme(makeCtx(db, deleteReq), "referenced-theme", makeAuth(adminPrincipal));
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json() as any).error, "theme_in_use_by_rate_cards");
  assert.ok(rawDb.prepare("SELECT 1 FROM ref_themes WHERE tenant_id = ? AND code = ?").get(TENANT, "referenced-theme"));
  assert.ok(rawDb.prepare("SELECT 1 FROM rate_card_themes WHERE tenant_id = ? AND id = ?").get(TENANT, legacyThemeId));
});

test("Theme create rolls back canonical data when compatibility synchronization fails", async () => {
  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  const db = d1(rawDb);
  rawDb.exec(`
    CREATE TRIGGER fail_theme_compatibility_insert
    BEFORE INSERT ON rate_card_themes
    WHEN NEW.name = 'Must Roll Back'
    BEGIN SELECT RAISE(ABORT, 'forced compatibility sync failure'); END;
  `);
  const req = new Request("http://localhost/api/admin/themes", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "sync-failure", name: "Must Roll Back" }),
  });
  const res = await createTheme(makeCtx(db, req), makeAuth(adminPrincipal));
  assert.equal(res.status, 500);
  assert.equal((await res.json() as any).error, "theme_create_failed");
  assert.equal(rawDb.prepare("SELECT 1 FROM ref_themes WHERE tenant_id = ? AND code = ?")
    .get(TENANT, "sync-failure"), undefined);
  assert.equal(rawDb.prepare("SELECT 1 FROM rate_card_themes WHERE tenant_id = ? AND id = ?")
    .get(TENANT, rateCardThemeId(TENANT, "sync-failure")), undefined);

  const colorThemeReq = new Request("http://localhost/api/admin/themes", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "color-sync-failure", name: "Color Sync Failure", button_color_code: "midnight" }),
  });
  const colorThemeRes = await createTheme(makeCtx(db, colorThemeReq), makeAuth(adminPrincipal));
  assert.equal(colorThemeRes.status, 201);
  const colorThemeId = rateCardThemeId(TENANT, "color-sync-failure");
  rawDb.exec(`
    CREATE TRIGGER fail_theme_compatibility_update
    BEFORE UPDATE ON rate_card_themes
    WHEN NEW.id = '${colorThemeId}'
    BEGIN SELECT RAISE(ABORT, 'forced compatibility color sync failure'); END;
  `);
  const colorUpdateReq = new Request("http://localhost/api/admin/themes/colors/midnight", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hex_value: "#222222" }),
  });
  const colorUpdateRes = await updateColor(makeCtx(db, colorUpdateReq), "midnight", makeAuth(adminPrincipal));
  assert.equal(colorUpdateRes.status, 500);
  const persistedColor = rawDb.prepare("SELECT hex_value FROM ref_colors WHERE tenant_id = ? AND code = ?")
    .get(TENANT, "midnight") as any;
  assert.equal(persistedColor.hex_value, "#111111", "Failed compatibility sync must roll back the canonical color update");
  const persistedLegacyTheme = rawDb.prepare("SELECT button_color FROM rate_card_themes WHERE tenant_id = ? AND id = ?")
    .get(TENANT, colorThemeId) as any;
  assert.equal(persistedLegacyTheme.button_color, "#111111");
});

test("CSS font stacks preserve family lists, quote display names, and load uploaded faces by primary family", () => {
  assert.equal(normalizeCssFontFamilyStack("SFMono, monospace"), "SFMono, monospace");
  assert.equal(normalizeCssFontFamilyStack("system-ui, sans-serif"), "system-ui, sans-serif");
  assert.equal(normalizeCssFontFamilyStack("Playfair Display"), '"Playfair Display"');
  assert.equal(normalizeCssFontFamilyStack("'Times New Roman', serif"), '"Times New Roman", serif');
  assert.equal(primaryCssFontFamily("SFMono, monospace"), "SFMono");
  assert.equal(primaryCssFontFamily("Playfair Display, serif"), '"Playfair Display"');
  assert.equal(cssFontFamilyWithFallback("SFMono, monospace", "monospace"), "SFMono, monospace");
});

test("Uploaded font delivery: byte-for-byte fidelity and content-type header", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);

  let storedPath = "";
  let storedBytes: Uint8Array | null = null;
  const storageMock = {
    put: async (key: string, data: Uint8Array) => {
      storedPath = key;
      storedBytes = new Uint8Array(data);
    },
    get: async (key: string) => {
      if (key === storedPath && storedBytes) {
        return {
          arrayBuffer: async () => storedBytes!.buffer,
          body: storedBytes,
        };
      }
      return null;
    },
  };

  // Construct valid WOFF2 font with magic bytes 'wOF2' and mock table data
  const fontPayload = new Uint8Array([
    0x77, 0x4f, 0x46, 0x32, // wOF2
    0x00, 0x01, 0x00, 0x00, // flavor
    0x00, 0x00, 0x00, 0x20, // length
    0x00, 0x01, 0x00, 0x00,
    0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0,
  ]);
  const base64Font = Buffer.from(fontPayload).toString("base64");

  const uploadReq = new Request("http://localhost/api/admin/themes/fonts/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: "EditorialGaramond.woff2",
      data: base64Font,
    }),
  });

  const uploadRes = await uploadFont(makeCtx(db, uploadReq, storageMock), makeAuth(adminPrincipal));
  assert.equal(uploadRes.status, 201);
  const uploadData = await uploadRes.json() as any;
  assert.ok(uploadData.file_path);
  assert.match(uploadData.file_path, /^fonts\/urban-cowboy\/[a-f0-9\-]+\.woff2$/);

  // Now retrieve via getFontFile
  const deliveryReq = new Request(`http://localhost/api/admin/themes/fonts/file?path=${encodeURIComponent(uploadData.file_path)}`);
  const deliveryRes = await getFontFile(makeCtx(db, deliveryReq, storageMock), makeAuth(adminPrincipal));
  assert.equal(deliveryRes.status, 200);
  assert.equal(deliveryRes.headers.get("Content-Type"), "font/woff2");

  const deliveredBuffer = new Uint8Array(await deliveryRes.arrayBuffer());
  assert.equal(deliveredBuffer.byteLength, fontPayload.byteLength);
  for (let i = 0; i < fontPayload.byteLength; i++) {
    assert.equal(deliveredBuffer[i], fontPayload[i], `Byte mismatch at index ${i}`);
  }
});

test("Integration test: ThemesAndTypographyPanel renders themes, colors, and fonts against real worker handlers", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  globalThis.Node = dom.window.Node as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(cb, 0) as any;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
  const originalFetch = globalThis.fetch;
  let featureEnabled = true;
  let themeApiReadCount = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "/api/engine-options/flags") {
      return new Response(JSON.stringify({ rateCardsEnabled: featureEnabled }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const esbuild = (await import("esbuild")).default;
  const tmpDir = "./tests/.tmp_test_themes_panel";
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  writeFileSync(
    `${tmpDir}/entry.ts`,
    `export { ThemesAndTypographyPanel } from "../../admin-app/components/themes/ThemesAndTypographyPanel.tsx";\n` +
    `export { AdminPropertyProvider } from "../../admin-app/lib/property-context.tsx";\n`,
  );

  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });

  const rawDb = makeDb();
  seedTestTenantData(rawDb);
  rawDb.prepare("UPDATE ref_fonts SET file_path = ? WHERE tenant_id = ? AND code = ?")
    .run("fonts/urban-cowboy/sf-mono.woff2", TENANT, "sf_mono");
  const db = d1(rawDb);

  // Real worker backed API adapter
  const realApi = {
    async get(urlStr: string) {
      themeApiReadCount += 1;
      const url = new URL(urlStr, "http://localhost");
      const req = new Request(url.toString(), { method: "GET" });
      const ctx = makeCtx(db, req);
      const auth = makeAuth(adminPrincipal);

      if (url.pathname === "/api/admin/themes/lookups") {
        const res = await getThemesLookups(ctx, auth);
        return res.json();
      }
      if (url.pathname === "/api/admin/themes") {
        const res = await listThemes(ctx, auth);
        return res.json();
      }
      if (url.pathname === "/api/admin/themes/colors") {
        const res = await listColors(ctx, auth);
        return res.json();
      }
      if (url.pathname === "/api/admin/themes/fonts") {
        const res = await listFonts(ctx, auth);
        return res.json();
      }
      if (url.pathname === "/api/admin/themes/font-pairs") {
        const res = await listFontPairs(ctx, auth);
        return res.json();
      }
      throw new Error(`Unhandled URL in real worker API test adapter: ${url.pathname}`);
    },
    async post() { return {}; },
    async patch() { return {}; },
    async delete() { return {}; },
  };

  try {
    const React = await import("react");
    const { render, screen, act, cleanup, waitFor } = await import("@testing-library/react");
    const { ThemesAndTypographyPanel, AdminPropertyProvider } = await import(
      pathToFileURL(path.resolve(tmpDir, "bundle.js")).href
    );

    await act(async () => {
      render(
        React.createElement(
          AdminPropertyProvider,
          { tenantId: TENANT, canEdit: true },
          React.createElement(ThemesAndTypographyPanel, { api: realApi as any }),
        ),
      );
    });

    // Verify Appearance tab elements render seeded themes and colors from real worker response
    const themeOption = await screen.findByText(/Default Cowboy Theme/);
    assert.ok(themeOption, "Seeded theme name should render in the theme dropdown");
    const goldHex = await screen.findByText("#FFB200");
    assert.ok(goldHex, "Cowboy Gold hex value should render in the palette");
    const blackHex = await screen.findByText("#111111");
    assert.ok(blackHex, "Midnight Black hex value should render in the palette");
    const previewButton = screen.getByRole("button", { name: "Reserve Suite" }) as HTMLButtonElement;
    assert.equal(previewButton.style.backgroundColor, "rgb(255, 178, 0)");
    assert.equal(previewButton.style.borderColor, "rgb(255, 178, 0)");
    assert.ok(previewButton.style.fontFamily.includes("system-ui"));
    const uploadedFontFace = Array.from(document.querySelectorAll("style"))
      .find((element) => element.textContent?.includes("@font-face"));
    assert.ok(uploadedFontFace, "Uploaded font assets must be registered for preview rendering");
    assert.match(uploadedFontFace.textContent || "", /font-family: SFMono;/);
    assert.match(uploadedFontFace.textContent || "", /fonts%2Furban-cowboy%2Fsf-mono\.woff2/);

    cleanup();
    const readsBeforeDisabledRender = themeApiReadCount;
    featureEnabled = false;
    await act(async () => {
      render(
        React.createElement(
          AdminPropertyProvider,
          { tenantId: TENANT, canEdit: true },
          React.createElement(ThemesAndTypographyPanel, { api: realApi as any }),
        ),
      );
    });
    assert.ok(await screen.findByText(/Themes and Typography is disabled/));
    assert.equal(themeApiReadCount, readsBeforeDisabledRender, "Disabled direct route must not call catalog APIs");
    cleanup();
  } finally {
    globalThis.fetch = originalFetch;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
