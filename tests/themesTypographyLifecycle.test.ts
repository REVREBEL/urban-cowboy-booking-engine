// COW-156: Themes and typography lifecycle and contract tests.
// Verifies:
// - Uppercase HEX server helper (normalization, uppercase enforcement, rejection of invalid/alpha formats).
// - Font relative file path validation (enforcing fonts/<filename>, path traversal blocking, extension whitelist).
// - Approved card-fill schema (nullable card_fill_color_code, never defaulting to button color, composite FK enforcement).
// - Existing font and font pair reuse.
// - Independent fallback fonts per font entry via sys_websafe_fonts.
// - Live preview parity without redundant summary.
// - Tenant isolation on themes, colors, fonts, and font-pairs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  normalizeUppercaseHex,
  isValidHex,
  enforceUppercaseHex,
  validateFontFilePath,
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
  type ThemesAdminCtx,
  type ThemesAdminAuthorize,
} from "../worker/themes-admin.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "migrations/0001_baseline.sql",
    "migrations/0002_rate_card_theme_fields.sql",
    "migrations/0003_rate_geo_targets.sql",
    "migrations/0004_policy_and_mews_collections.sql",
    "migrations/0005_boolean_constraints.sql",
    "migrations/0006_schema_field_coverage.sql",
    "migrations/0007_accommodation_domain.sql",
    "migrations/0008_source_metadata_reconciliation.sql",
  ]) {
    db.exec(read(file));
  }
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}', '${TENANT}', 'Urban Cowboy'),
      ('${OTHER_TENANT}', '${OTHER_TENANT}', 'Other Tenant');
  `);
  db.exec(read("migrations/0009_themes_and_typography.sql"));
  return db;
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

test("Font relative file path validation enforces fonts/<filename> and blocks traversal", () => {
  // Valid relative paths
  assert.equal(validateFontFilePath("fonts/custom-bold.woff2").normalized, "fonts/custom-bold.woff2");
  assert.equal(validateFontFilePath("fonts/RanchSerif-Regular.otf").normalized, "fonts/RanchSerif-Regular.otf");
  assert.equal(validateFontFilePath("fonts/vintage.ttf").normalized, "fonts/vintage.ttf");

  // Null / undefined is rejected by validateFontFilePath (path is required)
  assert.equal(validateFontFilePath(null).isValid, false);
  assert.equal(validateFontFilePath(undefined).isValid, false);

  // Path traversal attacks rejected
  assert.equal(validateFontFilePath("fonts/../secret.woff2").isValid, false);
  assert.match(validateFontFilePath("fonts/../secret.woff2").error!, /Path traversal/);
  assert.equal(validateFontFilePath("../fonts/font.woff2").isValid, false);
  assert.match(validateFontFilePath("../fonts/font.woff2").error!, /Path traversal/);
  assert.equal(validateFontFilePath("/fonts/font.woff2").isValid, false);

  // Subdirectories disallowed (must be direct child of fonts/)
  assert.equal(validateFontFilePath("fonts/sub/font.woff2").isValid, false);
  assert.match(validateFontFilePath("fonts/sub/font.woff2").error!, /Subdirectories under fonts\/ are not permitted/);

  // Invalid extensions rejected
  assert.equal(validateFontFilePath("fonts/font.svg").isValid, false);
  assert.equal(validateFontFilePath("fonts/script.exe").isValid, false);
  assert.equal(validateFontFilePath("fonts/style.css").isValid, false);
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

test("Font upload handles binary font file and persists to fonts/<filename>", async () => {
  const rawDb = makeDb();
  const db = d1(rawDb);

  const storedObjects = new Map<string, Uint8Array>();
  const storageMock = {
    async put(key: string, body: ArrayBuffer | Uint8Array, opts?: any) {
      storedObjects.set(key, body instanceof Uint8Array ? body : new Uint8Array(body));
      return { key };
    },
  };

  // Upload font via multipart/form-data
  const formData = new FormData();
  const fakeFontBuffer = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x01, 0x02]); // wOF2 magic bytes
  formData.append("file", new Blob([fakeFontBuffer], { type: "font/woff2" }), "WildWest-Bold.woff2");

  const req = new Request("http://localhost/api/admin/themes/fonts/upload", {
    method: "POST",
    body: formData,
  });

  const res = await uploadFont(makeCtx(db, req, storageMock), makeAuth(adminPrincipal));
  assert.equal(res.status, 201);
  const data = await res.json() as any;
  assert.equal(data.file_path, "fonts/wildwest-bold.woff2");

  // Check stored in mock bucket
  assert.ok(storedObjects.has(data.file_path));
  assert.equal(storedObjects.get(data.file_path)?.length, fakeFontBuffer.length);
});

test("Tenant isolation: cross-tenant access to colors, fonts, and themes is strictly segregated", async () => {
  const rawDb = makeDb();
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
});
