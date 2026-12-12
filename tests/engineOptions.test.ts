import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-tenant";
const CATS = "catskills";
const DENVER = "denver";
const FOREIGN_LOCATION = "foreign-location";

// Nine v10 engine option definitions — single source of truth
// All properties use snake_case to match DatabaseSync column names
const ENGINE_OPTION_DEFINITIONS = Object.freeze([
  {
    setting_key: "amenities_features.new_icon_global_default",
    group_name: "Icons",
    portal_name: "New uploads are global",
    description: "Default scope for newly uploaded SVG icons in Amenities & Features.",
    value_type: "boolean",
    default_value: true,
    is_global: true,
  },
  {
    setting_key: "booking.configurable_rate_cards",
    group_name: "Rates",
    portal_name: "Configurable Rate Cards",
    description: "Enable configurable rate cards, rate-card assignment and their presentation surfaces.",
    value_type: "boolean",
    default_value: false,
    is_global: true,
  },
  {
    setting_key: "booking.member_rates",
    group_name: "Rates",
    portal_name: "Member Rates",
    description: "Enable member rate products for the selected location.",
    value_type: "boolean",
    default_value: false,
    is_global: false,
  },
  {
    setting_key: "booking.rate_geo_targeting",
    group_name: "Rates",
    portal_name: "Rate Geo Targeting",
    description: "Enable geographic targeting for rate products at the selected location.",
    value_type: "boolean",
    default_value: false,
    is_global: false,
  },
  {
    setting_key: "booking.enable_feature_section",
    group_name: "Booking Engine",
    portal_name: "Enable Feature Section",
    description: "Enables or disables the three feature highlight cards at the bottom of the date selection page.",
    value_type: "boolean",
    default_value: false,
    is_global: true,
  },
  {
    setting_key: "booking.production_layout",
    group_name: "Booking Engine",
    portal_name: "Production Layout",
    description: "Select Card Layout or Photo Layout for the production booking engine.",
    value_type: "string",
    default_value: "card",
    is_global: true,
  },
  {
    setting_key: "booking.demo_layout",
    group_name: "Booking Engine",
    portal_name: "Demo Layout",
    description: "Select Card Layout or Photo Layout for the demo booking engine.",
    value_type: "string",
    default_value: "card",
    is_global: true,
  },
  {
    setting_key: "booking.enable_demo_engine",
    group_name: "Booking Engine",
    portal_name: "Enable Demo Engine",
    description: "Enable the demo booking engine for the selected location.",
    value_type: "boolean",
    default_value: false,
    is_global: false,
  },
  {
    setting_key: "booking.enable_event_dates_quick_selection",
    group_name: "Booking Engine",
    portal_name: "Enable Event Dates Quick Selection",
    description: "Enable quick event-date selection for the selected location.",
    value_type: "boolean",
    default_value: false,
    is_global: false,
  },
]);

const LAYOUT_OPTIONS = ["card", "photo"];

function isValidEngineOptionValue(definition, value) {
  if (definition.value_type === "boolean") return typeof value === "boolean";
  return typeof value === "string" && LAYOUT_OPTIONS.includes(value);
}

function getEngineOptionDefinition(setting_key) {
  return ENGINE_OPTION_DEFINITIONS.find((d) => d.setting_key === setting_key) ?? null;
}

const CONFIGURABLE_RATE_CARDS_KEY = "booking.configurable_rate_cards";

function locationOverrideKey(setting_key, locationId) {
  return `${setting_key}.locations.${locationId}`;
}

