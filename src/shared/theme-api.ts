/**
 * COW-187 / COW-188 (M1) — shared contract for the per-tenant custom theme API.
 *
 * The D1 schema is authoritative in `migrations/0033_add_sys_theme.sql`:
 * `custom_themes`, `custom_theme_revisions`, `tenant_hostnames` and the
 * `effective_custom_themes` view. This module is the single source of truth
 * for the *payload* contract that the Booking Worker validates before it
 * writes an immutable revision. The token names below are the exact keys in
 * the seeded `theme_default` revision in that migration; future token names
 * must be added there and here together.
 *
 * Nothing in this module writes to D1 and nothing here depends on Workers
 * runtime types, so the admin editor (M3) and tests can import the same rules.
 */

/** CSS custom-property names allowed in the light token map (53 seeded keys). */
export const LIGHT_TOKEN_NAMES = Object.freeze([
  "--background", "--foreground", "--card", "--card-foreground",
  "--popover", "--popover-foreground", "--primary", "--primary-foreground",
  "--secondary", "--secondary-foreground", "--muted", "--muted-foreground",
  "--accent", "--accent-foreground", "--destructive", "--destructive-foreground",
  "--border", "--input", "--ring",
  "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5",
  "--sidebar", "--sidebar-foreground", "--sidebar-primary",
  "--sidebar-primary-foreground", "--sidebar-accent", "--sidebar-accent-foreground",
  "--sidebar-border", "--sidebar-ring",
  "--font-display", "--font-sans", "--font-serif", "--font-mono",
  "--tracking-normal", "--radius", "--spacing",
  "--shadow-x", "--shadow-y", "--shadow-blur", "--shadow-spread",
  "--shadow-opacity", "--shadow-color",
  "--shadow-2xs", "--shadow-xs", "--shadow-sm", "--shadow", "--shadow-md",
  "--shadow-lg", "--shadow-xl", "--shadow-2xl",
] as const);

/** CSS custom-property names allowed in the dark token map (51 seeded keys). */
export const DARK_TOKEN_NAMES = Object.freeze([
  "--background", "--foreground", "--card", "--card-foreground",
  "--popover", "--popover-foreground", "--primary", "--primary-foreground",
  "--secondary", "--secondary-foreground", "--muted", "--muted-foreground",
  "--accent", "--accent-foreground", "--destructive", "--destructive-foreground",
  "--border", "--input", "--ring",
  "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5",
  "--sidebar", "--sidebar-foreground", "--sidebar-primary",
  "--sidebar-primary-foreground", "--sidebar-accent", "--sidebar-accent-foreground",
  "--sidebar-border", "--sidebar-ring",
  "--font-display", "--font-sans", "--font-serif", "--font-mono",
  "--radius",
  "--shadow-x", "--shadow-y", "--shadow-blur", "--shadow-spread",
  "--shadow-opacity", "--shadow-color",
  "--shadow-2xs", "--shadow-xs", "--shadow-sm", "--shadow", "--shadow-md",
  "--shadow-lg", "--shadow-xl", "--shadow-2xl",
] as const);

/** Dimensional mapping keys allowed in the dimensions payload (13 seeded keys). */
export const DIMENSION_KEYS = Object.freeze([
  "height", "controlPy", "listHover", "padding",
  "cardRadius", "cardRadiusMultiplier",
  "border", "buttonPadding", "buttonRadius", "buttonBorder",
  "inputPadding", "inputRadius", "inputBorder",
] as const);

export type LightTokenName = (typeof LIGHT_TOKEN_NAMES)[number];
export type DarkTokenName = (typeof DARK_TOKEN_NAMES)[number];
export type DimensionKey = (typeof DIMENSION_KEYS)[number];

/** Stored JSON is a flat string map for both tokens and dimensions. */
export type ThemeTokenMap = Record<string, string>;

export interface ThemePayload {
  readonly light: ThemeTokenMap;
  readonly dark: ThemeTokenMap;
  readonly dimensions: ThemeTokenMap;
}

export interface ThemeSummary {
  readonly id: string;
  readonly tenantId: string | null;
  readonly themeKey: string;
  readonly name: string;
  readonly draftVersion: number | null;
  readonly publishedVersion: number | null;
  readonly publishedAt: string | null;
}

export interface ThemeDetail extends ThemeSummary {
  /** Published snapshots (always safe to expose). */
  readonly light: ThemeTokenMap | null;
  readonly dark: ThemeTokenMap | null;
  readonly dimensions: ThemeTokenMap | null;
  /** Draft snapshots — system admin only, never returned to tenant admins. */
  readonly draftLight?: ThemeTokenMap | null;
  readonly draftDark?: ThemeTokenMap | null;
  readonly draftDimensions?: ThemeTokenMap | null;
}

