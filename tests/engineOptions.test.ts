import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  CONFIGURABLE_RATE_CARDS_KEY,
  ENGINE_OPTION_DEFINITIONS,
  locationOverrideKey,
} from "../src/shared/engine-options.ts";
import {
  engineOptionEnabled,
  engineOptionFlagsResponse,
  engineOptionState,
  engineOptionValue,
  listEngineOptions,
  rateCardsRouteDecision,
  rateCardsRuntimeState,
  saveEngineOption,
} from "../worker/engine-options.ts";
import { saveAppSetting } from "../worker/app-settings.ts";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const TENANT = "urban-cowboy";
const OTHER = "other-tenant";
const CATS = "catskills";
const DENVER = "denver";
const FOREIGN = "foreign-location";

type Db = any;

function seedTenants(db: Db, withTimeZone = false) {
  db.exec(`
    INSERT INTO tenants(id,slug,name) VALUES
      ('${TENANT}','urban-cowboy','Urban Cowboy'),('${OTHER}','other','Other');
    INSERT INTO locations(id,tenant_id,slug,name${withTimeZone ? ",time_zone" : ""}) VALUES
      ('${CATS}','${TENANT}','catskills','Catskills'${withTimeZone ? ",'America/New_York'" : ""}),
      ('${DENVER}','${TENANT}','denver','Denver'${withTimeZone ? ",'America/Denver'" : ""}),
      ('${FOREIGN}','${OTHER}','foreign','Other Place'${withTimeZone ? ",'UTC'" : ""});
  `);
}

function candidateDb(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(read("docs/generated/schema-coverage-20261202/m4-owner-feedback-v10/target-schema.sql"));
  seedTenants(db, true);
  for (const definition of ENGINE_OPTION_DEFINITIONS) {
    db.prepare(`INSERT INTO sys_app_settings
      (setting_key,group_name,portal_name,description,value_type,default_value,is_global)
      VALUES (?,?,?,?,?,?,?)`)
      .run(definition.settingKey, definition.groupName, definition.portalName, definition.description,
        definition.valueType, JSON.stringify(definition.defaultValue), definition.isGlobal ? 1 : 0);
  }
  return db;
}

function deployedDb(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const migration of [
    "0001_baseline.sql",
    "0002_rate_card_theme_fields.sql",
    "0003_rate_geo_targets.sql",
    "0004_policy_and_mews_collections.sql",
    "0005_boolean_constraints.sql",
    "0006_schema_field_coverage.sql",
  ]) db.exec(read(`migration-history/0001-0048/${migration}`));
  seedTenants(db);
  return db;
}

function d1(db: Db): any {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() { return { success: true, meta: db.prepare(sql).run(...params) }; },
      };
    },
    async batch(statements: any[]) {
      db.exec("BEGIN");
      try {
        for (const statement of statements) await statement.run();
        db.exec("COMMIT");
      } catch (error) { db.exec("ROLLBACK"); throw error; }
      return [];
    },
  };
}

const allow = async () => ({
  tenantId: TENANT, authorizedProperties: "all" as const, roles: ["admin"], sub: "admin", email: "admin@example.test",
} as any);
const deny = async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });

