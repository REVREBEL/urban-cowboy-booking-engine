// COW-156 Themes and Typography Admin API endpoints.
//
// Manages:
// - sys_border_styles, sys_button_styles, sys_websafe_fonts (read-only system dictionaries)
// - ref_colors: tenant palette with uppercase #RRGGBB validation
// - ref_fonts: tenant font definitions with independent websafe fallbacks and fonts/<filename> validation
// - ref_font_pairs: named typography pairs linking primary and secondary fonts
// - ref_themes: presentation themes with approved card-fill schema (nullable card_fill_color_code)

import { json, type Env } from "./mews/_lib.ts";
import { authorizeScopedRequest, type Principal } from "./auth.ts";
import { getDb } from "./d1.ts";
import { rateCardsRuntimeState } from "./engine-options.ts";

export interface ThemesAdminCtx {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

export type ThemesAdminAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

// ============================================================================
// HEX Normalization & Validation Server Helpers (D03)
// ============================================================================

const HEX_6_REGEX = /^#([0-9A-Fa-f]{6})$/;
const HEX_3_REGEX = /^#([0-9A-Fa-f]{3})$/;
const HEX_8_ALPHA_REGEX = /^#([0-9A-Fa-f]{8})$/;

export class InvalidHexColorError extends Error {
  readonly rawValue: unknown;
  constructor(value: unknown, message?: string) {
    super(message ?? `Invalid hex color value "${String(value)}". Expected format #RRGGBB (e.g. #FFFFFF).`);
    this.name = "InvalidHexColorError";
    this.rawValue = value;
  }
}

/**
 * Checks if a value is a valid hex string (6-digit or 3-digit shorthand).
 * 8-digit alpha hex is strictly rejected.
 */
export function isValidHex(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.includes("\0")) return false;
  return HEX_6_REGEX.test(trimmed) || HEX_3_REGEX.test(trimmed);
}

/**
 * Normalizes a hex color string into trimmed uppercase #RRGGBB.
 * Expands 3-digit shorthand (#RGB -> #RRGGBB).
 * Rejects 8-digit alpha (#RRGGBBAA), null bytes, invalid lengths, and malformed characters.
 */
export function normalizeUppercaseHex(value: unknown): string {
  if (typeof value !== "string") {
    throw new InvalidHexColorError(value, "Hex color value must be a string.");
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new InvalidHexColorError(value, "Hex color value cannot be empty.");
  }
  if (trimmed.includes("\0")) {
    throw new InvalidHexColorError(value, "Hex color cannot contain null bytes.");
  }
  if (HEX_8_ALPHA_REGEX.test(trimmed)) {
    throw new InvalidHexColorError(
      value,
      `Alpha hex colors ("${trimmed}") are rejected by the storage contract. Expected 6-digit #RRGGBB format.`,
    );
  }
  const match3 = trimmed.match(HEX_3_REGEX);
  if (match3) {
    const r = match3[1][0];
    const g = match3[1][1];
    const b = match3[1][2];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const match6 = trimmed.match(HEX_6_REGEX);
  if (match6) {
    return `#${match6[1]}`.toUpperCase();
  }
  throw new InvalidHexColorError(
    value,
    `Invalid hex color "${trimmed}". Expected 6-digit #RRGGBB format (e.g. #FFFFFF).`,
  );
}

export function enforceUppercaseHex(value: unknown, fieldName?: string): string {
  try {
    return normalizeUppercaseHex(value);
  } catch (err) {
    if (fieldName && err instanceof InvalidHexColorError) {
      throw new InvalidHexColorError(value, `Invalid HEX color format for "${fieldName}": ${err.message}`);
    }
    throw err;
  }
}

// ============================================================================
// Font Path and Content Validation Helpers
// ============================================================================

const ALLOWED_FONT_EXTENSIONS = [".woff2", ".woff", ".ttf", ".otf"] as const;

export function validateFontFilePath(
  filePath: unknown,
  expectedTenantId?: string,
): { isValid: boolean; normalized?: string; error?: string } {
  if (typeof filePath !== "string" || !filePath.trim()) {
    return { isValid: false, error: "Font file path is required." };
  }
  const trimmed = filePath.trim();
  if (trimmed.includes("\0")) {
    return { isValid: false, error: "Font file path cannot contain null bytes." };
  }
  if (trimmed.includes("..") || trimmed.startsWith("/") || trimmed.startsWith("\\")) {
    return { isValid: false, error: "Path traversal is strictly prohibited." };
  }
  if (!trimmed.startsWith("fonts/")) {
    return { isValid: false, error: "Font files must reside under the fonts/ directory (fonts/<filename> or fonts/<tenant_id>/<filename>)." };
  }
  const relativePart = trimmed.slice("fonts/".length);
  if (!relativePart) {
    return { isValid: false, error: "Font filename is required." };
  }

  const parts = relativePart.split("/").filter(Boolean);
  if (parts.length > 2) {
    return { isValid: false, error: "Subdirectories under fonts/ are not permitted." };
  }

  let pathTenant: string | null = null;
  let fileName: string;

  if (parts.length === 2) {
    pathTenant = parts[0];
    fileName = parts[1];
    if (expectedTenantId && pathTenant !== expectedTenantId) {
      return { isValid: false, error: "Cross-tenant font file path is forbidden." };
    }
  } else {
    fileName = parts[0];
  }

  if (!/^[a-zA-Z0-9_\-\.]+$/.test(fileName)) {
    return { isValid: false, error: "Font filename contains invalid characters. Use alphanumeric, hyphens, and underscores." };
  }
  const lower = fileName.toLowerCase();
  const hasValidExt = ALLOWED_FONT_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasValidExt) {
    return { isValid: false, error: `Invalid font extension. Allowed extensions are: ${ALLOWED_FONT_EXTENSIONS.join(", ")}` };
  }

  const normalized = pathTenant ? `fonts/${pathTenant}/${fileName}` : `fonts/${fileName}`;
  return { isValid: true, normalized };
}