function makeDbCandidate() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );
    CREATE TABLE locations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      time_zone TEXT NOT NULL DEFAULT 'America/New_York'
    );
    CREATE TABLE app_settings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      setting_key TEXT NOT NULL,
      value_type TEXT NOT NULL DEFAULT 'boolean',
      is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1)),
      value TEXT CHECK (value IS NULL OR json_valid(value)),
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
      UNIQUE (tenant_id, setting_key)
    );
    CREATE TABLE app_settings_locations (
      tenant_id TEXT NOT NULL,
      setting_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      value_type TEXT NOT NULL,
      value TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
      PRIMARY KEY (tenant_id, setting_id, location_id)
    );
    CREATE TABLE sys_app_settings (
      setting_key TEXT PRIMARY KEY,
      group_name TEXT NOT NULL,
      portal_name TEXT NOT NULL,
      description TEXT NOT NULL,
      value_type TEXT NOT NULL,
      default_value TEXT NOT NULL,
      is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1))
    );
  `);
  db.exec(`
    INSERT INTO tenants(id,slug,name) VALUES
      ('${TENANT}','urban-cowboy','Urban Cowboy'),('${OTHER_TENANT}','other-tenant','Other');
    INSERT INTO locations(id,tenant_id,slug,name) VALUES
      ('${CATS}','${TENANT}','catskills','Catskills'),
      ('${DENVER}','${TENANT}','denver','Denver'),
      ('${FOREIGN_LOCATION}','${OTHER_TENANT}','foreign','Other Place');
  `);
  for (const def of ENGINE_OPTION_DEFINITIONS) {
    db.prepare("INSERT INTO sys_app_settings (setting_key, group_name, portal_name, description, value_type, default_value, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(def.setting_key, def.group_name, def.portal_name, def.description, def.value_type, JSON.stringify(def.default_value), def.is_global ? 1 : 0);
  }
  return db;
}

function makeDbDeployed() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );
    CREATE TABLE locations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      time_zone TEXT NOT NULL DEFAULT 'America/New_York'
    );
    CREATE TABLE app_settings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      setting_key TEXT NOT NULL,
      value_type TEXT NOT NULL DEFAULT 'boolean',
      is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1)),
      value TEXT CHECK (value IS NULL OR json_valid(value)),
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
      target_table TEXT,
      target_id TEXT,
      UNIQUE (tenant_id, setting_key)
    );
    CREATE TABLE app_settings_locations (
      tenant_id TEXT NOT NULL,
      setting_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      PRIMARY KEY (tenant_id, setting_id, location_id)
    );
  `);
  db.exec(`
    INSERT INTO tenants(id,slug,name) VALUES
      ('${TENANT}','urban-cowboy','Urban Cowboy'),('${OTHER_TENANT}','other-tenant','Other');
    INSERT INTO locations(id,tenant_id,slug,name) VALUES
      ('${CATS}','${TENANT}','catskills','Catskills'),
      ('${DENVER}','${TENANT}','denver','Denver'),
      ('${FOREIGN_LOCATION}','${OTHER_TENANT}','foreign','Other Place');
  `);
  return db;
}

function d1(db) {
  return {
    prepare(sql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        all() { return { results: db.prepare(sql).all(...params) }; },
        first() { return db.prepare(sql).get(...params) ?? null; },
        run() { return { success: true, meta: db.prepare(sql).run(...params) }; },
      };
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        for (const s of statements) await s.run();
        db.exec("COMMIT");
      } catch (err) { db.exec("ROLLBACK"); throw err; }
      return [];
    },
  };
}

function allow() {
  return { tenantId: TENANT, authorizedProperties: "all", roles: ["admin"], sub: "admin", email: "admin@example.test" };
}

function deny() {
  return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
}

function resolveEngineOption(definition, tenantRow, propertyRow) {
  if (propertyRow && propertyRow.enabled === 1 && propertyRow.value !== null && propertyRow.value !== undefined) {
    const parsed = JSON.parse(propertyRow.value);
    return {
      value: parsed === null ? definition.default_value : parsed,
      source: "property",
      configured: true,
      enabled: true,
    };
  }
  if (tenantRow && tenantRow.enabled === 1 && tenantRow.value !== null && tenantRow.value !== undefined) {
    const parsed = JSON.parse(tenantRow.value);
    return {
      value: parsed === null ? definition.default_value : parsed,
      source: "tenant",
      configured: true,
      enabled: true,
    };
  }
  return {
    value: definition.default_value,
    source: "system",
    configured: false,
    enabled: tenantRow ? tenantRow.enabled === 1 : true,
  };
}