export interface ThemeRevisionSummary {
  readonly themeId: string;
  readonly version: number;
  readonly actor: string;
  readonly note: string | null;
  readonly createdAt: string;
}

export interface EffectiveTheme {
  readonly tenantId: string;
  readonly themeId: string;
  readonly name: string;
  readonly themeKey: string;
  readonly version: number;
  readonly light: ThemeTokenMap;
  readonly dark: ThemeTokenMap;
  readonly dimensions: ThemeTokenMap;
  readonly publishedAt: string | null;
}

export class ThemeValidationError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "ThemeValidationError";
    this.field = field;
  }
}

const MAX_VALUE_LENGTH = 512;
/** Characters that could break out of a CSS declaration or an HTML <style> block. */
const UNSAFE_CSS_VALUE = /[;{}<>\x00-\x1f\x7f]/;
const NUMERIC = /^\d+(?:\.\d+)?$/;
const CSS_LENGTH = /^\d+(?:\.\d+)?(?:px|rem|em)$/;
const RADIUS_ENUM = /^(?:default|none|full)$/;
const DIMENSION_VALUES: Partial<Record<DimensionKey, RegExp>> = {
  cardRadius: RADIUS_ENUM,
  buttonRadius: RADIUS_ENUM,
  inputRadius: RADIUS_ENUM,
  border: CSS_LENGTH,
  buttonBorder: CSS_LENGTH,
  inputBorder: CSS_LENGTH,
};

/**
 * Validate a flat string map. Unknown keys, non-string values, empty values,
 * oversized values and CSS-breaking characters are rejected. The full canonical
 * key set is required so a published theme always serializes deterministically.
 */
export function validateStringMap(
  payload: unknown,
  field: string,
  allowed: readonly string[],
  valuePattern?: (key: string) => RegExp | undefined,
): ThemeTokenMap {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ThemeValidationError(field, `${field} must be a JSON object.`);
  }
  const input = payload as Record<string, unknown>;
  const keys = Object.keys(input);
  const unknown = keys.filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new ThemeValidationError(field, `${field} contains unknown key(s): ${unknown.join(", ")}.`);
  }
  const missing = allowed.filter((key) => !keys.includes(key));
  if (missing.length) {
    throw new ThemeValidationError(field, `${field} is missing required key(s): ${missing.join(", ")}.`);
  }
  const result: ThemeTokenMap = {};
  for (const key of [...allowed].sort()) {
    const value = input[key];
    if (typeof value !== "string") {
      throw new ThemeValidationError(field, `${field}.${key} must be a string.`);
    }
    if (!value.length || value.length > MAX_VALUE_LENGTH) {
      throw new ThemeValidationError(field, `${field}.${key} must be 1-${MAX_VALUE_LENGTH} characters.`);
    }
    if (UNSAFE_CSS_VALUE.test(value)) {
      throw new ThemeValidationError(field, `${field}.${key} contains CSS-breaking characters; CSS values cannot contain ;, {}, <, >, or control characters.`);
    }
    const pattern = valuePattern?.(key);
    if (pattern && !pattern.test(value)) {
      throw new ThemeValidationError(field, `${field}.${key} must be a valid number, CSS length, or keyword.`);
    }
    result[key] = value;
  }
  return result;
}

/** Validate and normalize a complete theme payload before it becomes a revision. */
export function validateThemePayload(payload: unknown): ThemePayload {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ThemeValidationError("body", "Request body must be a JSON object.");
  }
  const input = payload as Record<string, unknown>;
  return {
    light: validateStringMap(input.light, "light", LIGHT_TOKEN_NAMES),
    dark: validateStringMap(input.dark, "dark", DARK_TOKEN_NAMES),
    dimensions: validateStringMap(
      input.dimensions,
      "dimensions",
      DIMENSION_KEYS,
      (key) => DIMENSION_VALUES[key as DimensionKey] ?? NUMERIC,
    ),
  };
}

/** Deterministic JSON for immutable revision storage. */
export function serializeTokenMap(map: ThemeTokenMap): string {
  const sorted: ThemeTokenMap = {};
  for (const key of Object.keys(map).sort()) sorted[key] = map[key];
  return JSON.stringify(sorted);
}

export function parseTokenMap(json: string): ThemeTokenMap {
  const value: unknown = JSON.parse(json);
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  return value as ThemeTokenMap;
}