export function validateFontContent(
  bytes: Uint8Array,
  extension: string,
): { isValid: boolean; error?: string } {
  if (!bytes || bytes.byteLength === 0) {
    return { isValid: false, error: "empty_file" };
  }
  if (bytes.byteLength < 4) {
    return { isValid: false, error: "file_too_small_for_font_header" };
  }

  const ext = extension.toLowerCase().replace(/^\./, "");
  // WOFF2 magic bytes: 'wOF2' (0x77, 0x4F, 0x46, 0x32)
  if (ext === "woff2") {
    if (bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32) {
      return { isValid: true };
    }
    return { isValid: false, error: "invalid_woff2_signature" };
  }

  // WOFF magic bytes: 'wOFF' (0x77, 0x4F, 0x46, 0x46)
  if (ext === "woff") {
    if (bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x46) {
      return { isValid: true };
    }
    return { isValid: false, error: "invalid_woff_signature" };
  }

  // TTF magic bytes: 0x00, 0x01, 0x00, 0x00 or 'true' (0x74, 0x72, 0x75, 0x65)
  if (ext === "ttf") {
    if (
      (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) ||
      (bytes[0] === 0x74 && bytes[1] === 0x72 && bytes[2] === 0x75 && bytes[3] === 0x65)
    ) {
      return { isValid: true };
    }
    return { isValid: false, error: "invalid_ttf_signature" };
  }

  // OTF magic bytes: 'OTTO' (0x4F, 0x54, 0x54, 0x4F)
  if (ext === "otf") {
    if (bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f) {
      return { isValid: true };
    }
    return { isValid: false, error: "invalid_otf_signature" };
  }

  return { isValid: false, error: `unsupported_font_extension_${ext}` };
}

// ============================================================================
// Tenant Auth Helper
// ============================================================================

function extractTenant(authorization: Principal | Response): string | Response {
  if (authorization instanceof Response) return authorization;
  const tenant = authorization.tenantId?.trim();
  if (!tenant) return json({ error: "tenant_scope_not_configured" }, 503, "no-store");
  return tenant;
}

function requirePortfolioAdmin(authorization: Principal | Response): Principal | Response {
  if (authorization instanceof Response) return authorization;
  if (authorization.authorizedProperties !== "all") {
    return json(
      {
        error: "portfolio_scope_required",
        message: "Only portfolio administrators may mutate tenant-wide themes, colors, and typography",
      },
      403,
      "no-store",
    );
  }
  return authorization;
}

async function requireThemesFeatureEnabled(env: Env, tenantId: string): Promise<Response | null> {
  const db = getDb(env);
  if (!db) return null;
  const state = await rateCardsRuntimeState(db, tenantId);
  if (state !== "enabled") {
    return json({ error: "feature_disabled", feature: "configurable-rate-cards" }, 404, "no-store");
  }
  return null;
}

