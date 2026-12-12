/**
 * Comprehensive verification for Linear COW-145:
 * Shared forms, display resolver, uppercase HEX normalization, schema help,
 * human-readable selects/cards, and reference audit inventory.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Lib imports
import {
  normalizeUppercaseHex,
  enforceUppercaseHex,
  isValidHex,
  validateHexColor,
  InvalidHexColorError,
} from "../admin-app/lib/color-hex.ts";

import {
  resolveDisplayLabel,
  formatSecondaryMetadata,
  createDisplayResolver,
  auditUnresolvedReferences,
  formatAuditInventorySummary,
  CANONICAL_REFERENCE_SEEDS,
  NAME_UNAVAILABLE_LABEL,
} from "../admin-app/lib/display-resolver.ts";

import {
  getTableSchema,
  getFieldSchema,
  getFieldDescription,
  listTableSchemas,
} from "../admin-app/lib/schema-registry.ts";

import {
  recordLabel,
  displayFields,
  type ResourceSectionConfig,
} from "../admin-app/lib/resource-fields.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

// ============================================================================
// 1. UPPERCASE HEX NORMALIZATION & VALIDATION TESTS
// ============================================================================

test("normalizeUppercaseHex normalizes 6-digit lowercase hex to uppercase #RRGGBB", () => {
  assert.equal(normalizeUppercaseHex("#abcdef"), "#ABCDEF");
  assert.equal(normalizeUppercaseHex("#1a2b3c"), "#1A2B3C");
  assert.equal(normalizeUppercaseHex("#ffffff"), "#FFFFFF");
  assert.equal(normalizeUppercaseHex("#000000"), "#000000");
  assert.equal(normalizeUppercaseHex("#8b2500"), "#8B2500");
});

test("normalizeUppercaseHex expands 3-digit hex shorthand to full 6-digit uppercase #RRGGBB", () => {
  assert.equal(normalizeUppercaseHex("#fff"), "#FFFFFF");
  assert.equal(normalizeUppercaseHex("#000"), "#000000");
  assert.equal(normalizeUppercaseHex("#abc"), "#AABBCC");
  assert.equal(normalizeUppercaseHex("#123"), "#112233");
  assert.equal(normalizeUppercaseHex("#f0a"), "#FF00AA");
});

test("normalizeUppercaseHex normalizes 8-digit RGBA hex to uppercase #RRGGBBAA", () => {
  assert.equal(normalizeUppercaseHex("#abcdef80"), "#ABCDEF80");
  assert.equal(normalizeUppercaseHex("#11223344"), "#11223344");
  assert.equal(normalizeUppercaseHex("#ffffff00"), "#FFFFFF00");
});

test("normalizeUppercaseHex trims leading and trailing whitespace", () => {
  assert.equal(normalizeUppercaseHex("   #1a2b3c   "), "#1A2B3C");
  assert.equal(normalizeUppercaseHex("\t#fff\n"), "#FFFFFF");
});

test("normalizeUppercaseHex throws InvalidHexColorError on invalid formats", () => {
  // Missing # prefix
  assert.throws(() => normalizeUppercaseHex("FFFFFF"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("123"), InvalidHexColorError);

  // Invalid lengths
  assert.throws(() => normalizeUppercaseHex("#1"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#12"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#1234"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#12345"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#1234567"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#123456789"), InvalidHexColorError);

  // Non-hex characters
  assert.throws(() => normalizeUppercaseHex("#gggggg"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#12345z"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#zzz"), InvalidHexColorError);

  // Null, undefined, empty
  assert.throws(() => normalizeUppercaseHex(""), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("   "), InvalidHexColorError);
  // @ts-expect-error test invalid inputs
  assert.throws(() => normalizeUppercaseHex(null), InvalidHexColorError);
  // @ts-expect-error test invalid inputs
  assert.throws(() => normalizeUppercaseHex(undefined), InvalidHexColorError);
});

test("enforceUppercaseHex includes field name in error when provided", () => {
  assert.throws(
    () => enforceUppercaseHex("not-a-hex", "background_color"),
    (err: unknown) => {
      assert.ok(err instanceof InvalidHexColorError);
      assert.ok(err.message.includes("background_color"));
      return true;
    },
  );
});

test("isValidHex returns boolean correctly without throwing", () => {
  assert.equal(isValidHex("#ABCDEF"), true);
  assert.equal(isValidHex("#abcdef"), true);
  assert.equal(isValidHex("#FFF"), true);
  assert.equal(isValidHex("#12345678"), true);

  assert.equal(isValidHex("ABCDEF"), false);
  assert.equal(isValidHex("#12"), false);
  assert.equal(isValidHex("#GGGGGG"), false);
  assert.equal(isValidHex(""), false);
  assert.equal(isValidHex(null), false);
  assert.equal(isValidHex(undefined), false);
});

test("validateHexColor returns structured validation result", () => {
  const validResult = validateHexColor("#1a2b3c");
  assert.equal(validResult.isValid, true);
  assert.equal(validResult.normalized, "#1A2B3C");
  assert.equal(validResult.error, undefined);

  const invalidResult = validateHexColor("invalid-color", "accent");
  assert.equal(invalidResult.isValid, false);
  assert.equal(invalidResult.normalized, undefined);
  assert.ok(invalidResult.error?.includes("accent"));
});

// ============================================================================
// 2. DISPLAY RESOLVER & "NAME UNAVAILABLE" TESTS (D07)
// ============================================================================

test("resolveDisplayLabel resolves canonical seed dictionaries to human-readable names", () => {
  // Locations
  const loc = resolveDisplayLabel("denver", "locations");
  assert.equal(loc.label, "Urban Cowboy Denver");
  assert.equal(loc.isUnavailable, false);
  assert.equal(loc.rawId, "denver");

  // Rooms
  const room = resolveDisplayLabel("cabin_1", "rooms");
  assert.equal(room.label, "The Walden Cabin");
  assert.equal(room.isUnavailable, false);

  // Amenities
  const amenity = resolveDisplayLabel("clawfoot_tub", "amenities_features");
  assert.equal(amenity.label, "Freestanding Clawfoot Soaking Tub");
  assert.equal(amenity.isUnavailable, false);

  // Amenity Categories
  const cat = resolveDisplayLabel("rooms", "ref_amenity_feature_categories");
  assert.equal(cat.label, "In-Room Comforts");

  // Beds
  const bed = resolveDisplayLabel("king", "ref_bed_types");
  assert.equal(bed.label, "King Bed");

  // Bed configurations
  const bedCfg = resolveDisplayLabel("1_king", "ref_bed_configurations");
  assert.equal(bedCfg.label, "1 King Bed");

  // Colors
  const color = resolveDisplayLabel("sage", "ref_colors");
  assert.equal(color.label, "Sagebrush Green");

  // Fonts
  const font = resolveDisplayLabel("vintage_serif", "ref_fonts");
  assert.equal(font.label, "Vintage Serif");

  // Font Pairs
  const fontPair = resolveDisplayLabel("editorial_classic", "ref_font_pairs");
  assert.equal(fontPair.label, "Editorial Classic (Serif + Sans)");

  // Themes
  const theme = resolveDisplayLabel("rustic_luxury", "ref_themes");
  assert.equal(theme.label, "Rustic Luxury");

  // Outlets
  const outlet = resolveDisplayLabel("bar", "ref_outlet_types");
  assert.equal(outlet.label, "Cocktail Bar & Lounge");

  // Room Classes
  const roomClass = resolveDisplayLabel("suite", "ref_room_classes");
  assert.equal(roomClass.label, "Signature Suite");

  // Review Sources
  const review = resolveDisplayLabel("google", "ref_review_sources");
  assert.equal(review.label, "Google Reviews");

  // Rates
  const rate = resolveDisplayLabel("best_available", "rates");
  assert.equal(rate.label, "Best Flexible Rate");
});

test("resolveDisplayLabel strictly enforces 'Name unavailable' and NEVER returns raw ID as primary label", () => {
  const missingId = "unknown_entity_uuid_99999";
  const result = resolveDisplayLabel(missingId, "locations");

  // Primary label MUST be NAME_UNAVAILABLE_LABEL ("Name unavailable")
  assert.equal(result.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(result.isUnavailable, true);

  // Raw ID MUST be preserved in rawId
  assert.equal(result.rawId, missingId);

  // Format secondary metadata MUST provide ID
  assert.equal(formatSecondaryMetadata(result), `ID: ${missingId}`);

  // Primary label MUST NOT equal raw ID
  assert.notEqual(result.label, missingId);
});

test("resolveDisplayLabel handles null, undefined, and empty string as 'Name unavailable'", () => {
  const emptyResult = resolveDisplayLabel("", "rooms");
  assert.equal(emptyResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(emptyResult.isUnavailable, true);

  const nullResult = resolveDisplayLabel(null, "rooms");
  assert.equal(nullResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(nullResult.isUnavailable, true);

  const undefinedResult = resolveDisplayLabel(undefined, "rooms");
  assert.equal(undefinedResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(undefinedResult.isUnavailable, true);
});

test("resolveDisplayLabel supports custom dictionary overrides and fallbacks", () => {
  const customDict = {
    custom_1: "Custom Item One",
    custom_2: { id: "custom_2", name: "Custom Item Two", description: "A custom description" },
  };

  const resolved = resolveDisplayLabel("custom_1", "custom", {
    customDictionary: customDict,
  });
  assert.equal(resolved.label, "Custom Item One");
  assert.equal(resolved.isUnavailable, false);

  const resolved2 = resolveDisplayLabel("custom_2", "custom", {
    customDictionary: customDict,
  });
  assert.equal(resolved2.label, "Custom Item Two");
  assert.equal(resolved2.description, "A custom description");

  const missing = resolveDisplayLabel("custom_missing", "custom", {
    customDictionary: customDict,
  });
  assert.equal(missing.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(missing.isUnavailable, true);
  assert.equal(missing.rawId, "custom_missing");
});

test("formatSecondaryMetadata correctly formats ID metadata", () => {
  const item = resolveDisplayLabel("ref_123", "locations");
  assert.equal(formatSecondaryMetadata(item), "ID: ref_123");

  const emptyItem = resolveDisplayLabel(null, "locations");
  assert.equal(formatSecondaryMetadata(emptyItem), "");
});

test("createDisplayResolver creates pre-configured resolver function", () => {
  const resolver = createDisplayResolver();
  const result = resolver.resolve("sage", "ref_colors");
  assert.equal(result.label, "Sagebrush Green");
  assert.equal(result.isUnavailable, false);

  const missing = resolver.resolve("unknown_color", "ref_colors");
  assert.equal(missing.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(missing.isUnavailable, true);

  // Test dynamic registration
  resolver.register("ref_colors", {
    custom_teal: "Custom Velvet Teal",
  });
  const customResult = resolver.resolve("custom_teal", "ref_colors");
  assert.equal(customResult.label, "Custom Velvet Teal");
  assert.equal(customResult.isUnavailable, false);
});

// ============================================================================
// 3. REFERENCE AUDIT INVENTORY TESTS
// ============================================================================

test("auditUnresolvedReferences reports 100% resolution for fully resolved records", () => {
  const records = [
    { id: "rec-1", location_id: "denver", room_id: "cabin_1" },
    { id: "rec-2", location_id: "catskills", room_id: "penthouse" },
  ];

  const audit = auditUnresolvedReferences(records, {
    location_id: "locations",
    room_id: "rooms",
  });

  assert.equal(audit.totalRecords, 2);
  assert.equal(audit.totalReferences, 4);
  assert.equal(audit.resolvedCount, 4);
  assert.equal(audit.unresolvedCount, 0);
  assert.equal(audit.resolutionRatePercent, 100);
  assert.equal(audit.unresolvedInventory.length, 0);

  const summary = formatAuditInventorySummary(audit);
  assert.ok(summary.includes("resolved (100%)"));
  assert.ok(summary.includes("Zero 'Name unavailable' records"));
});

test("auditUnresolvedReferences accurately captures and itemizes unresolved references", () => {
  const records = [
    { id: "rec-1", location_id: "denver", bed_type_id: "king" },
    { id: "rec-2", location_id: "unknown_loc_99", bed_type_id: "queen" },
    { id: "rec-3", location_id: "nashville", bed_type_id: "missing_bed_x" },
  ];

  const audit = auditUnresolvedReferences(records, {
    location_id: "locations",
    bed_type_id: "ref_bed_types",
  });

  assert.equal(audit.totalRecords, 3);
  assert.equal(audit.totalReferences, 6);
  assert.equal(audit.resolvedCount, 4);
  assert.equal(audit.unresolvedCount, 2);
  assert.equal(audit.resolutionRatePercent, 66.7);
  assert.equal(audit.unresolvedInventory.length, 2);

  // Check itemization
  const item1 = audit.unresolvedInventory[0];
  assert.equal(item1.recordId, "rec-2");
  assert.equal(item1.field, "location_id");
  assert.equal(item1.rawId, "unknown_loc_99");
  assert.equal(item1.domain, "locations");

  const item2 = audit.unresolvedInventory[1];
  assert.equal(item2.recordId, "rec-3");
  assert.equal(item2.field, "bed_type_id");
  assert.equal(item2.rawId, "missing_bed_x");
  assert.equal(item2.domain, "ref_bed_types");

  // Summary output check
  const summary = formatAuditInventorySummary(audit);
  assert.ok(summary.includes("66.7%"));
  assert.ok(summary.includes("2 unresolved reference(s)"));
  assert.ok(summary.includes("unknown_loc_99"));
  assert.ok(summary.includes("missing_bed_x"));
});

// ============================================================================
// 4. SCHEMA REGISTRY METADATA TESTS
// ============================================================================

test("schema registry contains tables and fields from blueprint registry", () => {
  const tables = listTableSchemas();
  assert.ok(tables.length > 20, "Should have over 20 registered tables");

  // amenities_features
  const amenitiesSchema = getTableSchema("amenities_features");
  assert.ok(amenitiesSchema, "amenities_features exists");
  assert.equal(amenitiesSchema?.tableName, "amenities_features");
  assert.equal(amenitiesSchema?.displayName, "Amenities Features");
  assert.ok(amenitiesSchema?.columns && amenitiesSchema.columns.length > 5);

  // ref_colors
  const colorsSchema = getTableSchema("ref_colors");
  assert.ok(colorsSchema, "ref_colors exists");
  assert.equal(colorsSchema?.displayName, "Colors");

  // getFieldSchema checks
  const nameField = getFieldSchema("amenities_features", "name");
  assert.equal(nameField.uiLabel, "Name");
  assert.equal(nameField.required, true);
  assert.equal(nameField.sqlType, "TEXT");

  const hexField = getFieldSchema("ref_colors", "hex_value");
  assert.equal(hexField.uiLabel, "Hex Value");
  assert.ok(hexField.description.includes("HEX") || hexField.description.includes("hex"));

  // Unknown table returns undefined
  assert.equal(getTableSchema("non_existent_table_xyz"), undefined);
});

test("getFieldDescription returns schema description or fallback", () => {
  const desc = getFieldDescription("amenities_features", "name");
  assert.ok(typeof desc === "string" && desc.length > 0);

  const fallback = getFieldDescription("amenities_features", "custom_dynamic_field");
  assert.ok(fallback.includes("custom dynamic field"));
});

// ============================================================================
// 5. RESOURCE FIELDS RECORD LABEL INTEGRATION
// ============================================================================

test("recordLabel in resource-fields returns 'Name unavailable' instead of bare raw IDs", () => {
  const testConfig: ResourceSectionConfig = {
    path: "/test",
    label: "test items",
    fields: [
      { key: "id", label: "ID" },
      { key: "name", label: "Name" },
    ],
  };

  // When name is present
  assert.equal(recordLabel({ id: "rec_1", name: "Valid Name" }, testConfig), "Valid Name");

  // When name is missing or empty, must NOT return rec_1 as primary label!
  assert.equal(recordLabel({ id: "rec_1" }, testConfig), NAME_UNAVAILABLE_LABEL);
  assert.equal(recordLabel({ id: "rec_1", name: "" }, testConfig), NAME_UNAVAILABLE_LABEL);
  assert.equal(recordLabel({ id: "rec_1", name: "   " }, testConfig), NAME_UNAVAILABLE_LABEL);
});

// ============================================================================
// 6. UI COMPONENT CONTRACT & ACCESSIBILITY AUDIT
// ============================================================================

test("schema help components implement accessible tooltip and table definitions", () => {
  const source = read("admin-app/components/ui/schema-help.tsx");

  // SchemaHelpTooltip contract
  assert.match(source, /export function SchemaHelpTooltip/);
  assert.match(source, /TooltipProvider/);
  assert.match(source, /TooltipTrigger/);
  assert.match(source, /TooltipContent/);
  assert.match(source, /aria-label=\{`Schema help for \${fieldName}`\}/);
  assert.match(source, /Info className="h-3\.5 w-3\.5"/);
  assert.match(source, /getFieldSchema/);

  // TableDefinitionHeader contract
  assert.match(source, /export function TableDefinitionHeader/);
  assert.match(source, /role="region"/);
  assert.match(source, /aria-label=\{`Table definition for \${tableName}`\}/);
  assert.match(source, /getTableSchema/);
  assert.match(source, /Database className="h-4 w-4/);
  assert.match(source, /displayTitle/);
  assert.match(source, /displayDescription/);
});

test("human select component retains raw IDs internally while displaying human labels", () => {
  const source = read("admin-app/components/ui/human-select.tsx");

  assert.match(source, /export const HumanSelect/);
  assert.match(source, /resolveDisplayLabel/);
  assert.match(source, /NAME_UNAVAILABLE_LABEL/);
  assert.match(source, /opt\.value/);
  assert.match(source, /aria-invalid/);
  assert.match(source, /aria-describedby/);
  assert.match(source, /role="alert"/);
});

test("card select component implements responsive cards with accessible radio semantics", () => {
  const source = read("admin-app/components/ui/card-select.tsx");

  assert.match(source, /export function CardSelect/);
  assert.match(source, /role="radiogroup"/);
  assert.match(source, /role="radio"/);
  assert.match(source, /aria-checked/);
  assert.match(source, /tabIndex=\{isItemDisabled \? -1 : isSelected \? 0 : -1\}/);
  assert.match(source, /resolveDisplayLabel/);
  assert.match(source, /NAME_UNAVAILABLE_LABEL/);
  assert.match(source, /grid grid-cols-1/);
});

test("hex color field enforces uppercase #RRGGBB and provides live swatch", () => {
  const source = read("admin-app/components/ui/hex-color-field.tsx");

  assert.match(source, /export const HexColorField/);
  assert.match(source, /normalizeUppercaseHex/);
  assert.match(source, /validateHexColor/);
  assert.match(source, /swatchBackground/);
  assert.match(source, /role="alert"/);
  assert.match(source, /aria-invalid/);
});

test("form primitives provide accessible labels, descriptions, errors, skeleton and empty states", () => {
  const source = read("admin-app/components/ui/form.tsx");

  // Form label and controls
  assert.match(source, /export const FormLabel/);
  assert.match(source, /export const FormControl/);
  assert.match(source, /export const FormDescription/);
  assert.match(source, /export const FormMessage/);
  assert.match(source, /aria-describedby/);
  assert.match(source, /aria-invalid/);
  assert.match(source, /role="alert"/);

  // FormSkeleton & FormEmptyState
  assert.match(source, /export function FormSkeleton/);
  assert.match(source, /role="status"/);
  assert.match(source, /aria-busy="true"/);
  assert.match(source, /export function FormEmptyState/);
});

test("AdminResourcePanel and BlueprintSectionView render TableDefinitionHeader", () => {
  const panelSource = read("admin-app/components/AdminResourcePanel.tsx");
  assert.match(panelSource, /TableDefinitionHeader/);
  assert.match(panelSource, /SECTION_TABLES/);

  const blueprintSource = read("admin-app/components/admin-shell/blueprint-section-view.tsx");
  assert.match(blueprintSource, /TableDefinitionHeader/);
  assert.match(blueprintSource, /SLUG_TO_TABLE/);
});
