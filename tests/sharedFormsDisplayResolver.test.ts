/**
 * Comprehensive verification for Linear COW-145:
 * Shared forms, display resolver, uppercase HEX normalization, schema help,
 * human-readable selects/cards, and reference audit inventory.
 */
import assert from "node:assert/strict";
import { readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readdirSync } from "node:fs";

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
  getSectionTable,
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

test("resolveDisplayLabel strictly enforces tenant verification on customDictionary (D07)", () => {
  // Plain string dictionary entry has no tenant evidence; must be rejected when tenantId is required
  const customDictionary = {
    "loc-bypass": "Bypassed Location",
    "loc-valid": {
      id: "loc-valid",
      name: "Authorized Urban Cowboy Location",
      tenantId: "urban-cowboy",
    },
    "loc-other": {
      id: "loc-other",
      name: "Other Tenant Location",
      tenantId: "other-tenant",
    },
    "loc-global": {
      id: "loc-global",
      name: "Global Location",
      tenantId: "global",
    },
  };

  // 1. Plain string lacks tenant verification -> Name unavailable
  const stringResult = resolveDisplayLabel("loc-bypass", "locations", {
    customDictionary,
    tenantId: "urban-cowboy",
  });
  assert.equal(stringResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(stringResult.isUnavailable, true);

  // 2. Mismatched tenantId -> Name unavailable
  const mismatchedResult = resolveDisplayLabel("loc-other", "locations", {
    customDictionary,
    tenantId: "urban-cowboy",
  });
  assert.equal(mismatchedResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(mismatchedResult.isUnavailable, true);

  // 3. Caller supplied dictionary is not verified scoped lookup data
  const matchingResult = resolveDisplayLabel("loc-valid", "locations", {
    customDictionary,
    tenantId: "urban-cowboy",
  });
  assert.equal(matchingResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(matchingResult.isUnavailable, true);

  // 4. A global marker cannot authorize tenant-specific locations
  const globalResult = resolveDisplayLabel("loc-global", "locations", {
    customDictionary,
    tenantId: "urban-cowboy",
  });
  assert.equal(globalResult.label, NAME_UNAVAILABLE_LABEL);
  assert.equal(globalResult.isUnavailable, true);
});

test("createScopedReferenceStore rejects records lacking tenant verification or from other tenants", () => {
  const store = createScopedReferenceStore("urban-cowboy", [
    { domain: "locations", id: "loc-no-tenant", name: "Unverified Location" } as any,
    { domain: "locations", tenant_id: "other-tenant", id: "loc-other", name: "Other Location" },
    { domain: "locations", tenant_id: "urban-cowboy", id: "loc-verified", name: "Verified Location" },
  ]);

  // Unverified record must have been skipped
  assert.equal(store.records["locations"]["loc-no-tenant"], undefined);
  // Other tenant record must have been skipped
  assert.equal(store.records["locations"]["loc-other"], undefined);
  // Verified record is retained
  assert.ok(store.records["locations"]["loc-verified"]);
  assert.equal(store.records["locations"]["loc-verified"].name, "Verified Location");
});

test("auditUnresolvedReferences distinguishes unavailable lookup data from missing references", () => {
  const store = createScopedReferenceStore("urban-cowboy", [
    { domain: "locations", tenant_id: "urban-cowboy", id: "loc-1", name: "Denver" },
  ]);

  const records = [
    { id: "r1", location_id: "loc-1", category_id: "cat-1" },
    { id: "r2", locationId: "loc-missing", categoryId: "cat-2" },
  ];

  const audit = auditUnresolvedReferences(
    records,
    [
      { fieldName: "location_id", domain: "locations" },
      { fieldName: "category_id", domain: "ref_amenity_feature_categories" },
    ],
    { store, tenantId: "urban-cowboy" },
  );

  // Locations domain had lookup data (store): 1 resolved, 1 missing
  assert.equal(audit.resolvedCount, 1);
  assert.equal(audit.unresolvedCount, 1);
  assert.equal(audit.unresolvedItems[0].foreignKey, "loc-missing");

  // ref_amenity_feature_categories had NO lookup data in store: flagged in lookupUnavailableDomains
  assert.ok(audit.lookupUnavailableDomains.includes("ref_amenity_feature_categories"));
  assert.equal(audit.lookupUnavailableCount, 2);

  const summary = formatAuditInventorySummary(audit);
  assert.ok(summary.includes("Lookup data unavailable for ref_amenity_feature_categories"));
  assert.ok(summary.includes("1 missing references verified"));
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

  const cartAbandonments = getTableSchema("cart_abandonments");
  assert.ok(cartAbandonments, "cart_abandonments must be registered in schema registry");
  assert.equal(cartAbandonments?.isLiveTable, true);
  assert.equal(cartAbandonments?.storageTier, "d1");
  assert.ok(cartAbandonments?.columns.includes("session_id"));
  assert.ok(cartAbandonments?.columns.includes("reservation_id"));
  assert.ok(cartAbandonments?.columns.includes("status"));

  const extras = getTableSchema("extras");
  assert.ok(extras);
  assert.equal(extras?.isLiveTable, true);

  const recovery = getTableSchema("recovery_campaigns");
  assert.ok(recovery);
  assert.equal(recovery?.isLiveTable, true);

  // D1 live tables
  const refColors = getTableSchema("ref_colors");
  assert.ok(refColors);
  assert.equal(refColors?.isLiveTable, true);
  assert.equal(refColors?.storageTier, "d1");

  // Blueprint proposals
  const refBedTypes = getTableSchema("ref_bed_types");
  assert.ok(refBedTypes);
  assert.equal(refBedTypes?.isLiveTable, false);
  assert.equal(refBedTypes?.storageTier, "blueprint");

  // Field schema test
  const nameField = getFieldSchema("room_types", "name");
  assert.ok(nameField?.uiLabel.includes("Name"));
  assert.equal(nameField?.required, true);
});

// ============================================================================
// 4. RESOURCE FIELDS DESCRIPTIVE PRIMARY LABELS
// ============================================================================

test("live schema labels and columns match the actual immutable migrations", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort()) db.exec(read("migrations/"+file));
    for(const table of listTableSchemas().filter((entry) => entry.tableName !== "icons")) {
      const rows=db.prepare("SELECT name,type,[notnull],pk FROM pragma_table_info(?)").all(table.tableName);
      assert.equal(table.isLiveTable,rows.length>0,table.tableName);
      if(rows.length) {
        assert.deepEqual(table.columns,rows.map(r=>r.name),table.tableName);
        for(const row of rows) {
          const field=getFieldSchema(table.tableName,String(row.name));
          assert.equal(field?.sqlType,row.type);
          assert.equal(field?.required,Boolean(row.notnull || row.pk));
        }
      }
    }
    assert.equal(getSectionTable("rates"),"rates");
    assert.equal(getSectionTable("rate-cards"),"rate_cards");
    assert.equal(getSectionTable("policies"),"content_items");
    assert.equal(getSectionTable("recovery"),"cart_abandonments");
  } finally {db.close();}
});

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
  const originalEventTarget = globalThis.EventTarget;
  globalThis.EventTarget = dom.window.EventTarget as any;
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
    export { AdminResourcePanel } from "../../admin-app/components/AdminResourcePanel.tsx";
    export { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from "../../admin-app/components/ui/form.tsx";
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
    const {
      CardSelect,
      HexColorField,
      HumanSelect,
      TableDefinitionHeader,
      AdminResourcePanel, Form, FormField, FormItem, FormLabel, FormControl,
    } = await import(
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

    // Type valid 3-digit shorthand without blur: immediately expands and updates parent state
    await act(async () => {
      fireEvent.change(hexInput, { target: { value: "#abc" } });
    });

    assert.equal(isHexValid, true, "Hex field reports valid status immediately on typing shorthand");
    assert.equal(hexValue, "#AABBCC", "Parent state immediately updated to canonical #AABBCC without waiting for blur");

    // On blur, input display value updates to canonical #AABBCC
    await act(async () => {
      fireEvent.blur(hexInput);
    });
    assert.equal(hexInput.getAttribute("value"), "#AABBCC", "Input value normalized on blur");

    unmountHex();

    const submitted: string[] = [];
    function ColorForm() {
      const [value,setValue] = React.useState("");
      return React.createElement(Form,{onSubmit:(e:any)=>{e.preventDefault();submitted.push(value);}},
        React.createElement(FormField,{name:"color"},React.createElement(FormItem,null,
          React.createElement(FormLabel,null,"Color"),
          React.createElement(FormControl,null,React.createElement(HexColorField,{required:true,value,onChange:setValue})))),
        React.createElement("button",{type:"submit"},"Submit color"));
    }
    const formRender = render(React.createElement(ColorForm));
    const input = screen.getByRole("textbox",{name:"Color"}) as HTMLInputElement;
    assert.equal(input.checkValidity(),false);
    await act(async()=>{input.form!.requestSubmit();});
    assert.deepEqual(submitted,[]);
    await act(async()=>{input.focus();fireEvent.change(input,{target:{value:"#zzzzzz"}});input.form!.requestSubmit();});
    assert.deepEqual(submitted,[]);
    await act(async()=>{fireEvent.change(input,{target:{value:"#abc"}});});
    assert.equal(input.checkValidity(),true);
    await act(async()=>{input.form!.requestSubmit();});
    assert.deepEqual(submitted,["#AABBCC"]);
    formRender.unmount();

    // ------------------------------------------------------------------------
    // C. HumanSelect Disables Unresolvable Options
    // ------------------------------------------------------------------------
    const testStore = createScopedReferenceStore("urban-cowboy", [
      { domain: "locations", tenant_id: "urban-cowboy", id: "verified-loc", name: "Urban Cowboy Catskills" },
    ]);

    const { unmount: unmountHumanSelect } = render(
      React.createElement(HumanSelect, {
        value: "verified-loc",
        domain: "locations",
        options: ["verified-loc", {value:"unresolved-loc",label:"Forged label"}],
        store: testStore,
        tenantId: "urban-cowboy",
        placeholder: "",
      }),
    );

    const selectEl = screen.getByRole("combobox");
    const optionEls = selectEl.querySelectorAll("option");
    assert.equal(optionEls.length, 2);
    // First option (verified) is enabled
    assert.equal(optionEls[0].disabled, false);
    assert.equal(optionEls[0].textContent, "Urban Cowboy Catskills");

    // Second option (unresolved) is disabled and labelled Name unavailable
    assert.equal(optionEls[1].disabled, true, "Unresolvable option must be disabled for new selection");
    assert.ok(optionEls[1].textContent?.includes(NAME_UNAVAILABLE_LABEL));
    unmountHumanSelect();

    // ------------------------------------------------------------------------
    // D. CardSelect Disables Unresolvable Cards Even If Preselected
    // ------------------------------------------------------------------------
    let cardChangedValue = "unresolved-card";
    const { unmount: unmountUnresolvedCard } = render(
      React.createElement(CardSelect, {
        value: "unresolved-card",
        domain: "locations",
        options: ["verified-loc", "unresolved-card"],
        store: testStore,
        tenantId: "urban-cowboy",
        onChange: (val: string) => {
          cardChangedValue = val;
        },
      }),
    );

    const cardRadios = screen.getAllByRole("radio");
    assert.equal(cardRadios.length, 2);
    // Unresolved card is disabled
    assert.equal(cardRadios[1].getAttribute("aria-disabled"), "true");
    // Attempting to click unresolved card does not fire change
    await act(async () => {
      fireEvent.click(cardRadios[1]);
    });
    assert.equal(cardChangedValue, "unresolved-card", "Unresolved card click is blocked");
    unmountUnresolvedCard();

    // ------------------------------------------------------------------------
    // E. TableDefinitionHeader with D1 Live Badge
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

    // ------------------------------------------------------------------------
    // F. AdminResourcePanel Read-Only Inspection Dialog & Field Retention
    // ------------------------------------------------------------------------
    const mockRecoveryApi = {
      get: async () => ({
        items: [
          {
            id: "cart-recovery-1",
            cart_id: "cart-abc-123",
            status: "open",
            created_at: "2026-12-01T12:00:00Z",
          },
        ],
      }),
      post: async () => ({}),
      put: async () => ({}),
      patch: async () => ({}),
      delete: async () => ({}),
    };

    const { unmount: unmountAdminPanel } = render(
      React.createElement(AdminResourcePanel, {
        api: mockRecoveryApi as any,
        section: "recovery",
      }),
    );

    // Wait for resource to load
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // 1. TableDefinitionHeader maps recovery to cart_abandonments
    const tableHeader = screen.getByRole("region", { name: /Table definition for cart_abandonments/i });
    assert.ok(tableHeader, "Recovery section maps to cart_abandonments table definition");

    // 2. All fields including cart_id are retained (fields.slice(1) bug fixed)
    assert.ok(screen.getByText("Cart:"), "Cart field retained in list view");
    assert.ok(screen.getByText("cart-abc-123"), "Cart ID value displayed");

    // 3. Inspect opens dialog
    const inspectBtn = screen.getByRole("button", { name: /^Inspect$/i });
    await act(async () => {
      fireEvent.click(inspectBtn);
    });

    const dialog = screen.getByRole("dialog");
    assert.ok(dialog, "Inspect dialog opened");

    // 4. Dialog is read-only and truthful: contains Close, NO Save Changes
    const closeBtns = screen.getAllByRole("button", { name: /^Close$/i });
    assert.ok(closeBtns.length >= 1, "Close button present in inspect dialog");
    const saveBtn = screen.queryByRole("button", { name: /Save Changes/i });
    assert.equal(saveBtn, null, "No simulated Save Changes button in inspect dialog");

    // 5. Close dialog
    await act(async () => {
      fireEvent.click(closeBtns[0]);
    });

    unmountAdminPanel();
  } finally {
    globalThis.EventTarget = originalEventTarget;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("reference audit counts each property assignment independently", () => {
  const store = createScopedReferenceStore("urban-cowboy", [
    { domain: "locations", tenant_id: "urban-cowboy", id: "loc-1", name: "Catskills" },
  ]);
  const audit = auditUnresolvedReferences(
    [{ id: "extra-1", locationIds: ["loc-1", "missing"] }, { id: "extra-2", locationIds: [] }],
    [{ fieldName: "locationIds", domain: "locations" }],
    { store, tenantId: "urban-cowboy" },
  );
  assert.equal(audit.totalReferences, 2);
  assert.equal(audit.resolvedCount, 1);
  assert.equal(audit.unresolvedCount, 1);
  assert.equal(audit.unresolvedItems[0].foreignKey, "missing");
});