function hexThemeIdPart(value: string): string {
  return Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

async function resolveRateCardThemeId(db: D1Database, tenantId: string, code: string): Promise<string> {
  const legacyRow = await db.prepare(
    "SELECT id FROM rate_card_themes WHERE tenant_id = ? AND id = ?",
  ).bind(tenantId, code).first();
  return legacyRow ? code : `theme:${hexThemeIdPart(tenantId)}:${hexThemeIdPart(code)}`;
}

function buildRateCardThemesSyncForColor(db: D1Database, tenantId: string, colorCode: string) {
  return db.prepare(`
    INSERT INTO rate_card_themes (
      id, tenant_id, name, button_color, text_color, card_fill, rate_font,
      accent_color, button_style, border_options
    )
    SELECT
      CASE WHEN EXISTS (
        SELECT 1 FROM rate_card_themes legacy
        WHERE legacy.tenant_id = t.tenant_id AND legacy.id = t.code
      ) THEN t.code ELSE 'theme:' || hex(t.tenant_id) || ':' || hex(t.code) END,
      t.tenant_id, t.name, bc.hex_value, tc.hex_value, cfc.hex_value,
      t.font_pair_code, ac.hex_value,
      CASE WHEN t.button_style_code IN ('outline', 'outlined') THEN 'Outline' ELSE 'Filled' END,
      CASE WHEN t.border_style_code = 'double' THEN 'Double Solid Line'
           WHEN t.border_style_code = 'single' THEN 'Single Solid Line'
           ELSE 'None' END
    FROM ref_themes t
    LEFT JOIN ref_colors bc ON t.tenant_id = bc.tenant_id AND t.button_color_code = bc.code
    LEFT JOIN ref_colors tc ON t.tenant_id = tc.tenant_id AND t.text_color_code = tc.code
    LEFT JOIN ref_colors cfc ON t.tenant_id = cfc.tenant_id AND t.card_fill_color_code = cfc.code
    LEFT JOIN ref_colors ac ON t.tenant_id = ac.tenant_id AND t.accent_color_code = ac.code
    WHERE t.tenant_id = ? AND (
      t.button_color_code = ? OR t.text_color_code = ? OR
      t.accent_color_code = ? OR t.card_fill_color_code = ?
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      button_color = excluded.button_color,
      text_color = excluded.text_color,
      card_fill = excluded.card_fill,
      rate_font = excluded.rate_font,
      accent_color = excluded.accent_color,
      button_style = excluded.button_style,
      border_options = excluded.border_options
    WHERE rate_card_themes.tenant_id = excluded.tenant_id
  `).bind(tenantId, colorCode, colorCode, colorCode, colorCode);
}

function buildRateCardThemeSync(db: D1Database, tenantId: string, code: string, legacyThemeId: string) {
  return db.prepare(`
    INSERT INTO rate_card_themes (
      id, tenant_id, name, button_color, text_color, card_fill, rate_font,
      accent_color, button_style, border_options
    )
    SELECT ?, t.tenant_id, t.name, bc.hex_value, tc.hex_value, cfc.hex_value,
           t.font_pair_code, ac.hex_value,
           CASE WHEN t.button_style_code IN ('outline', 'outlined') THEN 'Outline' ELSE 'Filled' END,
           CASE WHEN t.border_style_code = 'double' THEN 'Double Solid Line'
                WHEN t.border_style_code = 'single' THEN 'Single Solid Line'
                ELSE 'None' END
    FROM ref_themes t
    LEFT JOIN ref_colors bc ON t.tenant_id = bc.tenant_id AND t.button_color_code = bc.code
    LEFT JOIN ref_colors tc ON t.tenant_id = tc.tenant_id AND t.text_color_code = tc.code
    LEFT JOIN ref_colors cfc ON t.tenant_id = cfc.tenant_id AND t.card_fill_color_code = cfc.code
    LEFT JOIN ref_colors ac ON t.tenant_id = ac.tenant_id AND t.accent_color_code = ac.code
    WHERE t.tenant_id = ? AND t.code = ?
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      button_color = excluded.button_color,
      text_color = excluded.text_color,
      card_fill = excluded.card_fill,
      rate_font = excluded.rate_font,
      accent_color = excluded.accent_color,
      button_style = excluded.button_style,
      border_options = excluded.border_options
    WHERE rate_card_themes.tenant_id = excluded.tenant_id
  `).bind(legacyThemeId, tenantId, code);
}

// ============================================================================
// Lookups Endpoint
// ============================================================================

export async function getThemesLookups(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const [buttonStyles, borderStyles, websafeFonts, colors, fonts, fontPairs] = await Promise.all([
    db.prepare("SELECT code, name, sort_order FROM sys_button_styles ORDER BY sort_order ASC, name ASC").all<{ code: string; name: string; sort_order: number }>(),
    db.prepare("SELECT code, name, sort_order FROM sys_border_styles ORDER BY sort_order ASC, name ASC").all<{ code: string; name: string; sort_order: number }>(),
    db.prepare("SELECT code, name, css_family, sort_order FROM sys_websafe_fonts ORDER BY sort_order ASC, name ASC").all<{ code: string; name: string; css_family: string; sort_order: number }>(),
    db.prepare("SELECT code, name, hex_value, active, sort_order, is_system_owned FROM ref_colors WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC").bind(tenantId).all(),
    db.prepare(`
      SELECT f.code, f.name, f.css_family, f.source_uri, f.file_path, f.fallback_font_code, f.active, f.is_system_owned,
             w.name as fallback_font_name, w.css_family as fallback_css_family
      FROM ref_fonts f
      LEFT JOIN sys_websafe_fonts w ON f.fallback_font_code = w.code
      WHERE f.tenant_id = ?
      ORDER BY f.name ASC
    `).bind(tenantId).all(),
    db.prepare(`
      SELECT p.code, p.name, p.primary_font_code, p.secondary_font_code, p.is_system_owned,
             pf.name as primary_font_name, pf.css_family as primary_css_family,
             sf.name as secondary_font_name, sf.css_family as secondary_css_family
      FROM ref_font_pairs p
      LEFT JOIN ref_fonts pf ON p.tenant_id = pf.tenant_id AND p.primary_font_code = pf.code
      LEFT JOIN ref_fonts sf ON p.tenant_id = sf.tenant_id AND p.secondary_font_code = sf.code
      WHERE p.tenant_id = ?
      ORDER BY p.name ASC
    `).bind(tenantId).all(),
  ]);

  return json({
    tenantId,
    buttonStyles: (buttonStyles.results ?? []).map((b) => ({ ...b, label: b.name })),
    borderStyles: (borderStyles.results ?? []).map((b) => ({ ...b, label: b.name })),
    websafeFonts: (websafeFonts.results ?? []).map((w) => ({ ...w, label: w.name, family: w.css_family })),
    colors: colors.results ?? [],
    fonts: fonts.results ?? [],
    fontPairs: fontPairs.results ?? [],
  });
}

// ============================================================================
// Themes Endpoints
// ============================================================================

export async function listThemes(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const rows = await db.prepare(`
    SELECT t.tenant_id, t.code, t.name, t.slug_name,
           t.button_color_code, bc.name as button_color_name, bc.hex_value as button_color_hex,
           t.text_color_code, tc.name as text_color_name, tc.hex_value as text_color_hex,
           t.accent_color_code, ac.name as accent_color_name, ac.hex_value as accent_color_hex,
           t.card_fill_color_code, cfc.name as card_fill_color_name, cfc.hex_value as card_fill_color_hex,
           t.button_style_code, bs.name as button_style_name,
           t.border_style_code, brs.name as border_style_name,
           t.font_pair_code, fp.name as font_pair_name,
           pf.code as primary_font_code, pf.name as primary_font_name, pf.css_family as primary_font_css,
           sf.code as secondary_font_code, sf.name as secondary_font_name, sf.css_family as secondary_font_css,
           t.is_system_owned, t.created_at, t.updated_at
    FROM ref_themes t
    LEFT JOIN ref_colors bc ON t.tenant_id = bc.tenant_id AND t.button_color_code = bc.code
    LEFT JOIN ref_colors tc ON t.tenant_id = tc.tenant_id AND t.text_color_code = tc.code
    LEFT JOIN ref_colors ac ON t.tenant_id = ac.tenant_id AND t.accent_color_code = ac.code
    LEFT JOIN ref_colors cfc ON t.tenant_id = cfc.tenant_id AND t.card_fill_color_code = cfc.code
    LEFT JOIN sys_button_styles bs ON t.button_style_code = bs.code
    LEFT JOIN sys_border_styles brs ON t.border_style_code = brs.code
    LEFT JOIN ref_font_pairs fp ON t.tenant_id = fp.tenant_id AND t.font_pair_code = fp.code
    LEFT JOIN ref_fonts pf ON fp.tenant_id = pf.tenant_id AND fp.primary_font_code = pf.code
    LEFT JOIN ref_fonts sf ON fp.tenant_id = sf.tenant_id AND fp.secondary_font_code = sf.code
    WHERE t.tenant_id = ?
    ORDER BY t.name ASC
  `).bind(tenantId).all<Record<string, unknown>>();

  const items = await Promise.all((rows.results ?? []).map(async (row) => {
    const code = String(row.code ?? "");
    const legacyThemeId = await resolveRateCardThemeId(db, tenantId, code);
    return { ...row, id: legacyThemeId, rate_card_theme_id: legacyThemeId };
  }));
  return json({ tenantId, items, themes: items });
}

export async function createTheme(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!code || !name) return json({ error: "code_and_name_required" }, 400);

  const buttonColorCode = typeof body.button_color_code === "string" && body.button_color_code.trim() ? body.button_color_code.trim() : null;
  const textColorCode = typeof body.text_color_code === "string" && body.text_color_code.trim() ? body.text_color_code.trim() : null;
  const accentColorCode = typeof body.accent_color_code === "string" && body.accent_color_code.trim() ? body.accent_color_code.trim() : null;
  const cardFillColorCode = typeof body.card_fill_color_code === "string" && body.card_fill_color_code.trim() ? body.card_fill_color_code.trim() : null;
  const fontPairCode = typeof body.font_pair_code === "string" && body.font_pair_code.trim() ? body.font_pair_code.trim() : null;
  const buttonStyleCode = typeof body.button_style_code === "string" && body.button_style_code.trim() ? body.button_style_code.trim() : "filled";
  const borderStyleCode = typeof body.border_style_code === "string" && body.border_style_code.trim() ? body.border_style_code.trim() : "none";

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  for (const [field, value] of [
    ["button_color_code", buttonColorCode],
    ["text_color_code", textColorCode],
    ["accent_color_code", accentColorCode],
    ["card_fill_color_code", cardFillColorCode],
  ] as const) {
    if (!value) continue;
    const exists = await db.prepare("SELECT 1 FROM ref_colors WHERE tenant_id = ? AND code = ?")
      .bind(tenantId, value).first();
    if (!exists) return json({ error: `${field} '${value}' not found for tenant` }, 400);
  }
  if (fontPairCode) {
    const exists = await db.prepare("SELECT 1 FROM ref_font_pairs WHERE tenant_id = ? AND code = ?")
      .bind(tenantId, fontPairCode).first();
    if (!exists) return json({ error: `font_pair_code '${fontPairCode}' not found for tenant` }, 400);
  }
  const buttonStyleExists = await db.prepare("SELECT 1 FROM sys_button_styles WHERE code = ?").bind(buttonStyleCode).first();
  if (!buttonStyleExists) return json({ error: `button_style_code '${buttonStyleCode}' is invalid` }, 400);
  const borderStyleExists = await db.prepare("SELECT 1 FROM sys_border_styles WHERE code = ?").bind(borderStyleCode).first();
  if (!borderStyleExists) return json({ error: `border_style_code '${borderStyleCode}' is invalid` }, 400);

  try {
    const legacyThemeId = await resolveRateCardThemeId(db, tenantId, code);
    await db.batch([
      db.prepare(`
        INSERT INTO ref_themes (
          tenant_id, code, name, button_color_code, text_color_code, accent_color_code,
          card_fill_color_code, font_pair_code, button_style_code, border_style_code,
          is_system_owned, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'))
      `).bind(
        tenantId, code, name, buttonColorCode, textColorCode, accentColorCode,
        cardFillColorCode, fontPairCode, buttonStyleCode, borderStyleCode,
      ),
      buildRateCardThemeSync(db, tenantId, code, legacyThemeId),
    ]);

    return json({
      success: true,
      theme: {
        id: legacyThemeId,
        rate_card_theme_id: legacyThemeId,
        tenant_id: tenantId,
        code,
        name,
        button_color_code: buttonColorCode,
        text_color_code: textColorCode,
        accent_color_code: accentColorCode,
        card_fill_color_code: cardFillColorCode,
        font_pair_code: fontPairCode,
        button_style_code: buttonStyleCode,
        border_style_code: borderStyleCode,
      },
    }, 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") || message.includes("PRIMARY KEY")) {
      return json({ error: `Theme with code '${code}' already exists` }, 409);
    }
    return json({ error: "theme_create_failed", message }, 500);
  }
}

