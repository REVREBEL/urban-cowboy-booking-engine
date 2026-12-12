/**
 * Color HEX Normalization and Validation
 *
 * Implements architectural decision D03 from docs/admin-blueprint/v2.9/schema-decisions.md:
 * "Normalize trim + uppercase #RRGGBB before writes; DDL already enforces uppercase."
 *
 * Enforces uppercase #RRGGBB (or #RRGGBBAA) hex format before persistence.
 */

export class InvalidHexColorError extends Error {
  readonly rawValue: unknown;

  constructor(value: unknown, message?: string) {
    super(
      message ??
        `Invalid hex color value "${String(value)}". Expected format #RRGGBB (e.g. #FFFFFF).`,
    );
    this.name = "InvalidHexColorError";
    this.rawValue = value;
  }
}

/**
 * Regex for valid 3, 6, or 8-digit hex colors with leading #.
 */
const HEX_COLOR_REGEX = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;

/**
 * Checks whether a given value is a valid hex color string.
 */
export function isValidHex(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return HEX_COLOR_REGEX.test(trimmed);
}

/**
 * Normalizes any valid hex color string into trimmed uppercase #RRGGBB (or #RRGGBBAA).
 * Expands 3-digit shorthand (#rgb -> #RRGGBB).
 *
 * @throws {InvalidHexColorError} if value is not a valid hex string
 */
export function normalizeUppercaseHex(value: unknown): string {
  if (typeof value !== "string") {
    throw new InvalidHexColorError(value, "Hex color value must be a string.");
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new InvalidHexColorError(value, "Hex color value cannot be empty.");
  }

  const match = trimmed.match(HEX_COLOR_REGEX);
  if (!match) {
    throw new InvalidHexColorError(
      value,
      `Invalid hex color "${trimmed}". Expected #RRGGBB (or #RGB / #RRGGBBAA).`,
    );
  }

  const hexDigits = match[1];

  // Expand 3-digit shorthand #RGB -> #RRGGBB
  if (hexDigits.length === 3) {
    const r = hexDigits[0];
    const g = hexDigits[1];
    const b = hexDigits[2];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }

  // 6-digit #RRGGBB or 8-digit #RRGGBBAA
  return `#${hexDigits}`.toUpperCase();
}

/**
 * Strict enforcement function to be run before database persistence or API submission.
 * Throws InvalidHexColorError if the value cannot be normalized to valid uppercase HEX.
 */
export function enforceUppercaseHex(value: unknown, fieldName?: string): string {
  try {
    return normalizeUppercaseHex(value);
  } catch (err) {
    if (fieldName && err instanceof InvalidHexColorError) {
      throw new InvalidHexColorError(
        value,
        `Invalid HEX color format for "${fieldName}": ${err.message}`,
      );
    }
    throw err;
  }
}

export interface HexValidationResult {
  readonly isValid: boolean;
  readonly normalized?: string;
  readonly error?: string;
}

/**
 * Safe validator suitable for form input validation and field error generation.
 * Returns isValid, normalized uppercase value (if valid), and user-friendly error message.
 */
export function validateHexColor(value: unknown, fieldName?: string): HexValidationResult {
  const prefix = fieldName ? `"${fieldName}" ` : "";
  if (typeof value !== "string") {
    return {
      isValid: false,
      error: `${prefix}Color must be a text value in #RRGGBB format.`,
    };
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return {
      isValid: false,
      error: `${prefix}Color hex code is required.`,
    };
  }

  try {
    const normalized = normalizeUppercaseHex(trimmed);
    return {
      isValid: true,
      normalized,
    };
  } catch (err) {
    return {
      isValid: false,
      error:
        err instanceof InvalidHexColorError
          ? `${prefix}${err.message}`
          : `${prefix}Invalid hex color code. Expected format #RRGGBB.`,
    };
  }
}
