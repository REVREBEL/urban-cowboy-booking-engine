/**
 * Color HEX Normalization and Validation
 *
 * Implements architectural decision D03 from docs/admin-blueprint/v2.9/schema-decisions.md:
 * "Normalize trim + uppercase #RRGGBB before writes; DDL already enforces uppercase."
 *
 * Enforces strict uppercase six-digit #RRGGBB hex format before persistence.
 * Rejects 8-digit alpha hex values (#RRGGBBAA) per the storage contract.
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
 * Regex for 6-digit hex color with leading #.
 */
const HEX_6_REGEX = /^#([0-9A-Fa-f]{6})$/;

/**
 * Regex for 3-digit shorthand hex color with leading #.
 */
const HEX_3_REGEX = /^#([0-9A-Fa-f]{3})$/;

/**
 * Regex matching unsupported 8-digit alpha hex.
 */
const HEX_8_ALPHA_REGEX = /^#([0-9A-Fa-f]{8})$/;

/**
 * Checks whether a given value is a valid 6-digit (or 3-digit expandable) hex color string.
 * Alpha hex (#RRGGBBAA) is explicitly rejected per D03.
 */
export function isValidHex(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return HEX_6_REGEX.test(trimmed) || HEX_3_REGEX.test(trimmed);
}

/**
 * Normalizes a hex color string into trimmed uppercase #RRGGBB.
 * Expands 3-digit shorthand (#RGB -> #RRGGBB).
 *
 * @throws {InvalidHexColorError} if value is not a valid 6-digit hex string or has alpha
 */
export function normalizeUppercaseHex(value: unknown): string {
  if (typeof value !== "string") {
    throw new InvalidHexColorError(value, "Hex color value must be a string.");
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new InvalidHexColorError(value, "Hex color value cannot be empty.");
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

/**
 * Strict enforcement function to be run before database persistence or API submission.
 * Throws InvalidHexColorError if the value cannot be normalized to valid uppercase 6-digit #RRGGBB.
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
 * Rejects 8-digit alpha hex and malformed formats with actionable error messages.
 */
export function validateHexColor(value: unknown, fieldName?: string): HexValidationResult {
  if (typeof value !== "string" || !value.trim()) {
    return {
      isValid: false,
      error: fieldName ? `"${fieldName}" is required.` : "Hex color is required.",
    };
  }

  const trimmed = value.trim();

  if (HEX_8_ALPHA_REGEX.test(trimmed)) {
    return {
      isValid: false,
      error: "Alpha hex colors (#RRGGBBAA) are not supported. Please use 6-digit #RRGGBB.",
    };
  }

  if (!isValidHex(trimmed)) {
    return {
      isValid: false,
      error: fieldName
        ? `"${fieldName}" must be a valid 6-digit HEX color starting with "#" (e.g. #2C2C2C).`
        : 'Must be a valid 6-digit HEX color starting with "#" (e.g. #2C2C2C).',
    };
  }

  return {
    isValid: true,
    normalized: normalizeUppercaseHex(trimmed),
  };
}