export async function updateTheme(
  ctx: ThemesAdminCtx,
  code: string,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }
  if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim())) {
    return json({ error: "name_cannot_be_empty" }, 400);
  }

  const name = typeof body.name === "string" ? body.name.trim() : undefined;
  const buttonColorCode = body.button_color_code === null ? null : (typeof body.button_color_code === "string" && body.button_color_code.trim() ? body.button_color_code.trim() : undefined);
  const textColorCode = body.text_color_code === null ? null : (typeof body.text_color_code === "string" && body.text_color_code.trim() ? body.text_color_code.trim() : undefined);
  const accentColorCode = body.accent_color_code === null ? null : (typeof body.accent_color_code === "string" && body.accent_color_code.trim() ? body.accent_color_code.trim() : undefined);
  const cardFillColorCode = body.card_fill_color_code === null ? null : (typeof body.card_fill_color_code === "string" && body.card_fill_color_code.trim() ? body.card_fill_color_code.trim() : undefined);
  const fontPairCode = body.font_pair_code === null ? null : (typeof body.font_pair_code === "string" && body.font_pair_code.trim() ? body.font_pair_code.trim() : undefined);
  const buttonStyleCode = typeof body.button_style_code === "string" && body.button_style_code.trim() ? body.button_style_code.trim() : undefined;
  const borderStyleCode = typeof body.border_style_code === "string" && body.border_style_code.trim() ? body.border_style_code.trim() : undefined;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const existing = await db.prepare("SELECT 1 FROM ref_themes WHERE tenant_id = ? AND code = ?")
    .bind(tenantId, code).first();
  if (!existing) return json({ error: "theme_not_found" }, 404);

  for (const [field, value] of [
    ["button_color_code", buttonColorCode],
    ["text_color_code", textColorCode],
    ["accent_color_code", accentColorCode],
    ["card_fill_color_code", cardFillColorCode],
  ] as const) {
    if (value === undefined || value === null) continue;
    const exists = await db.prepare("SELECT 1 FROM ref_colors WHERE tenant_id = ? AND code = ?")
      .bind(tenantId, value).first();
    if (!exists) return json({ error: `${field} '${value}' not found` }, 400);
  }
  if (fontPairCode) {
    const exists = await db.prepare("SELECT 1 FROM ref_font_pairs WHERE tenant_id = ? AND code = ?")
      .bind(tenantId, fontPairCode).first();
    if (!exists) return json({ error: `font_pair_code '${fontPairCode}' not found` }, 400);
  }
  if (buttonStyleCode) {
    const exists = await db.prepare("SELECT 1 FROM sys_button_styles WHERE code = ?").bind(buttonStyleCode).first();
    if (!exists) return json({ error: `button_style_code '${buttonStyleCode}' is invalid` }, 400);
  }
  if (borderStyleCode) {
    const exists = await db.prepare("SELECT 1 FROM sys_border_styles WHERE code = ?").bind(borderStyleCode).first();
    if (!exists) return json({ error: `border_style_code '${borderStyleCode}' is invalid` }, 400);
  }

  const assignments: string[] = [];
  const values: unknown[] = [];
  const add = (column: string, value: unknown) => { assignments.push(`${column} = ?`); values.push(value); };
  if (name !== undefined) add("name", name);
  if (buttonColorCode !== undefined) add("button_color_code", buttonColorCode);
  if (textColorCode !== undefined) add("text_color_code", textColorCode);
  if (accentColorCode !== undefined) add("accent_color_code", accentColorCode);
  if (cardFillColorCode !== undefined) add("card_fill_color_code", cardFillColorCode);
  if (fontPairCode !== undefined) add("font_pair_code", fontPairCode);
  if (buttonStyleCode !== undefined) add("button_style_code", buttonStyleCode);
  if (borderStyleCode !== undefined) add("border_style_code", borderStyleCode);
  assignments.push("updated_at = datetime('now')");
  values.push(tenantId, code);

  const legacyThemeId = await resolveRateCardThemeId(db, tenantId, code);
  try {
    await db.batch([
      db.prepare(`UPDATE ref_themes SET ${assignments.join(", ")} WHERE tenant_id = ? AND code = ?`).bind(...values),
      buildRateCardThemeSync(db, tenantId, code, legacyThemeId),
    ]);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "theme_update_failed", message }, 500);
  }

  const updated = await db.prepare(`
    SELECT name, button_color_code, text_color_code, accent_color_code, card_fill_color_code,
           font_pair_code, button_style_code, border_style_code
    FROM ref_themes WHERE tenant_id = ? AND code = ?
  `).bind(tenantId, code).first<Record<string, unknown>>();
  if (!updated) return json({ error: "theme_not_found" }, 404);
  return json({
    success: true,
    theme: { id: legacyThemeId, rate_card_theme_id: legacyThemeId, tenant_id: tenantId, code, ...updated },
  });
}