function ctx(db: Db, body?: unknown): any {
  const request = new Request("https://example.test/api/admin/engine-options", body === undefined
    ? undefined : { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { request, env: { DB: d1(db) } };
}

async function payload(db: Db): Promise<any> {
  const response = await listEngineOptions(ctx(db), allow);
  assert.equal(response.status, 200);
  return response.json();
}

function view(body: any, key: string): any {
  const found = body.definitions.find((definition: any) => definition.settingKey === key);
  assert.ok(found, `missing definition ${key}`);
  return found;
}

test("legacy definitions and event publication resolve with exact keys, types, defaults and scope", async () => {
  // Independent expectation: the checked-in v10 seed manifest, not the shared array.
  const manifest = JSON.parse(read("seeds/reference-data-manifest.json"));
  const seedEntry = manifest.reference_tables.find((entry: any) => entry.table === "sys_app_settings");
  const expected = new Map<string, any>(
    seedEntry.records.map((record: any) => [record.setting_key, record]),
  );
  assert.equal(expected.size, 9);
  expected.set("events.auto_publish", { value_type: "boolean", is_global: 1, default_value: "false" });
  const db = candidateDb();
  const body = await payload(db);
  assert.equal(body.definitions.length, 10);
  assert.deepEqual(
    body.definitions.map((definition: any) => definition.settingKey).sort(),
    [...expected.keys()].sort(),
  );
  for (const [settingKey, record] of expected) {
    const actual = view(body, settingKey);
    assert.equal(actual.valueType, record.value_type, settingKey);
    assert.equal(actual.isGlobal, record.is_global === 1, settingKey);
    assert.equal(actual.defaultValue, JSON.parse(record.default_value), settingKey);
    const contract = ENGINE_OPTION_DEFINITIONS.find((definition) => definition.settingKey === settingKey);
    assert.ok(contract, `contract missing ${settingKey}`);
    assert.equal(contract.defaultValue, JSON.parse(record.default_value), settingKey);
  }
  assert.equal(body.definitions.filter((definition: any) => definition.isGlobal).length, 6);
  assert.equal(body.definitions.filter((definition: any) => !definition.isGlobal).length, 4);
  assert.equal(body.definitions.some((definition: any) => definition.settingKey === "booking.visual_rate_product_card"), false);
  assert.equal(body.rateCardsEnabled, false);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("unconfigured options inherit sparsely: Off/unselected, system source, no rows written", async () => {
  const db = candidateDb();
  const body = await payload(db);
  for (const definition of ENGINE_OPTION_DEFINITIONS) {
    const actual = view(body, definition.settingKey);
    assert.equal(actual.tenant.source, "system");
    assert.equal(actual.tenant.configured, false);
    assert.equal(actual.tenant.value, definition.defaultValue);
  }
  for (const definition of ENGINE_OPTION_DEFINITIONS.filter((item) => !item.isGlobal)) {
    for (const locationId of [CATS, DENVER]) {
      const actual = view(body, definition.settingKey).properties[locationId];
      assert.equal(actual.source, "system");
      assert.equal(actual.configured, false);
      assert.equal(actual.value, definition.defaultValue);
    }
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings").get()?.n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings_locations").get()?.n, 0);
  db.close();
});

test("global settings accept tenant overrides but reject any location scope", async () => {
  const db = candidateDb();
  const saved = await saveEngineOption(ctx(db, {
    settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true,
  }), allow);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json() as any).source, "tenant");
  const body = await payload(db);
  assert.deepEqual(
    [view(body, CONFIGURABLE_RATE_CARDS_KEY).tenant.value, view(body, CONFIGURABLE_RATE_CARDS_KEY).tenant.source],
    [true, "tenant"],
  );
  assert.equal(body.rateCardsEnabled, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings_locations").get()?.n, 0);

  const rejected = await saveEngineOption(ctx(db, {
    settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true, locationId: CATS,
  }), allow);
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json() as any).error, "global_setting_cannot_have_locations");
  db.close();
});

test("property overrides require the non-global parent, take precedence and fall back when disabled", async () => {
  const db = candidateDb();
  const tenantWrite = await saveEngineOption(ctx(db, {
    settingKey: "booking.member_rates", value: false,
  }), allow);
  assert.equal(tenantWrite.status, 200);
  const propertyWrite = await saveEngineOption(ctx(db, {
    settingKey: "booking.member_rates", value: true, locationId: DENVER,
  }), allow);
  assert.equal(propertyWrite.status, 200);
  assert.equal((await propertyWrite.json() as any).source, "property");

  const parent = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").get(TENANT, "booking.member_rates") as any;
  assert.ok(parent);
  assert.equal(parent.is_global, 0);
  const override = db.prepare("SELECT * FROM app_settings_locations WHERE tenant_id=? AND setting_id=? AND location_id=?")
    .get(TENANT, parent.id, DENVER) as any;
  assert.equal(override.value, "true");
  assert.equal(override.value_type, "boolean");

  const body = await payload(db);
  assert.deepEqual(
    [view(body, "booking.member_rates").properties[DENVER].value, view(body, "booking.member_rates").properties[DENVER].source],
    [true, "property"],
  );
  assert.deepEqual(
    [view(body, "booking.member_rates").properties[CATS].value, view(body, "booking.member_rates").properties[CATS].source],
    [false, "tenant"],
  );

  db.prepare("UPDATE app_settings_locations SET enabled=0 WHERE tenant_id=? AND setting_id=? AND location_id=?")
    .run(TENANT, parent.id, DENVER);
  const afterDisable = await payload(db);
  assert.deepEqual(
    [view(afterDisable, "booking.member_rates").properties[DENVER].value, view(afterDisable, "booking.member_rates").properties[DENVER].source],
    [false, "tenant"],
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("typed JSON, unknown keys, foreign locations and authorization are enforced", async () => {
  const db = candidateDb();
  const cases: Array<[unknown, number, string]> = [
    [{ settingKey: "booking.enable_feature_section", value: 1 }, 400, "invalid_value_type"],
    [{ settingKey: "booking.enable_feature_section", value: "true" }, 400, "invalid_value_type"],
    [{ settingKey: "booking.production_layout", value: "invalid" }, 400, "invalid_value_type"],
    [{ settingKey: "booking.unknown_setting", value: true }, 400, "unknown_setting"],
    [{ settingKey: "booking.member_rates", value: true, locationId: FOREIGN }, 400, "invalid_location"],
  ];
  for (const [requestBody, status, error] of cases) {
    const response = await saveEngineOption(ctx(db, requestBody), allow);
    assert.equal(response.status, status, JSON.stringify(requestBody));
    assert.equal((await response.json() as any).error, error);
  }
  assert.equal((await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true }), deny)).status, 403);
  assert.equal((await listEngineOptions(ctx(db), deny)).status, 403);
  const layout = await saveEngineOption(ctx(db, { settingKey: "booking.demo_layout", value: "photo" }), allow);
  assert.equal(layout.status, 200);
  assert.equal(db.prepare("SELECT value FROM app_settings WHERE tenant_id=? AND setting_key=?")
    .get(TENANT, "booking.demo_layout")?.value, '"photo"');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings WHERE tenant_id=? AND setting_key=?")
    .get(TENANT, "booking.enable_feature_section")?.n, 0);
  db.close();
});