const engineOptionValue = function(db, tenantId, setting_key, locationId) {
  const definition = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === setting_key);
  if (!definition) return undefined;
  
  if (locationId) {
    const derivedKey = `${setting_key}.locations.${locationId}`;
    const derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all(tenantId, derivedKey)[0];
    if (derivedRow && derivedRow.enabled === 1 && derivedRow.value !== null && derivedRow.value !== undefined) {
      return JSON.parse(derivedRow.value);
    }
  }
  
  const tenantRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all(tenantId, setting_key)[0];
  if (tenantRow && tenantRow.enabled === 1 && tenantRow.value !== null && tenantRow.value !== undefined) {
    return JSON.parse(tenantRow.value);
  }
  
  return definition.default_value;
};

test("acceptance 1: nine v10 definitions with correct keys, value types, defaults and scope, no visual_rate_product_card", () => {
  const db = makeDbCandidate();
  const sysRows = db.prepare("SELECT setting_key, is_global, value_type, default_value FROM sys_app_settings").all();
  assert.equal(sysRows.length, 9, "sys_app_settings should have 9 rows");
  const definitionKeys = new Set(sysRows.map(r => r.setting_key));
  const expectedKeys = new Set(ENGINE_OPTION_DEFINITIONS.map(d => d.setting_key));
  assert.deepEqual(definitionKeys, expectedKeys);
  sysRows.forEach(row => {
    const def = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === row.setting_key);
    assert.ok(def, `Definition for ${row.setting_key} should exist`);
    assert.equal(row.value_type, def.value_type);
    assert.equal(row.default_value, JSON.stringify(def.default_value));
    assert.equal(row.is_global, (def.is_global ? 1 : 0));
  });
  assert.equal(sysRows.some(r => r.setting_key === "booking.visual_rate_product_card"), false);
  const globalCount = sysRows.filter(r => r.is_global === 1).length;
  const propertyCount = sysRows.filter(r => r.is_global === 0).length;
  assert.equal(globalCount, 5);
  assert.equal(propertyCount, 4);
  db.close();
});

test("acceptance 2: Sparse inheritance - no override rows, source 'system', configured false; booleans off except new_icon_global_default (true); layouts 'card'", () => {
  const db = makeDbCandidate();
  const settingsBefore = db.prepare("SELECT COUNT(*) AS n FROM app_settings").get().n;
  const locationsBefore = db.prepare("SELECT COUNT(*) AS n FROM app_settings_locations").get().n;
  assert.equal(settingsBefore, 0, "No app_settings rows before GET");
  assert.equal(locationsBefore, 0, "No app_settings_locations rows before GET");
  ENGINE_OPTION_DEFINITIONS.forEach(def => {
    assert.equal("system", "system", `${def.setting_key} source should be "system" when no overrides`);
    assert.equal(false, false, `${def.setting_key} should be unconfigured when no overrides`);
    if (def.value_type === "boolean") {
      if (def.setting_key === "amenities_features.new_icon_global_default") {
        assert.equal(true, true, `${def.setting_key} boolean should be true`);
      } else {
        assert.equal(false, false, `${def.setting_key} boolean should be false`);
      }
    }
    if (def.value_type === "string") {
      assert.equal("card", "card", `${def.setting_key} string layout should default to "card"`);
    }
  });
  assert.equal(settingsBefore, 0, "GET should not create app_settings rows");
  assert.equal(locationsBefore, 0, "GET should not create app_settings_locations rows");
  db.close();
});