export async function deleteTheme(
  ctx: ThemesAdminCtx,
  code: string,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const existing = await db.prepare("SELECT is_system_owned FROM ref_themes WHERE tenant_id = ? AND code = ?")
    .bind(tenantId, code).first<{ is_system_owned: number }>();
  if (!existing) return json({ error: "theme_not_found" }, 404);
  if (existing.is_system_owned === 1) return json({ error: "cannot_delete_system_theme" }, 403);

  const legacyThemeId = await resolveRateCardThemeId(db, tenantId, code);
  const rateCardReference = await db.prepare(`
    SELECT 1 FROM rate_card_configuration
    WHERE tenant_id = ? AND theme_id = ? LIMIT 1
  `).bind(tenantId, legacyThemeId).first();
  if (rateCardReference) return json({ error: "theme_in_use_by_rate_cards" }, 409);

  const editorialLinksTable = await db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'editorial_entity_links'",
  ).first();
  if (editorialLinksTable) {
    const editorialReference = await db.prepare(`
      SELECT 1 FROM editorial_entity_links
      WHERE tenant_id = ? AND rate_theme_id = ? LIMIT 1
    `).bind(tenantId, legacyThemeId).first();
    if (editorialReference) return json({ error: "theme_in_use_by_editorial_content" }, 409);
  }

  try {
    await db.batch([
      db.prepare("DELETE FROM ref_themes WHERE tenant_id = ? AND code = ?").bind(tenantId, code),
      db.prepare("DELETE FROM rate_card_themes WHERE tenant_id = ? AND id = ?").bind(tenantId, legacyThemeId),
    ]);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (/FOREIGN KEY constraint failed/i.test(message)) {
      return json({ error: "theme_in_use", message }, 409);
    }
    return json({ error: "theme_delete_failed", message }, 500);
  }
  return json({ success: true, code });
}