test("configurable rate cards flag gates runtime and disabling keeps stored data", async () => {
  const db = candidateDb();
  assert.equal(await engineOptionEnabled(d1(db), TENANT, CONFIGURABLE_RATE_CARDS_KEY), false);
  await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true }), allow);
  assert.equal(await engineOptionEnabled(d1(db), TENANT, CONFIGURABLE_RATE_CARDS_KEY), true);
  assert.equal(await engineOptionValue(d1(db), TENANT, CONFIGURABLE_RATE_CARDS_KEY), true);
  const before = db.prepare("SELECT COUNT(*) AS n FROM app_settings").get()?.n;
  await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: false }), allow);
  assert.equal(await engineOptionEnabled(d1(db), TENANT, CONFIGURABLE_RATE_CARDS_KEY), false);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings").get()?.n, before);
  assert.equal(await engineOptionEnabled(d1(db), OTHER, CONFIGURABLE_RATE_CARDS_KEY), false);
  db.close();
});

test("deployed eight-migration D1 falls back to embedded definitions and derived property rows", async () => {
  const db = deployedDb();
  assert.equal(db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='sys_app_settings'").get(), undefined);
  const listed = await payload(db);
  assert.equal(listed.definitions.length, 10);
  assert.equal(view(listed, "booking.member_rates").tenant.source, "system");

  const tenantWrite = await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true }), allow);
  assert.equal(tenantWrite.status, 200);
  const parent = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?")
    .get(TENANT, CONFIGURABLE_RATE_CARDS_KEY) as any;
  assert.equal(parent.is_global, 1, "legacy trigger pins configurable_rate_cards global");

  const propertyWrite = await saveEngineOption(ctx(db, {
    settingKey: "booking.member_rates", value: true, locationId: DENVER,
  }), allow);
  assert.equal(propertyWrite.status, 200);
  const derived = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?")
    .get(TENANT, locationOverrideKey("booking.member_rates", DENVER)) as any;
  assert.ok(derived);
  assert.equal(derived.is_global, 0);
  assert.equal(derived.target_table, "locations");
  assert.equal(derived.value, "true");

  const after = await payload(db);
  assert.equal(view(after, "booking.member_rates").properties[DENVER].value, true);
  assert.equal(view(after, "booking.member_rates").properties[DENVER].source, "property");
  assert.equal(await engineOptionEnabled(d1(db), TENANT, CONFIGURABLE_RATE_CARDS_KEY), true);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("disabled tenant setting gates properties and a property save preserves parent state", async () => {
  const db = candidateDb();
  db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,value_type,value,enabled,is_global)
    VALUES ('disabled-parent',?1,'booking.member_rates','boolean','true',0,0)`).run(TENANT);
  const saved = await saveEngineOption(ctx(db, {
    settingKey: "booking.member_rates", value: true, locationId: DENVER,
  }), allow);
  assert.equal(saved.status, 200);
  const parent = db.prepare("SELECT value,enabled FROM app_settings WHERE id='disabled-parent'").get() as any;
  assert.equal(parent.enabled, 0, "property save must not re-enable the tenant setting");
  assert.equal(parent.value, "true", "property save must not rewrite the tenant value");
  const body = await payload(db);
  const memberRates = view(body, "booking.member_rates");
  assert.equal(memberRates.tenant.enabled, false);
  assert.equal(memberRates.properties[DENVER].source, "system");
  assert.equal(memberRates.properties[DENVER].enabled, false);
  assert.equal(await engineOptionEnabled(d1(db), TENANT, "booking.member_rates", DENVER), false);
  db.close();
});

test("deployed assignment-only rows do not mask derived property values", async () => {
  const db = deployedDb();
  const saved = await saveEngineOption(ctx(db, {
    settingKey: "booking.enable_demo_engine", value: true, locationId: DENVER,
  }), allow);
  assert.equal(saved.status, 200);
  assert.ok(db.prepare("SELECT 1 FROM app_settings_locations WHERE tenant_id=? AND location_id=?").get(TENANT, DENVER));
  const body = await payload(db);
  assert.equal(view(body, "booking.enable_demo_engine").properties[DENVER].value, true);
  assert.equal(view(body, "booking.enable_demo_engine").properties[DENVER].source, "property");
  assert.equal(await engineOptionValue(d1(db), TENANT, "booking.enable_demo_engine", DENVER), true);
  db.close();
});

test("viewer-safe flags endpoint and rate-cards runtime honor unconfigured, on and off", async () => {
  const db = candidateDb();
  const env: any = { TENANT_ID: TENANT, DB: d1(db) };

  const unconfiguredFlags = await engineOptionFlagsResponse(env);
  assert.deepEqual(await unconfiguredFlags.json(), {
    rateCardsEnabled: false, rateCardsConfigured: false, rateCardsState: "unconfigured",
  });
  assert.equal(await rateCardsRuntimeState(env.DB, TENANT), "unconfigured");
  assert.deepEqual(rateCardsRouteDecision("unconfigured"), { serveCards: true, cacheControl: undefined }, "unconfigured keeps legacy caching");

  await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true }), allow);
  const on = await engineOptionFlagsResponse(env);
  assert.deepEqual(await on.json(), {
    rateCardsEnabled: true, rateCardsConfigured: true, rateCardsState: "enabled",
  });
  assert.deepEqual(rateCardsRouteDecision("enabled"), { serveCards: true, cacheControl: "no-store" });

  await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: false }), allow);
  const off = await engineOptionFlagsResponse(env);
  assert.deepEqual(await off.json(), {
    rateCardsEnabled: false, rateCardsConfigured: true, rateCardsState: "disabled",
  });
  assert.equal(await rateCardsRuntimeState(env.DB, TENANT), "disabled");
  assert.deepEqual(rateCardsRouteDecision("disabled"), { serveCards: false });

  const unavailable = await engineOptionFlagsResponse({ TENANT_ID: TENANT, DB: undefined } as any);
  assert.deepEqual(await unavailable.json(), {
    rateCardsEnabled: false, rateCardsConfigured: false, rateCardsState: "unconfigured",
  });
  db.close();
});

test("disabling the flag preserves stored rate-card records", async () => {
  const db = deployedDb();
  db.exec("INSERT INTO rates(id,tenant_id,name) VALUES ('rate-a','urban-cowboy','Rate A')");
  db.exec("INSERT INTO rate_card_configuration(tenant_id,rate_id) VALUES ('urban-cowboy','rate-a')");
  const before = db.prepare("SELECT COUNT(*) AS n FROM rate_card_configuration").get()?.n;
  await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: true }), allow);
  await saveEngineOption(ctx(db, { settingKey: CONFIGURABLE_RATE_CARDS_KEY, value: false }), allow);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rate_card_configuration").get()?.n, before);
  db.close();
});

test("existing disabled configurable-rate-cards row selects disabled runtime", async () => {
  const db = deployedDb();
  // Migration 0003 seeds this row; disable it while retaining its true value.
  db.prepare("UPDATE app_settings SET value='true', enabled=0 WHERE tenant_id=?1 AND setting_key='booking.configurable_rate_cards'")
    .run(TENANT);
  const state = await engineOptionState(d1(db), TENANT, CONFIGURABLE_RATE_CARDS_KEY);
  assert.equal(state.rowPresent, true, "an existing row is not the same as no row");
  assert.equal(state.enabled, false);
  assert.equal(await rateCardsRuntimeState(d1(db), TENANT), "disabled");
  assert.deepEqual(rateCardsRouteDecision("disabled"), { serveCards: false });
  const flags = await engineOptionFlagsResponse({ TENANT_ID: TENANT, DB: d1(db) } as any);
  assert.deepEqual(await flags.json(), {
    rateCardsEnabled: false, rateCardsConfigured: true, rateCardsState: "disabled",
  });
  db.close();
});

test("generic settings registry cannot rewrite typed engine-option rows", async () => {
  const db = candidateDb();
  const body = {
    settingKey: CONFIGURABLE_RATE_CARDS_KEY, groupName: "Rates", portalName: "Configurable Rate Cards",
    description: null, valueType: "boolean", defaultValue: false, value: true,
    enabled: true, isGlobal: true, targetTable: null, targetId: null, locationIds: [],
  };
  const request = new Request("https://example.test/api/admin/app-settings", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await saveAppSetting({ request, env: { DB: d1(db) } } as any, null, allow);
  assert.equal(result.status, 400);
  assert.equal((await result.json() as any).error, "typed_engine_option_write_via_registry_forbidden");
  db.close();
});