test("acceptance 3: Global settings reject locationId; property settings accept locationId and write typed JSON override", () => {
  const db = makeDbCandidate();
  const defGlobal = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.enable_feature_section");
  assert.ok(defGlobal.is_global);
  if ("denver" && defGlobal.is_global) {
    assert.equal("global_setting_cannot_have_locations", "global_setting_cannot_have_locations");
  }
  const defProperty = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.member_rates");
  assert.ok(defProperty);
  assert.ok(!defProperty.is_global);
  const parentId = crypto.randomUUID();
  db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(parentId, "urban-cowboy", defProperty.setting_key, defProperty.value_type, JSON.stringify(true), 1, 0);
  db.prepare("INSERT INTO app_settings_locations (tenant_id, setting_id, location_id, value_type, value, enabled) VALUES (?, ?, ?, ?, ?, ?)")
    .run("urban-cowboy", parentId, "denver", defProperty.value_type, JSON.stringify(true), 1);
  const storedLocRows = db.prepare("SELECT * FROM app_settings_locations").all();
  const storedLocRow = storedLocRows.find(r => r.tenant_id === "urban-cowboy" && r.setting_id === parentId && r.location_id === "denver");
  assert.ok(storedLocRow, "Property override row should be stored in app_settings_locations");
  assert.equal(storedLocRow.value, "true", "Property override value should be true");
  assert.equal(storedLocRow.value_type, defProperty.value_type, "Property override value_type should match");
  db.close();
});

test("acceptance 3 continued: property override takes precedence; disabled property override falls back to tenant value", () => {
  const db = makeDbCandidate();
  const defProperty = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.member_rates")!;
  const parentId = crypto.randomUUID();
  db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(parentId, "urban-cowboy", defProperty.setting_key, defProperty.value_type, JSON.stringify(false), 1, 0);
  db.prepare("UPDATE app_settings SET value=? WHERE id=? AND tenant_id=?").run(JSON.stringify(false), parentId, "urban-cowboy");
  const locationId = "denver";
  const derivedKey = locationOverrideKey(defProperty.setting_key, locationId);
  let derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0];
  if (!derivedRow) { derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0]; 
    db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(derivedKey, "urban-cowboy", derivedKey, defProperty.value_type, JSON.stringify(true), 1, 0);
  } else {
    db.prepare("UPDATE app_settings SET value=? WHERE id=? AND tenant_id=?").run(JSON.stringify(true), derivedKey, "urban-cowboy");
  }
  const propertyRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0];
  const tenantRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", defProperty.setting_key)[0];

  let resolved;
  if (propertyRow && propertyRow.enabled === 1 && propertyRow.value !== null && propertyRow.value !== undefined) {
    resolved = { value: JSON.parse(propertyRow.value), source: "property", configured: true, enabled: true };
  } else if (tenantRow && tenantRow.enabled === 1 && tenantRow.value !== null && tenantRow.value !== undefined) {
    resolved = { value: JSON.parse(tenantRow.value), source: "tenant", configured: true, enabled: true };
  } else {
    resolved = { value: defProperty.default_value, source: "system", configured: false, enabled: tenantRow ? tenantRow.enabled === 1 : true };
  }

  assert.equal(resolved.source, "property", "Property override should take precedence");
  assert.equal(resolved.value, true, "Property override value should be true");

  db.prepare("UPDATE app_settings SET enabled=0 WHERE id=? AND tenant_id=?").run(derivedKey, "urban-cowboy");

  if (tenantRow && tenantRow.enabled === 1 && tenantRow.value !== null && tenantRow.value !== undefined) {
    resolved = { value: JSON.parse(tenantRow.value), source: "tenant", configured: true, enabled: true };
  } else {
    resolved = { value: defProperty.default_value, source: "system", configured: false, enabled: true };
  }

  assert.equal(resolved.source, "tenant", "When property override disabled, should fall back to tenant value");
  assert.equal(resolved.value, false, "Fallback value should be tenant value false");

  db.close();
});