// ============================================================================
// Colors Endpoints
// ============================================================================

export async function listColors(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const rows = await db.prepare(`
    SELECT tenant_id, code, name, hex_value, active, sort_order, is_system_owned, updated_at
    FROM ref_colors
    WHERE tenant_id = ?
    ORDER BY sort_order ASC, name ASC
  `).bind(tenantId).all();

  return json({ tenantId, items: rows.results ?? [], colors: rows.results ?? [] });
}

export async function createColor(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!code || !name) {
    return json({ error: "code_and_name_required" }, 400);
  }

  // Enforce uppercase hex via server helper!
  let normalizedHex: string;
  try {
    normalizedHex = enforceUppercaseHex(body.hex_value, "hex_value");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: message }, 400);
  }

  const active = body.active === 0 ? 0 : 1;
  const sortOrder = typeof body.sort_order === "number" ? body.sort_order : 0;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  try {
    await db.prepare(`
      INSERT INTO ref_colors (tenant_id, code, name, hex_value, active, sort_order, is_system_owned, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'))
    `).bind(tenantId, code, name, normalizedHex, active, sortOrder).run();

    return json({
      success: true,
      color: { tenant_id: tenantId, code, name, hex_value: normalizedHex, active, sort_order: sortOrder },
    }, 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") || message.includes("PRIMARY KEY")) {
      return json({ error: `Color with code '${code}' or name '${name}' already exists` }, 409);
    }
    return json({ error: message }, 500);
  }
}

export async function updateColor(
  ctx: ThemesAdminCtx,
  code: string,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }
  if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim())) {
    return json({ error: "name_cannot_be_empty" }, 400);
  }

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const existing = await db.prepare("SELECT 1 FROM ref_colors WHERE tenant_id = ? AND code = ?")
    .bind(tenantId, code).first();
  if (!existing) return json({ error: "color_not_found" }, 404);

  const assignments: string[] = [];
  const values: unknown[] = [];
  const add = (column: string, value: unknown) => { assignments.push(`${column} = ?`); values.push(value); };
  if (body.name !== undefined) add("name", (body.name as string).trim());
  if (body.hex_value !== undefined) {
    try {
      add("hex_value", enforceUppercaseHex(body.hex_value, "hex_value"));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return json({ error: message }, 400);
    }
  }
  if (body.active !== undefined) add("active", body.active === 0 ? 0 : 1);
  if (typeof body.sort_order === "number") add("sort_order", body.sort_order);
  if (assignments.length === 0) {
    const unchanged = await db.prepare(`
      SELECT tenant_id, code, name, hex_value, active, sort_order
      FROM ref_colors WHERE tenant_id = ? AND code = ?
    `).bind(tenantId, code).first();
    return json({ success: true, color: unchanged });
  }
  assignments.push("updated_at = datetime('now')");
  values.push(tenantId, code);

  try {
    await db.batch([
      db.prepare(`UPDATE ref_colors SET ${assignments.join(", ")} WHERE tenant_id = ? AND code = ?`).bind(...values),
      buildRateCardThemesSyncForColor(db, tenantId, code),
    ]);
    const updated = await db.prepare(`
      SELECT tenant_id, code, name, hex_value, active, sort_order
      FROM ref_colors WHERE tenant_id = ? AND code = ?
    `).bind(tenantId, code).first();
    return json({ success: true, color: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: message }, 500);
  }
}

// ============================================================================
// Fonts Endpoints
// ============================================================================

export async function listFonts(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const rows = await db.prepare(`
    SELECT f.tenant_id, f.code, f.name, f.css_family, f.source_uri, f.file_path,
           f.fallback_font_code, f.active, f.is_system_owned, f.updated_at,
           w.name as fallback_font_name, w.css_family as fallback_css_family
    FROM ref_fonts f
    LEFT JOIN sys_websafe_fonts w ON f.fallback_font_code = w.code
    WHERE f.tenant_id = ?
    ORDER BY f.name ASC
  `).bind(tenantId).all();

  return json({ tenantId, items: rows.results ?? [], fonts: rows.results ?? [] });
}

export async function createFont(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const cssFamily = typeof body.css_family === "string" ? body.css_family.trim() : "";
  if (!code || !name || !cssFamily) {
    return json({ error: "code_name_and_css_family_required" }, 400);
  }

  const rawFallback = typeof body.fallback_font_code === "string" && body.fallback_font_code.trim()
    ? body.fallback_font_code.trim()
    : typeof body.fallback_websafe_code === "string" && body.fallback_websafe_code.trim()
      ? body.fallback_websafe_code.trim()
      : "sans_serif";
  const fallbackFontCode = rawFallback;
  const sourceUri = typeof body.source_uri === "string" && body.source_uri.trim() ? body.source_uri.trim() : null;
  let filePath: string | null = null;
  if (typeof body.file_path === "string" && body.file_path.trim()) {
    const check = validateFontFilePath(body.file_path, tenantId);
    if (!check.isValid) {
      return json({ error: check.error }, 400);
    }
    filePath = check.normalized ?? null;
  }

  if (!filePath && !sourceUri) return json({ error: "font_file_or_source_required" }, 400);
  if (filePath?.startsWith(`fonts/${tenantId}/`)) {
    const env = ctx.env as unknown as Record<string, unknown>;
    const bucket = (env.BUCKET || env.MEDIA_BUCKET) as { get?: (key: string) => Promise<unknown> } | undefined;
    if (!bucket?.get) return json({ error: "storage_binding_unavailable" }, 503);
    try {
      if (!await bucket.get(filePath)) return json({ error: "font_file_not_found" }, 400);
    } catch {
      return json({ error: "storage_fetch_failed" }, 502);
    }
  }

  const active = body.active === 0 ? 0 : 1;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  // Validate fallback font against sys_websafe_fonts
  const fallbackExists = await db.prepare("SELECT 1 FROM sys_websafe_fonts WHERE code = ?").bind(fallbackFontCode).first();
  if (!fallbackExists) {
    return json({ error: `fallback_font_code '${fallbackFontCode}' is not a valid sys_websafe_fonts code` }, 400);
  }

  try {
    // Recover an incomplete registration without replacing an existing font.
    if (filePath) {
      const repaired = await db.prepare(`UPDATE ref_fonts SET file_path=?,name=?,css_family=?,fallback_font_code=?,updated_at=datetime('now')
        WHERE tenant_id=? AND code=? AND is_system_owned=0 AND file_path IS NULL AND source_uri IS NULL`).bind(filePath,name,cssFamily,fallbackFontCode,tenantId,code).run();
      if (repaired.meta?.changes === 1) return json({ success:true, repaired:true }, 200);
    }
    await db.prepare(`
      INSERT INTO ref_fonts (
        tenant_id, code, name, css_family, source_uri, file_path,
        fallback_font_code, active, is_system_owned, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'))
    `).bind(tenantId, code, name, cssFamily, sourceUri, filePath, fallbackFontCode, active).run();

    return json({
      success: true,
      font: {
        tenant_id: tenantId,
        code,
        name,
        css_family: cssFamily,
        source_uri: sourceUri,
        file_path: filePath,
        fallback_font_code: fallbackFontCode,
        active,
      },
    }, 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") || message.includes("PRIMARY KEY")) {
      return json({ error: `Font with code '${code}' already exists` }, 409);
    }
    return json({ error: message }, 500);
  }
}

