/**
 * Comprehensive verification for Linear COW-145:
 * Shared forms, display resolver, uppercase HEX normalization, schema help,
 * human-readable selects/cards, and reference audit inventory.
 */
import assert from "node:assert/strict";
import { readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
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
  createScopedReferenceStore,
  auditUnresolvedReferences,
  formatAuditInventorySummary,
  isReferenceSelectableForNewWrite,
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
  recordsFromResponse,
  RESOURCE_SECTIONS,
  type ResourceSectionConfig,
} from "../admin-app/lib/resource-fields.ts";

const root = new URL("../", import.meta.url);
const read = (pathStr: string) => readFileSync(new URL(pathStr, root), "utf8");

// ============================================================================
// 1. UPPERCASE HEX NORMALIZATION & VALIDATION TESTS (D03 Contract)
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

test("normalizeUppercaseHex trims leading and trailing whitespace", () => {
  assert.equal(normalizeUppercaseHex("   #1a2b3c   "), "#1A2B3C");
  assert.equal(normalizeUppercaseHex("\t#fff\n"), "#FFFFFF");
});

test("normalizeUppercaseHex throws InvalidHexColorError on invalid formats and 8-digit RGBA hex (D03 rejection)", () => {
  // D03 contract: 8-digit alpha hex must be rejected
  assert.throws(() => normalizeUppercaseHex("#abcdef80"), InvalidHexColorError);
  assert.throws(() => normalizeUppercaseHex("#11223344"), InvalidHexColorError);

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
  // 8-digit hex is NOT valid per D03 storage contract
  assert.equal(isValidHex("#12345678"), false);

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
// 2. DISPLAY RESOLVER & TENANT-SCOPED INTEGRITY TESTS (D07 Contract)
// ============================================================================

test("resolveDisplayLabel resolves verified same-tenant records to human-readable names", () => {
  const store = createScopedReferenceStore("urban-cowboy", [
    { domain: "locations", tenant_id: "urban-cowboy", id: "denver", name: "Urban Cowboy Denver" },
    { domain: "rooms", tenant_id: "urban-cowboy", id: "cabin_1", name: "The Walden Cabin" },
    { domain: "amenities_features", tenant_id: "urban-cowboy", id: "clawfoot_tub", name: "Freestanding Clawfoot Soaking Tub" },
    { domain: "ref_bed_types", tenant_id: "urban-cowboy", id: "king", name: "King Bed" },
  ]);

  const loc = resolveDisplayLabel("denver", "locations", { store, tenantId: "urban-cowboy" });
  assert.equal(loc.label, "Urban Cowboy Denver");
  assert.equal(loc.isUnavailable, false);
  assert.equal(loc.rawId, "denver");

  const room = resolveDisplayLabel("cabin_1", "rooms", { store, tenantId: "urban-cowboy" });
  assert.equal(room.label, "The Walden Cabin");
  assert.equal(room.isUnavailable, false);

  const amenity = resolveDisplayLabel("clawfoot_tub", "amenities_features", {
    store,
    tenantId: "urban-cowboy",
  });
  assert.equal(amenity.label, "Freestanding Clawfoot Soaking Tub");
  assert.equal(amenity.isUnavailable, false);
});

test("resolveDisplayLabel strictly enforces 'Name unavailable' on cross-tenant records", () => {
  const store = createScopedReferenceStore("other-tenant", [
    { domain: "locations", tenant_id: "other-tenant", id: "denver", name: "Other Tenant Denver" },
  ]);

  // Requesting from urban-cowboy scope must reject other-tenant's record
  const result = resolveDisplayLabel("denver", "locations", {
    store,
    tenantId: "urban-cowboy",
  });
  assert.equal(result.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(result.isUnavailable, true);
  assert.equal(result.rawId, "denver");
});

test("resolveDisplayLabel strictly enforces 'Name unavailable' and NEVER returns raw ID as primary label", () => {
  const missingId = "unknown_entity_uuid_99999";
  const result = resolveDisplayLabel(missingId, "locations", { tenantId: "urban-cowboy" });

  assert.equal(result.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(result.isUnavailable, true);
  assert.equal(result.rawId, missingId);
  assert.equal(formatSecondaryMetadata(result), `Raw ID: ${missingId}`);
  assert.notEqual(result.label, missingId);
});

test("isReferenceSelectableForNewWrite allows verified items and blocks unavailable items", () => {
  const store = createScopedReferenceStore("urban-cowboy", [
    { domain: "locations", tenant_id: "urban-cowboy", id: "loc-1", name: "Nashville" },
  ]);

  const verified = resolveDisplayLabel("loc-1", "locations", { store, tenantId: "urban-cowboy" });
  assert.equal(isReferenceSelectableForNewWrite(verified), true);

  const unverified = resolveDisplayLabel("missing-loc", "locations", {
    store,
    tenantId: "urban-cowboy",
  });
  assert.equal(isReferenceSelectableForNewWrite(unverified), false);
});

test("auditUnresolvedReferences computes resolution rate and itemizes unresolved references", () => {
  const store = createScopedReferenceStore("urban-cowboy", [
    { domain: "locations", tenant_id: "urban-cowboy", id: "loc-1", name: "Denver" },
    { domain: "locations", tenant_id: "urban-cowboy", id: "loc-2", name: "Nashville" },
  ]);

  const records = [
    { id: "r1", location_id: "loc-1" },
    { id: "r2", location_id: "loc-2" },
    { id: "r3", location_id: "loc-missing" },
  ];

  const audit = auditUnresolvedReferences(
    records,
    [{ fieldName: "location_id", domain: "locations" }],
    { store, tenantId: "urban-cowboy" },
  );

  assert.equal(audit.totalReferences, 3);
  assert.equal(audit.resolvedCount, 2);
  assert.equal(audit.unresolvedCount, 1);
  assert.equal(audit.resolutionRate, 66.7);
  assert.equal(audit.unresolvedItems[0].foreignKey, "loc-missing");

  const summary = formatAuditInventorySummary(audit);
  assert.ok(summary.includes("66.7%"));
  assert.ok(summary.includes("1 of 3 references unresolvable"));
});

// ============================================================================
// 3. SCHEMA REGISTRY METADATA TESTS
// ============================================================================

test("schema registry contains tables and marks live D1 tables versus blueprint proposals", () => {
  const tables = listTableSchemas();
  assert.ok(tables.length >= 25, "Should have 25+ registered tables");

  // D1 live tables
  const roomTypes = getTableSchema("room_types");
  assert.ok(roomTypes);
  assert.equal(roomTypes?.isLiveTable, true);
  assert.equal(roomTypes?.storageTier, "d1");

  const extras = getTableSchema("extras");
  assert.ok(extras);
  assert.equal(extras?.isLiveTable, true);

  const recovery = getTableSchema("recovery_campaigns");
  assert.ok(recovery);
  assert.equal(recovery?.isLiveTable, true);

  // Blueprint proposals
  const refColors = getTableSchema("ref_colors");
  assert.ok(refColors);
  assert.equal(refColors?.isLiveTable, false);
  assert.equal(refColors?.storageTier, "blueprint");

  // Field schema test
  const nameField = getFieldSchema("room_types", "name");
  assert.ok(nameField?.uiLabel.includes("Name"));
  assert.equal(nameField?.required, true);
});

// ============================================================================
// 4. RESOURCE FIELDS DESCRIPTIVE PRIMARY LABELS
// ============================================================================

test("recordLabel enforces explicit descriptive candidates and rejects foreign keys as primary titles", () => {
  const recoveryConfig = RESOURCE_SECTIONS["recovery"];
  assert.ok(recoveryConfig);

  // When only cart_id and id exist, recordLabel must NOT use cart_id; returns Name unavailable
  const rowCartOnly = { id: "rec-1", cart_id: "cart-9999", created_at: "2026-11-23" };
  assert.equal(recordLabel(rowCartOnly, recoveryConfig), "Name unavailable");

  // When descriptive candidate guest_name exists, it becomes primary label
  const rowWithGuest = {
    id: "rec-1",
    cart_id: "cart-9999",
    guest_name: "Eleanor Vance",
  };
  assert.equal(recordLabel(rowWithGuest, recoveryConfig), "Eleanor Vance");

  // For rates: rateProductId must NOT become primary label
  const ratesConfig = RESOURCE_SECTIONS["rates"];
  assert.ok(ratesConfig);
  const rateIdOnly = { id: "rate-1", rateProductId: "mews-12345" };
  assert.equal(recordLabel(rateIdOnly, ratesConfig), "Name unavailable");

  const rateNamed = { id: "rate-1", name: "Summer Retreat", rateProductId: "mews-12345" };
  assert.equal(recordLabel(rateNamed, ratesConfig), "Summer Retreat");
});

// ============================================================================
// 5. INTERACTIVE RENDERED JSDOM + TESTING LIBRARY TESTS
// ============================================================================

test("interactive component verification: CardSelect roving tabindex, HexColorField validation, and HumanSelect", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalThis.Node = dom.window.Node as any;
  globalThis.NodeFilter = dom.window.NodeFilter as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.CustomEvent = dom.window.CustomEvent as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as any;
  globalThis.FocusEvent = dom.window.FocusEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;

  const esbuild = (await import("esbuild")).default;
  const tmpDir = "./tests/.tmp_test_shared_forms";
  mkdirSync(tmpDir, { recursive: true });

  const entryFile = `${tmpDir}/entry.ts`;
  writeFileSync(
    entryFile,
    `
    export { CardSelect } from "../../admin-app/components/ui/card-select.tsx";
    export { HexColorField } from "../../admin-app/components/ui/hex-color-field.tsx";
    export { HumanSelect } from "../../admin-app/components/ui/human-select.tsx";
    export { SchemaHelpTooltip, TableDefinitionHeader } from "../../admin-app/components/ui/schema-help.tsx";
    `,
  );

  esbuild.buildSync({
    entryPoints: [entryFile],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act } = await import("@testing-library/react");
    const { CardSelect, HexColorField, HumanSelect, TableDefinitionHeader } = await import(
      new URL("./tests/.tmp_test_shared_forms/bundle.js", "file://" + process.cwd() + "/").href
    );

    // ------------------------------------------------------------------------
    // A. CardSelect Roving Tabindex & Arrow Key Navigation
    // ------------------------------------------------------------------------
    let cardSelectedValue = "";
    const options = [
      { id: "opt-1", title: "Option 1", description: "First choice" },
      { id: "opt-2", title: "Option 2", description: "Second choice" },
      { id: "opt-disabled", title: "Disabled Option", disabled: true },
      { id: "opt-3", title: "Option 3", description: "Third choice" },
    ];

    const { unmount: unmountCardSelect, rerender: rerenderCardSelect } = render(
      React.createElement(CardSelect, {
        value: cardSelectedValue,
        onChange: (v: string) => {
          cardSelectedValue = v;
        },
        options,
      }),
    );

    // 1. Unselected state: First enabled option has tabIndex=0, others have tabIndex=-1
    const radios = screen.getAllByRole("radio");
    assert.equal(radios.length, 4);
    assert.equal(radios[0].getAttribute("tabindex"), "0", "First enabled card has tabIndex=0");
    assert.equal(radios[1].getAttribute("tabindex"), "-1");
    assert.equal(radios[2].getAttribute("tabindex"), "-1");
    assert.equal(radios[3].getAttribute("tabindex"), "-1");

    // 2. ArrowDown advances selection and skips disabled item
    // Focus first radio
    radios[0].focus();
    await act(async () => {
      fireEvent.keyDown(radios[0], { key: "ArrowDown" });
    });
    assert.equal(cardSelectedValue, "opt-2", "ArrowDown selected opt-2");

    // Rerender with updated value
    rerenderCardSelect(
      React.createElement(CardSelect, {
        value: "opt-2",
        onChange: (v: string) => {
          cardSelectedValue = v;
        },
        options,
      }),
    );
    assert.equal(radios[1].getAttribute("tabindex"), "0", "Selected opt-2 has tabIndex=0");
    assert.equal(radios[0].getAttribute("tabindex"), "-1");

    // 3. ArrowDown from opt-2 skips opt-disabled and lands on opt-3
    radios[1].focus();
    await act(async () => {
      fireEvent.keyDown(radios[1], { key: "ArrowDown" });
    });
    assert.equal(cardSelectedValue, "opt-3", "ArrowDown skipped disabled item to opt-3");

    unmountCardSelect();

    // ------------------------------------------------------------------------
    // B. HexColorField Validation & Stale Submission Prevention
    // ------------------------------------------------------------------------
    let hexValue = "#1A2B3C";
    let isHexValid = true;

    const { unmount: unmountHex } = render(
      React.createElement(HexColorField, {
        value: hexValue,
        onChange: (val: string) => {
          hexValue = val;
        },
        onValidationChange: (valid: boolean) => {
          isHexValid = valid;
        },
      }),
    );

    const hexInput = screen.getByRole("textbox");
    assert.equal(hexInput.getAttribute("value"), "#1A2B3C");

    // Type invalid color: immediately sets error and clears parent state to prevent stale submission
    await act(async () => {
      fireEvent.change(hexInput, { target: { value: "invalid-hex" } });
    });

    assert.equal(isHexValid, false, "Hex field reports invalid status");
    assert.equal(hexValue, "", "Parent state cleared on invalid input to prevent stale submission");
    const alert = screen.getByRole("alert");
    assert.ok(alert, "Validation error message displayed");

    // Type valid 3-digit shorthand and blur -> expands to 6-digit uppercase #AABBCC
    await act(async () => {
      fireEvent.change(hexInput, { target: { value: "#abc" } });
      fireEvent.blur(hexInput);
    });

    assert.equal(isHexValid, true, "Hex field reports valid status");
    assert.equal(hexValue, "#AABBCC", "Hex field expanded 3-digit shorthand to uppercase #AABBCC");

    unmountHex();

    // ------------------------------------------------------------------------
    // C. TableDefinitionHeader with D1 Live Badge
    // ------------------------------------------------------------------------
    const { unmount: unmountHeader } = render(
      React.createElement(TableDefinitionHeader, {
        tableName: "room_types",
      }),
    );

    const region = screen.getByRole("region", { name: /Table definition for room_types/i });
    assert.ok(region, "Table definition region rendered");
    assert.ok(screen.getByText("D1 Live Table"), "Live table badge displayed");

    unmountHeader();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