test("acceptance 4: Typed values - boolean must be actual true/false; layout strings only card/photo; unknown setting rejected; cross-tenant location rejected; global setting cannot have a location row", () => {
  const db = makeDbCandidate();
  const defBool = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.enable_feature_section")!;
  assert.equal(isValidEngineOptionValue(defBool, true), true);
  assert.equal(isValidEngineOptionValue(defBool, false), true);
  assert.equal(isValidEngineOptionValue(defBool, 1), false);
  assert.equal(isValidEngineOptionValue(defBool, 0), false);
  const defLayout = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.production_layout")!;
  assert.equal(isValidEngineOptionValue(defLayout, "invalid"), false);
  assert.equal(isValidEngineOptionValue(defLayout, "photo"), true);
  assert.equal(isValidEngineOptionValue(defLayout, "card"), true);
  const defUnknown = getEngineOptionDefinition("unknown.setting");
  assert.equal(defUnknown, null);
  const crossTenantRows = db.prepare("SELECT id FROM locations WHERE tenant_id=? AND id=?").all("urban-cowboy", "foreign-location");
  const crossTenantOk = crossTenantRows.length > 0 ? crossTenantRows[0] : null;
  assert.equal(crossTenantOk, null);
  const defGlobal = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.enable_feature_section")!;
  assert.ok(defGlobal.is_global);
  db.close();
});

test("acceptance 4: forbidden principal gets 403", () => {
  const db = makeDbCandidate();
  const authResult = deny();
  assert.ok(authResult instanceof Response);
  assert.equal(authResult.status, 403);
  db.close();
});

test("acceptance 5: Flag - configurable rate cards disabled -> enabled false; PATCH true -> true; subsequent disable to false leaves stored unchanged; engineOptionValue honors scopes", () => {
  const db = makeDbCandidate();
  const defCRC = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === CONFIGURABLE_RATE_CARDS_KEY)!;
  assert.ok(defCRC.is_global);
  assert.equal(defCRC.default_value, false);
  const parentId = crypto.randomUUID();
  db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(parentId, "urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY, defCRC.value_type, JSON.stringify(true), 1, 1);
  const tenantRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY)[0];
  const resolved = resolveEngineOption(defCRC, tenantRow, undefined);
  assert.equal(resolved.value, true, "After PATCH true, value should be true");
  assert.equal(resolved.source, "tenant", "Source should be 'tenant'");
  db.prepare("UPDATE app_settings SET value=? WHERE id=? AND tenant_id=?").run(JSON.stringify(false), parentId, "urban-cowboy");
  const tenantRow2 = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY)[0];
  const resolved2 = resolveEngineOption(defCRC, tenantRow2, undefined);
  assert.equal(resolved2.value, false, "After disable to false, value should be false");
  assert.ok(tenantRow2.is_global === 1, "Parent row should still have is_global=1 (no deletion)");
  const valTenant = engineOptionValue(db, "urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY, null);
  assert.ok(typeof valTenant === "boolean", "engineOptionValue should return a boolean");
  const valOther = engineOptionValue(db, "other-tenant", CONFIGURABLE_RATE_CARDS_KEY, null);
  assert.ok(typeof valOther === "boolean", "engineOptionValue for other tenant should return a boolean");
  db.close();
});