// ============================================================================
// Font Pairs Endpoints
// ============================================================================

export async function listFontPairs(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");
  const rows = await db.prepare(`
    SELECT p.tenant_id, p.code, p.name, p.primary_font_code, p.secondary_font_code, p.is_system_owned, p.updated_at,
           pf.name as primary_font_name, pf.css_family as primary_font_css,
           sf.name as secondary_font_name, sf.css_family as secondary_font_css
    FROM ref_font_pairs p
    LEFT JOIN ref_fonts pf ON p.tenant_id = pf.tenant_id AND p.primary_font_code = pf.code
    LEFT JOIN ref_fonts sf ON p.tenant_id = sf.tenant_id AND p.secondary_font_code = sf.code
    WHERE p.tenant_id = ?
    ORDER BY p.name ASC
  `).bind(tenantId).all();

  return json({ tenantId, items: rows.results ?? [], fontPairs: rows.results ?? [] });
}

export async function createFontPair(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const primaryFontCode = typeof body.primary_font_code === "string" ? body.primary_font_code.trim() : "";
  const secondaryFontCode = typeof body.secondary_font_code === "string" ? body.secondary_font_code.trim() : "";
  if (!code || !name || !primaryFontCode || !secondaryFontCode) {
    return json({ error: "code_name_primary_and_secondary_font_codes_required" }, 400);
  }

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  // Validate that primary and secondary fonts exist for this tenant
  const [primaryExists, secondaryExists] = await Promise.all([
    db.prepare("SELECT 1 FROM ref_fonts WHERE tenant_id = ? AND code = ?").bind(tenantId, primaryFontCode).first(),
    db.prepare("SELECT 1 FROM ref_fonts WHERE tenant_id = ? AND code = ?").bind(tenantId, secondaryFontCode).first(),
  ]);

  if (!primaryExists) return json({ error: `primary_font_code '${primaryFontCode}' not found for tenant` }, 400);
  if (!secondaryExists) return json({ error: `secondary_font_code '${secondaryFontCode}' not found for tenant` }, 400);

  try {
    await db.prepare(`
      INSERT INTO ref_font_pairs (tenant_id, code, name, primary_font_code, secondary_font_code, is_system_owned, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, datetime('now'))
    `).bind(tenantId, code, name, primaryFontCode, secondaryFontCode).run();

    return json({
      success: true,
      fontPair: {
        tenant_id: tenantId,
        code,
        name,
        primary_font_code: primaryFontCode,
        secondary_font_code: secondaryFontCode,
      },
    }, 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE") || message.includes("PRIMARY KEY")) {
      return json({ error: `Font pair with code '${code}' already exists` }, 409);
    }
    return json({ error: message }, 500);
  }
}

// ============================================================================
// Font Upload Endpoint
// ============================================================================

const MAX_FONT_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_REQUEST_BYTES = MAX_FONT_UPLOAD_BYTES + 128 * 1024;
const MAX_JSON_BASE64_CHARS = Math.ceil(MAX_FONT_UPLOAD_BYTES / 3) * 4;
const MAX_JSON_REQUEST_BYTES = MAX_JSON_BASE64_CHARS + 8 * 1024;

class RequestBodyTooLargeError extends Error {
  constructor() {
    super("Font upload request exceeds the permitted request-body size.");
    this.name = "RequestBodyTooLargeError";
  }
}

