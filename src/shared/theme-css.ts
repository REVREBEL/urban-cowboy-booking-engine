/**
 * COW-189 (M2) — shared contract for the public per-tenant theme stylesheet.
 *
 * This module is pure (no Workers runtime types, no D1) so the Worker endpoint,
 * the admin editor and the acceptance tests share one deterministic serializer.
 * The token/dimension allowlists and validation rules come from
 * `./theme-api.ts`, whose keys mirror the seeded `theme_default` revision in
 * `migrations/0033_add_sys_theme.sql`.
 *
 * Output contract:
 *   :root { ...light semantic tokens...; ...derived application dimensions... }
 *   .dark { ...dark semantic tokens... }
 *
 * Dark mode is class based (`.dark` on an ancestor), matching
 * `admin-app/styles/theme.css` and `docs-app/app/globals.css`.
 */

import {
  DARK_TOKEN_NAMES,
  DIMENSION_KEYS,
  LIGHT_TOKEN_NAMES,
  validateThemePayload,
  type DimensionKey,
  type ThemeTokenMap,
} from "./theme-api.ts";

/** A published revision resolved through tenant_hostnames/effective_custom_themes. */
export interface ThemeCssSource {
  readonly themeId: string;
  readonly tenantId: string;
  readonly version: number;
  readonly light: ThemeTokenMap;
  readonly dark: ThemeTokenMap;
  readonly dimensions: ThemeTokenMap;
}

/** Cache envelope. Stored per hostname; `themeId`+`version` are the revision stamp. */
export interface CachedThemeCss {
  readonly hostname: string;
  readonly tenantId: string | null;
  readonly themeId: string;
  readonly version: number;
  readonly css: string;
  readonly cachedAt: number;
}

export const THEME_CSS_CACHE_PREFIX = "theme-css:";
export const THEME_CSS_CACHE_TTL_SECONDS = 3600;

/** Cache key for one hostname. Revision is stored in the value, not the key, so
 * a publish can invalidate it with a single deterministic delete. */
export function themeCssCacheKey(hostname: string): string {
  return `${THEME_CSS_CACHE_PREFIX}${hostname.toLowerCase()}`;
}

/** Dimension key -> emitted CSS custom property. `cardRadiusMultiplier` is
 * folded into --ap-card-radius and therefore has no standalone property. */
export const DIMENSION_CSS_PROPERTIES: Readonly<Partial<Record<DimensionKey, string>>> = Object.freeze({
  height: "--ap-control-height",
  controlPy: "--ap-control-py",
  listHover: "--ap-list-hover-multiplier",
  padding: "--ap-card-padding",
  cardRadius: "--ap-card-radius",
  border: "--ap-card-border-width",
  buttonPadding: "--ap-button-padding",
  buttonRadius: "--ap-button-radius",
  buttonBorder: "--ap-button-border-width",
  inputPadding: "--ap-input-padding",
  inputRadius: "--ap-input-radius",
  inputBorder: "--ap-input-border-width",
});

/**
 * Radius token resolution, mirroring the approved admin blueprint
 * (`token(v)` in the theme preview): `full`/`round` -> 9999px, `none` -> 0px,
 * `default` -> var(--radius), otherwise a named --radius-* token.
 */
export function resolveRadiusToken(value: string): string {
  switch (value) {
    case "full":
    case "round":
      return "9999px";
    case "none":
      return "0px";
    case "default":
      return "var(--radius)";
    default:
      return `var(--radius-${value})`;
  }
}

/** `space(v)` in the admin blueprint: a multiple of the --spacing token. */
function space(value: string): string {
  return `calc(var(--spacing) * ${Number(value)})`;
}

/** Blueprint `normalize`: legacy px height/padding values are spacing multiples. */
function normalizeDimension(key: DimensionKey, value: string): string {
  if ((key === "height" || key === "padding") && value.endsWith("px")) {
    return String(Number.parseFloat(value) / 4);
  }
  return value;
}

/** Deterministic application-dimension declarations in canonical key order.
 * Input must already be validated by `validateThemePayload`. */
export function serializeDimensions(dimensions: ThemeTokenMap): string {
  const multiplier = Number(dimensions.cardRadiusMultiplier);
  const lines: string[] = [];
  for (const key of DIMENSION_KEYS) {
    const property = DIMENSION_CSS_PROPERTIES[key];
    if (!property) continue;
    const raw = normalizeDimension(key, dimensions[key]);
    let value: string;
    switch (key) {
      case "cardRadius":
        value = multiplier === 1 || ["none", "round", "full"].includes(raw)
          ? resolveRadiusToken(raw)
          : `calc(${resolveRadiusToken(raw)} * ${multiplier})`;
        break;
      case "buttonRadius":
      case "inputRadius":
        value = resolveRadiusToken(raw);
        break;
      case "height":
      case "controlPy":
      case "padding":
      case "buttonPadding":
      case "inputPadding":
        value = space(raw);
        break;
      default:
        value = raw;
    }
    lines.push(`  ${property}: ${value};`);
  }
  return lines.join("\n");
}

function serializeTokenBlock(map: ThemeTokenMap, names: readonly string[]): string {
  return [...names]
    .sort()
    .map((name) => `  ${name}: ${map[name]};`)
    .join("\n");
}

/**
 * Serialize one published theme revision to a complete stylesheet.
 *
 * Validation is repeated here with the exact same rules as the write path
 * (including numeric/length/enum patterns): even a poisoned legacy revision
 * cannot put an unvalidated value -- such as `NaN` in a spacing calc -- into CSS.
 */
export function serializeThemeCss(source: ThemeCssSource): string {
  const validated = validateThemePayload({
    light: source.light,
    dark: source.dark,
    dimensions: source.dimensions,
  });
  const light = serializeTokenBlock(validated.light, LIGHT_TOKEN_NAMES);
  const dark = serializeTokenBlock(validated.dark, DARK_TOKEN_NAMES);
  const dimensions = serializeDimensions(validated.dimensions);
  return [
    `/* theme:${source.themeId} revision:${source.version} tenant:${source.tenantId} */`,
    ":root {",
    light,
    dimensions,
    "}",
    "",
    "/* Class-based dark mode, matching the admin and docs themes. */",
    ".dark {",
    dark,
    "}",
    "",
  ].join("\n");
}