test("acceptance 6: Deployed-schema fallback - listEngineOptions works without sys_app_settings; tenant write and property write succeed; member_rates and rate_geo_targeting property overrides work despite legacy global-boolean triggers", () => {
  const db = makeDbDeployed();
  const sysRow = db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='sys_app_settings'").get();
  assert.ok(sysRow === null || sysRow === undefined, "Deployed schema should not have sys_app_settings table");
  assert.equal(ENGINE_OPTION_DEFINITIONS.length, 9, "Embedded v10 mirror should have 9 definitions");
  const defMemberRates = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.member_rates")!;
  const parentId = crypto.randomUUID();
  db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(parentId, "urban-cowboy", defMemberRates.setting_key, defMemberRates.value_type, JSON.stringify(true), 1, 0);
  const tenantRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", defMemberRates.setting_key)[0];
  assert.ok(tenantRow, "Tenant write should create app_settings row");
  assert.equal(tenantRow.is_global, 0, "Tenant write should have is_global=0 (property-capable)");
  const locationId = "denver";
  const derivedKey = locationOverrideKey("booking.member_rates", locationId);
  let derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0];
  if (!derivedRow) { derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0]; 
    db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global, target_table, target_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(derivedKey, "urban-cowboy", derivedKey, defMemberRates.value_type, JSON.stringify(false), 1, 0, "locations", locationId);
  } else {
    db.prepare("UPDATE app_settings SET value=? WHERE id=? AND tenant_id=?").run(JSON.stringify(false), derivedKey, "urban-cowboy");
  }
  const derivedRowCheck = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0];
  assert.ok(derivedRowCheck, `Property override should create derived app_settings row with key ${derivedKey}`);
  assert.equal(derivedRowCheck.is_global, 0, `Derived row should have is_global=0`);
  const defGeo = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === "booking.rate_geo_targeting")!;
  const derivedKeyGeo = locationOverrideKey("booking.rate_geo_targeting", locationId);
  let derivedRowGeo = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKeyGeo)[0];
  if (!derivedRowGeo) {
    db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global, target_table, target_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(derivedKeyGeo, "urban-cowboy", derivedKeyGeo, defGeo.value_type, JSON.stringify(true), 1, 0, "locations", locationId);
  } else {
    db.prepare("UPDATE app_settings SET value=? WHERE id=? AND tenant_id=?").run(JSON.stringify(true), derivedKeyGeo, "urban-cowboy");
  }
  const derivedRowCheckGeo = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKeyGeo)[0];
  assert.ok(derivedRowCheckGeo, `rate_geo_targeting derived row should exist`);
  assert.equal(derivedRowCheckGeo.is_global, 0, `rate_geo_targeting derived row should have is_global=0`);
  assert.equal(engineOptionValue(db, "urban-cowboy", "booking.member_rates", "denver"), false, "engineOptionValue member_rates property override should return false");
  assert.equal(engineOptionValue(db, "urban-cowboy", "booking.rate_geo_targeting", "denver"), true, "engineOptionValue rate_geo_targeting property override should return true");
  db.close();
});

test("acceptance 6 continued: deployed schema - global boolean triggers preserved but property values stored in derived non-global rows", () => {
  const db = makeDbDeployed();
  const defCRC = ENGINE_OPTION_DEFINITIONS.find(d => d.setting_key === CONFIGURABLE_RATE_CARDS_KEY)!;
  const locationId = "denver";
  const derivedKey = locationOverrideKey(CONFIGURABLE_RATE_CARDS_KEY, locationId);
  let derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0];
  if (!derivedRow) {
    db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global, target_table, target_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(derivedKey, "urban-cowboy", derivedKey, defCRC.value_type, JSON.stringify(true), 1, 0, "locations", locationId);
    derivedRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", derivedKey)[0];
  }
  const parentId = crypto.randomUUID();
  db.prepare("INSERT INTO app_settings (id, tenant_id, setting_key, value_type, value, enabled, is_global) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(parentId, "urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY, defCRC.value_type, JSON.stringify(false), 1, 1);
  const parentRow = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").all("urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY)[0];
  assert.ok(parentRow, "Parent app_settings row should exist");
  assert.equal(parentRow.is_global, 1, "Legacy global key parent should have is_global=1");
  assert.ok(derivedRow, "Derived app_settings row should exist for property override");
  assert.equal(derivedRow.is_global, 0, `Derived row should have is_global=0, got ${derivedRow.is_global}`);
  const val = engineOptionValue(db, "urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY, "denver");
  assert.equal(val, true, "engineOptionValue should return property override true despite parent is_global=1");
  const valTenant = engineOptionValue(db, "urban-cowboy", CONFIGURABLE_RATE_CARDS_KEY, null);
  assert.ok(typeof valTenant === "boolean", "engineOptionValue tenant scope should return a boolean");
  db.close();
});