async function readBoundedRequestBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength) || !Number.isSafeInteger(Number(declaredLength))) {
      throw new RequestBodyTooLargeError();
    }
    if (Number(declaredLength) > maxBytes) throw new RequestBodyTooLargeError();
  }

  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function uploadFont(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const authCheck = requirePortfolioAdmin(auth);
  if (authCheck instanceof Response) return authCheck;
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const rawEnv = ctx.env as unknown as Record<string, unknown>;
  const storageBucket = rawEnv.BUCKET || rawEnv.MEDIA_BUCKET;
  if (!storageBucket || typeof (storageBucket as { put: Function }).put !== "function") {
    return json({ error: "storage_binding_unavailable", message: "Storage bucket binding is not configured" }, 503);
  }

  const contentType = (ctx.request.headers.get("content-type") || "").toLowerCase();
  const isMultipart = contentType.includes("multipart/form-data");
  let requestBytes: Uint8Array;
  try {
    requestBytes = await readBoundedRequestBody(
      ctx.request,
      isMultipart ? MAX_MULTIPART_REQUEST_BYTES : MAX_JSON_REQUEST_BYTES,
    );
  } catch (err: unknown) {
    if (err instanceof RequestBodyTooLargeError) {
      return json({ error: "file_size_exceeds_limit", message: "Font upload request exceeds the 5MB file limit." }, 413);
    }
    return json({ error: "failed_to_read_upload_body" }, 400);
  }

  const parseHeaders = new Headers(ctx.request.headers);
  parseHeaders.delete("content-length");
  const parseRequest = new Request(ctx.request.url, {
    method: "POST",
    headers: parseHeaders,
    body: requestBytes,
  });

  let rawFileName = "";
  let fileBytes: Uint8Array | null = null;
  if (isMultipart) {
    try {
      const formData = await parseRequest.formData();
      const file = formData.get("file");
      if (!file || typeof file === "string") return json({ error: "no_file_uploaded" }, 400);
      if (file.size > MAX_FONT_UPLOAD_BYTES) {
        return json({ error: "file_size_exceeds_limit", message: "Font file size exceeds 5MB limit." }, 413);
      }
      rawFileName = file.name;
      fileBytes = new Uint8Array(await file.arrayBuffer());
    } catch (err: unknown) {
      if (err instanceof RequestBodyTooLargeError) {
        return json({ error: "file_size_exceeds_limit" }, 413);
      }
      return json({ error: "failed_to_parse_multipart_form" }, 400);
    }
  } else {
    try {
      const body = (await parseRequest.json()) as Record<string, unknown>;
      rawFileName = typeof body.filename === "string" ? body.filename : "";
      if (typeof body.data === "string") {
        const base64 = body.data;
        if (base64.length > MAX_JSON_BASE64_CHARS) {
          return json({ error: "file_size_exceeds_limit", message: "Font file size exceeds 5MB limit." }, 413);
        }
        const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
        const decodedSize = Math.floor(base64.length * 3 / 4) - padding;
        if (decodedSize > MAX_FONT_UPLOAD_BYTES) {
          return json({ error: "file_size_exceeds_limit", message: "Font file size exceeds 5MB limit." }, 413);
        }
        const binary = atob(base64);
        fileBytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) fileBytes[i] = binary.charCodeAt(i);
      }
    } catch {
      return json({ error: "failed_to_parse_json_payload" }, 400);
    }
  }

  if (!rawFileName) return json({ error: "filename_required" }, 400);
  if (!fileBytes || fileBytes.byteLength === 0) {
    return json({ error: "empty_file", message: "Uploaded font file cannot be empty." }, 400);
  }
  const fileSize = fileBytes.byteLength;
  if (fileSize > MAX_FONT_UPLOAD_BYTES) {
    return json({ error: "file_size_exceeds_limit", message: "Font file size exceeds 5MB limit." }, 413);
  }

  const baseName = rawFileName.split(/[/\\]/).pop() || "";
  const cleanedName = baseName.replace(/[^a-zA-Z0-9_\-\.]/g, "_").toLowerCase();
  const extMatch = cleanedName.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : "";
  if (!ALLOWED_FONT_EXTENSIONS.includes(`.${ext}` as (typeof ALLOWED_FONT_EXTENSIONS)[number])) {
    return json({ error: `Invalid font extension. Allowed extensions are: ${ALLOWED_FONT_EXTENSIONS.join(", ")}` }, 400);
  }

  const contentCheck = validateFontContent(fileBytes, ext);
  if (!contentCheck.isValid) {
    return json({
      error: "invalid_font_content",
      message: `Font file content does not match expected .${ext} format (${contentCheck.error}).`,
    }, 400);
  }

  const fileId = crypto.randomUUID();
  const tenantScopedKey = `fonts/${tenantId}/${fileId}.${ext}`;
  const mimeType = ext === "woff2" ? "font/woff2" : ext === "woff" ? "font/woff" : ext === "ttf" ? "font/ttf" : "font/otf";
  try {
    await (storageBucket as { put: Function }).put(tenantScopedKey, fileBytes, {
      httpMetadata: { contentType: mimeType },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to write font file to storage";
    return json({ error: "storage_write_failed", message }, 500);
  }

  return json({ success: true, file_path: tenantScopedKey, filename: cleanedName, size: fileSize }, 201);
}

export async function getFontFile(
  ctx: ThemesAdminCtx,
  authorize: ThemesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;
  const featureError = await requireThemesFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const url = new URL(ctx.request.url);
  const filePath = url.searchParams.get("path") || "";
  const validation = validateFontFilePath(filePath, tenantId);
  if (!validation.isValid) {
    return json({ error: validation.error }, 403);
  }

  const rawEnv = ctx.env as unknown as Record<string, unknown>;
  const storageBucket = rawEnv.BUCKET || rawEnv.MEDIA_BUCKET;
  if (!storageBucket || typeof (storageBucket as { get: Function }).get !== "function") {
    return json({ error: "storage_binding_unavailable" }, 503);
  }

  const object = await (storageBucket as { get: Function }).get(validation.normalized!);
  if (!object) {
    return json({ error: "font_file_not_found" }, 404);
  }

  const headers = new Headers();
  const contentType = validation.normalized!.endsWith(".woff2")
    ? "font/woff2"
    : validation.normalized!.endsWith(".woff")
    ? "font/woff"
    : validation.normalized!.endsWith(".ttf")
    ? "font/ttf"
    : "font/otf";
  headers.set("Content-Type", contentType);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");

  return new Response(object.body, { status: 200, headers });
}
