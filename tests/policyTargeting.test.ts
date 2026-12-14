// COW-157: policy definitions/availability/assignments and rate geo targeting.
// Run with: node --test tests/policyTargeting.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { Principal } from "../worker/auth.ts";
import type { PoliciesAdminCtx } from "../worker/policies-admin.ts";
import {
  createAdminPolicy,
  createPolicyAssignment,
  deleteAdminPolicy,
  deletePolicyAssignment,
  getAdminPolicy,
  getPolicyLookups,
  getRateGeoTargeting,
  getTargetPolicyAssignments,
  listAdminPolicies,
  replaceTargetPolicyAssignments,
  setPolicyAvailability,
  updateAdminPolicy,
  updatePolicyAssignment,
  updateRateGeoTargeting,
} from "../worker/policies-admin.ts";
import {
  rateRegionEligible,
  validateGeoRule,
  validatePolicyAssignment,
  validatePolicyDefinition,
  validateWindow,
} from "../src/shared/policy-targeting.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER = "other-tenant";
const CATS = "catskills";
const DENVER = "denver";
const MIGRATION = "migrations/0014_policy_and_geo_targeting.sql";

function allMigrations(): string[] {
  return readdirSync(new URL("../migrations/", import.meta.url))
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

function apply(db: DatabaseSync, file: string) {
  const sql = read(`migrations/${file}`);
  if (file === "0014_policy_and_geo_targeting.sql") {
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } else {
    db.exec(sql);
  }
}

function migratedDb(upTo = "0014_policy_and_geo_targeting.sql"): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of allMigrations()) {
    if (file > upTo) break;
    apply(db, file);
  }
  return db;
}

function seedScope(db: DatabaseSync, tenant = TENANT, location = CATS) {
  db.prepare("INSERT INTO tenants(id,slug,name) VALUES(?1,?1,?1)").run(tenant);
  db.prepare("INSERT INTO locations(id,tenant_id,slug,name) VALUES(?1,?2,?1,?1)").run(location, tenant);
}

function seedCatalog(db: DatabaseSync) {
  db.exec(`
    INSERT INTO locations (id, tenant_id, slug, name) VALUES ('${DENVER}', '${TENANT}', 'denver', 'Denver');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name)
      VALUES ('room-a', '${TENANT}', '${CATS}', 'mews-a', 'Room A'),
             ('room-b', '${TENANT}', '${DENVER}', 'mews-b', 'Room B');
    INSERT INTO rates (id, tenant_id, location_id, name)
      VALUES ('rate-a', '${TENANT}', '${CATS}', 'Rate A'),
             ('rate-b', '${TENANT}', '${DENVER}', 'Rate B');
    INSERT INTO policies (id, tenant_id, type_id, name, slug)
      VALUES ('policy-room', '${TENANT}', 'room_type', 'Room Policy', 'room_policy'),
             ('policy-rate', '${TENANT}', 'rate', 'Rate Policy', 'rate_policy'),
             ('policy-rate-2', '${TENANT}', 'rate', 'Rate Policy 2', 'rate_policy_2'),
             ('policy-prop', '${TENANT}', 'property', 'Property Policy', 'property_policy');
  `);
}

function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() { return { success: true, meta: db.prepare(sql).run(...params) }; },
      };
    },
    async batch(statements: any[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const principal = (properties: "all" | string[] = "all", tenant = TENANT): Principal => ({
  sub: "test-admin",
  tenantId: tenant,
  email: "admin@urbancowboy.test",
  groups: [],
  roles: ["viewer", "admin"],
  authorizedProperties: properties,
});

const authorize = (properties: "all" | string[] = "all", tenant = TENANT) => async () => principal(properties, tenant);

function makeCtx(
  db: DatabaseSync,
  body?: unknown,
  path = "https://dashboard.example.test/api/admin/policies",
  method?: string,
): PoliciesAdminCtx {
  const request = new Request(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { request, env: { DB: d1(db) } as any };
}

async function call<T = any>(
  promise: Promise<Response>,
): Promise<{ status: number; body: T }> {
  const response = await promise;
  const body = await response.json().catch(() => null) as T;
  return { status: response.status, body };
}

// ============================================================================
// Shared contract
// ============================================================================

test("assignment validation rejects wrong target type, incomplete windows and inverted date/times", () => {
  assert.deepEqual(validatePolicyAssignment("room_type", { targetType: "room_type", targetId: "room-a" }), []);
  const mismatch = validatePolicyAssignment("room_type", { targetType: "rate", targetId: "rate-a" });
  assert.ok(mismatch.some((issue) => issue.code === "target_type_mismatch"));
  const noTarget = validatePolicyAssignment("rate", { targetType: "rate" });
  assert.ok(noTarget.some((issue) => issue.code === "target_required"));
  const globalWithTarget = validatePolicyAssignment("rate", { targetType: "global", targetId: "rate-a" });
  assert.ok(globalWithTarget.some((issue) => issue.code === "target_not_allowed"));

  assert.ok(validateWindow("2027-02-01", null, "2027-01-01", null, "booking")
    .some((issue) => issue.code === "inverted_window"));
  assert.ok(validateWindow("2027-01-01", "18:00", "2027-01-01", "09:00", "stay")
    .some((issue) => issue.code === "inverted_window"), "same-day time order is compared");
  assert.ok(validateWindow(null, "09:00", null, null, "booking")
    .some((issue) => issue.code === "time_without_date"));
  assert.ok(validateWindow("2027-02-30", null, null, null, "booking")
    .some((issue) => issue.code === "invalid_date"));
  assert.deepEqual(validateWindow("2027-01-01", "09:00", "2027-01-02", "08:00", "booking"), []);
});

test("definition validation keeps cancellation windows rate-only and paired", () => {
  assert.deepEqual(validatePolicyDefinition({ typeId: "rate", name: "Rate" }), []);
  assert.ok(validatePolicyDefinition({ typeId: "room_type", name: "Room", cancellationPenaltyWindow: 2 })
    .some((issue) => issue.code === "cancellation_rate_only"));
  assert.ok(validatePolicyDefinition({ typeId: "rate", name: "Rate", cancellationPenaltyWindow: 2 })
    .some((issue) => issue.code === "incomplete_window_unit"));
  assert.ok(validatePolicyDefinition({ typeId: "rate", name: "Rate", slug: "Bad Slug" })
    .some((issue) => issue.code === "invalid_slug"));
  assert.ok(validatePolicyDefinition({ typeId: "bogus" as any, name: "" })
    .some((issue) => issue.code === "invalid_policy_type"));
});

test("geo validation keeps regions on selected mode and rejects unknown or duplicate regions", () => {
  assert.deepEqual(validateGeoRule({ mode: "exclude_us" }), []);
  assert.ok(validateGeoRule({ mode: "exclude_us", regionIds: ["europe"] })
    .some((issue) => issue.code === "regions_require_selected_mode"));
  assert.ok(validateGeoRule({ mode: "international_selected", regionIds: ["mars"] })
    .some((issue) => issue.code === "invalid_region"));
  assert.ok(validateGeoRule({ mode: "international_selected", regionIds: ["europe", "europe"] })
    .some((issue) => issue.code === "duplicate_region"));
});

test("mode eligibility is stable for every preserved mode", () => {
  assert.equal(rateRegionEligible("none", "united_states"), true);
  assert.equal(rateRegionEligible("exclude_us", "united_states"), false);
  assert.equal(rateRegionEligible("exclude_us", "canada"), true);
  assert.equal(rateRegionEligible("exclude_north_america", "canada"), false);
  assert.equal(rateRegionEligible("exclude_north_america", "europe"), true);
  assert.equal(rateRegionEligible("international_selected", "europe", ["europe"]), true);
  assert.equal(rateRegionEligible("international_selected", "asia", ["europe"]), false);
});

// ============================================================================
// Migration 0014: data parity
// ============================================================================

function seedLegacyPolicyData(db: DatabaseSync) {
  seedScope(db);
  db.exec(`
    INSERT INTO locations (id, tenant_id, slug, name) VALUES ('loc-2', '${TENANT}', 'loc-2', 'Location 2');
    INSERT INTO rates (id, tenant_id, location_id, name) VALUES ('rate-a', '${TENANT}', '${CATS}', 'Rate A'), ('rate-b', '${TENANT}', 'loc-2', 'Rate B');
    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name)
      VALUES ('room-a', '${TENANT}', '${CATS}', 'mrt-a', 'Room A');
    INSERT INTO icons (id, tenant_id, name, slug, svg_content, svg_hash, normalized_svg_hash)
      VALUES ('icon-a', '${TENANT}', 'Icon', 'icon', '<svg/>', 'h', 'nh');
    INSERT INTO policies (id, tenant_id, type_id, name, active, icon_id) VALUES
      ('policy-rate', '${TENANT}', 'rate', 'Rate Policy', 1, 'icon-a'),
      ('policy-room', '${TENANT}', 'room_type', 'Room Policy', 1, NULL),
      ('policy-prop', '${TENANT}', 'property', 'Property Policy', 1, NULL);
    INSERT INTO policies
      (id, tenant_id, type_id, name, active, target_table, target_id, policy_id, display_order,
       override_priority, enabled, is_global, member_only, booking_start_date, booking_end_date)
      VALUES
      ('policy-rate-a', '${TENANT}', 'rate', 'Rate Policy', 1, 'rates', 'rate-a', 'policy-rate', 2, 5, 1, 0, 1, '2026-02-01', '2026-03-01'),
      ('policy-rate-b', '${TENANT}', 'rate', 'Rate Policy', 1, 'rates', 'rate-b', 'policy-rate', 1, 3, 0, 0, 0, NULL, NULL);
    UPDATE policies SET target_table='locations', target_id='${CATS}', display_order=4 WHERE id='policy-prop';
    INSERT INTO room_type_policies (tenant_id, room_type_id, policy_id, policy_type, display_order)
      VALUES ('${TENANT}', 'room-a', 'policy-room', 'room_type', 7);
    INSERT INTO location_policies (tenant_id, location_id, policy_id, policy_type, display_order)
      VALUES ('${TENANT}', 'loc-2', 'policy-prop', 'property', 8);
    INSERT INTO content_items (id, tenant_id, location_id, kind, slug) VALUES ('item-a', '${TENANT}', '${CATS}', 'policy', 'rate-policy');
    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, policy_definition_id)
      VALUES ('${TENANT}', 'item-a', 'policy', 'policy-rate-a');
    INSERT INTO app_settings
      (id, tenant_id, setting_key, portal_name, value_type, default_value, value, enabled, is_global, target_table, target_id)
      VALUES
      ('geo-a', '${TENANT}', 'booking.rate_geo_targeting.rate.rate-a', 'Rule', 'json', '{"mode":"none","regions":[]}',
        '{"mode":"international_selected","regions":["europe","canada"]}', 1, 1, 'rates', 'rate-a'),
      ('geo-b', '${TENANT}', 'booking.rate_geo_targeting.rate.rate-b', 'Rule', 'json', '{"mode":"none","regions":[]}',
        '{"mode":"exclude_us","regions":[]}', 1, 1, 'rates', 'rate-b'),
      ('geo-missing', '${TENANT}', 'booking.rate_geo_targeting.rate.missing', 'Rule', 'json', '{"mode":"none","regions":[]}',
        '{"mode":"none","regions":[]}', 1, 1, 'rates', 'missing');
  `);
}

test("0014 preserves every policy target, window and editorial link", () => {
  const db = migratedDb("0013_room_match_configuration.sql");
  seedLegacyPolicyData(db);
  apply(db, "0014_policy_and_geo_targeting.sql");

  const assignments = db.prepare(
    `SELECT policy_id, policy_type_id, location_id, room_type_id, rate_id, is_global, enabled,
       member_only, display_order, override_priority, booking_start_date, booking_end_date
     FROM policy_assignments ORDER BY policy_id, COALESCE(location_id, room_type_id, rate_id)`).all() as any[];
  assert.deepEqual(assignments.map((row) => ({ ...row })), [
    { policy_id: "policy-prop", policy_type_id: "property", location_id: CATS, room_type_id: null, rate_id: null, is_global: 0, enabled: 1, member_only: 0, display_order: 4, override_priority: 0, booking_start_date: null, booking_end_date: null },
    { policy_id: "policy-prop", policy_type_id: "property", location_id: "loc-2", room_type_id: null, rate_id: null, is_global: 0, enabled: 1, member_only: 0, display_order: 8, override_priority: 0, booking_start_date: null, booking_end_date: null },
    { policy_id: "policy-rate", policy_type_id: "rate", location_id: null, room_type_id: null, rate_id: "rate-a", is_global: 0, enabled: 1, member_only: 1, display_order: 2, override_priority: 5, booking_start_date: "2026-02-01", booking_end_date: "2026-03-01" },
    { policy_id: "policy-rate", policy_type_id: "rate", location_id: null, room_type_id: null, rate_id: "rate-b", is_global: 0, enabled: 0, member_only: 0, display_order: 1, override_priority: 3, booking_start_date: null, booking_end_date: null },
    { policy_id: "policy-room", policy_type_id: "room_type", location_id: null, room_type_id: "room-a", rate_id: null, is_global: 0, enabled: 1, member_only: 0, display_order: 7, override_priority: 0, booking_start_date: null, booking_end_date: null },
  ]);
  assert.deepEqual(
    { ...db.prepare("SELECT policy_definition_id FROM editorial_entity_links WHERE content_item_id='item-a'").get() },
    { policy_definition_id: "policy-rate" },
  );
  assert.equal(db.prepare("SELECT count(*) AS n FROM policies").get()!.n, 3, "assignment copies are not definitions");
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM icon_links WHERE target_table='policies' AND target_id='policy-rate'").get()!.n,
    1,
    "icon links are re-derived for the surviving definition",
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("0014 preserves rate geo modes and regions and retires per-rate settings", () => {
  const db = migratedDb("0013_room_match_configuration.sql");
  seedLegacyPolicyData(db);
  apply(db, "0014_policy_and_geo_targeting.sql");

  assert.deepEqual(
    (db.prepare("SELECT rate_id, mode FROM ref_geo_rules ORDER BY rate_id").all() as any[]).map((row) => ({ ...row })),
    [{ rate_id: "rate-a", mode: "international_selected" }, { rate_id: "rate-b", mode: "exclude_us" }],
  );
  assert.deepEqual(
    (db.prepare("SELECT rate_id, region_id FROM ref_geo_rule_regions ORDER BY rate_id, region_id").all() as any[]).map((row) => ({ ...row })),
    [{ rate_id: "rate-a", region_id: "canada" }, { rate_id: "rate-a", region_id: "europe" }],
  );
  assert.equal(db.prepare("SELECT count(*) AS n FROM app_settings WHERE setting_key LIKE 'booking.rate_geo_targeting.rate.%'").get()!.n, 0);
  assert.equal(db.prepare("SELECT is_global FROM app_settings WHERE setting_key='booking.rate_geo_targeting'").get()!.is_global, 0);
  assert.deepEqual(
    (db.prepare("SELECT setting_id, disposition FROM rate_geo_rule_lineage ORDER BY setting_id").all() as any[]).map((row) => ({ ...row })),
    [{ setting_id: "geo-a", disposition: "migrated" }, { setting_id: "geo-b", disposition: "migrated" }, { setting_id: "geo-missing", disposition: "orphaned" }],
  );
  for (const table of ["rate_geo_targets", "policy_types", "policy_timeline", "location_policies", "room_type_policies"]) {
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name=?").get(table)!.n, 0, table);
  }
  db.close();
});

test("0014 aborts on conflicting duplicate assignments instead of choosing silently", () => {
  const db = migratedDb("0013_room_match_configuration.sql");
  seedLegacyPolicyData(db);
  db.exec(`
    INSERT INTO policies (id, tenant_id, type_id, name, active, target_table, target_id, policy_id, display_order)
      VALUES ('policy-room-copy', '${TENANT}', 'room_type', 'Room Policy', 1, 'room_types', 'room-a', 'policy-room', 3);
  `);
  assert.throws(() => apply(db, "0014_policy_and_geo_targeting.sql"), /constraint failed/);
  db.close();
});

test("0014 keeps Rate Geo Targeting a typed Boolean but allows property scope", () => {
  const db = migratedDb();
  seedScope(db);
  assert.doesNotThrow(() => db.exec("UPDATE app_settings SET is_global=0 WHERE setting_key='booking.rate_geo_targeting'"));
  assert.throws(
    () => db.exec("UPDATE app_settings SET is_global=1 WHERE setting_key='booking.rate_geo_targeting'"),
    /rate_geo_targeting_boolean_required/,
  );
  assert.throws(
    () => db.exec("UPDATE app_settings SET value='1' WHERE setting_key='booking.rate_geo_targeting'"),
    /rate_geo_targeting_boolean_required/,
  );
  assert.throws(
    () => db.exec("UPDATE app_settings SET is_global=0 WHERE setting_key='booking.configurable_rate_cards'"),
    /rate_card_global_boolean_required/,
  );
  db.close();
});

// ============================================================================
// Database guards
// ============================================================================

test("assignment guards enforce target type, window completeness and priority", () => {
  const db = migratedDb();
  seedScope(db);
  seedCatalog(db);
  const insert = (values: string) =>
    db.exec(`INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, location_id, room_type_id, rate_id, is_global, override_priority, booking_start_date, booking_start_time, booking_end_date, booking_end_time)
      VALUES ${values}`);

  assert.throws(() => insert(`('a1','${TENANT}','policy-room','room_type',NULL,'room-a','rate-a',0,0,NULL,NULL,NULL,NULL)`), /CHECK/);
  assert.throws(() => insert(`('a1','${TENANT}','policy-room','room_type','${CATS}',NULL,NULL,1,0,NULL,NULL,NULL,NULL)`), /CHECK/);
  assert.throws(() => insert(`('a1','${TENANT}','policy-rate','rate',NULL,NULL,'rate-a',0,0,'2027-02-01',NULL,'2027-01-01',NULL)`), /invalid_policy_assignment_window|CHECK/);
  assert.throws(() => insert(`('a1','${TENANT}','policy-rate','rate',NULL,NULL,'rate-a',0,0,NULL,'09:00',NULL,NULL)`), /invalid_policy_assignment_window/);
  assert.throws(() => insert(`('a1','${TENANT}','policy-rate','rate',NULL,NULL,'rate-a',0,0,'2027-01-01','18:00','2027-01-01','09:00')`), /invalid_policy_assignment_window/);

  insert(`('a1','${TENANT}','policy-rate','rate',NULL,NULL,'rate-a',0,3,NULL,NULL,NULL,NULL)`);
  assert.throws(() => insert(`('a2','${TENANT}','policy-rate-2','rate',NULL,NULL,'rate-a',0,3,NULL,NULL,NULL,NULL)`), /ambiguous_policy_priority/);
  assert.doesNotThrow(() => insert(`('a2','${TENANT}','policy-rate-2','rate',NULL,NULL,'rate-a',0,4,NULL,NULL,NULL,NULL)`));
  assert.throws(() => insert(`('a3','${TENANT}','policy-rate','rate',NULL,NULL,'rate-a',0,5,NULL,NULL,NULL,NULL)`), /UNIQUE/);
  db.close();
});

test("availability guards keep assignments covered and reject global assignments for location scope", () => {
  const db = migratedDb();
  seedScope(db);
  seedCatalog(db);
  db.exec(`INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, room_type_id)
    VALUES ('a1','${TENANT}','policy-room','room_type','room-a')`);
  assert.throws(
    () => db.exec(`UPDATE policies SET availability_scope='location' WHERE id='policy-room'`),
    /policy_assignments_require_availability/,
  );
  db.exec("DELETE FROM policy_assignments WHERE id='a1'");
  db.exec(`UPDATE policies SET availability_scope='location' WHERE id='policy-room'`);
  assert.throws(
    () => db.exec(`INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, room_type_id)
      VALUES ('a2','${TENANT}','policy-room','room_type','room-a')`),
    /policy_not_available_at_target_property/,
  );
  db.exec(`INSERT INTO policy_availability_locations (tenant_id, policy_id, location_id) VALUES ('${TENANT}','policy-room','${CATS}')`);
  assert.throws(
    () => db.exec(`INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, room_type_id)
      VALUES ('a3','${TENANT}','policy-room','room_type','room-b')`),
    /policy_not_available_at_target_property/,
  );
  db.exec(`INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, room_type_id)
    VALUES ('a4','${TENANT}','policy-room','room_type','room-a')`);
  assert.throws(
    () => db.exec(`UPDATE policy_availability_locations SET enabled=0 WHERE policy_id='policy-room'`),
    /policy_availability_in_use/,
  );
  assert.throws(
    () => db.exec(`INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, is_global)
      VALUES ('a5','${TENANT}','policy-room','room_type',1)`),
    /policy_not_available_at_target_property/,
  );
  db.close();
});

test("geo region rows require the selected mode", () => {
  const db = migratedDb();
  seedScope(db);
  db.exec(`INSERT INTO rates (id, tenant_id, location_id, name) VALUES ('rate-a','${TENANT}','${CATS}','Rate A')`);
  db.exec(`INSERT INTO ref_geo_rules (tenant_id, rate_id, mode) VALUES ('${TENANT}','rate-a','exclude_us')`);
  assert.throws(
    () => db.exec(`INSERT INTO ref_geo_rule_regions (tenant_id, rate_id, region_id) VALUES ('${TENANT}','rate-a','europe')`),
    /FOREIGN KEY/,
  );
  db.exec(`UPDATE ref_geo_rules SET mode='international_selected' WHERE rate_id='rate-a'`);
  assert.doesNotThrow(
    () => db.exec(`INSERT INTO ref_geo_rule_regions (tenant_id, rate_id, region_id) VALUES ('${TENANT}','rate-a','europe')`),
  );
  assert.throws(
    () => db.exec(`UPDATE ref_geo_rules SET mode='none' WHERE rate_id='rate-a'`),
    /FOREIGN KEY/,
  );
  assert.throws(
    () => db.exec(`INSERT INTO ref_geo_rule_regions (tenant_id, rate_id, region_id) VALUES ('${TENANT}','rate-a','mars')`),
    /FOREIGN KEY/,
  );
  db.close();
});

// ============================================================================
// Worker handlers
// ============================================================================

function apiDb(): DatabaseSync {
  const db = migratedDb();
  seedScope(db);
  seedCatalog(db);
  return db;
}

test("policy lookups expose the system vocabularies and tenant targets", async () => {
  const db = apiDb();
  const { status, body } = await call(getPolicyLookups(makeCtx(db), authorize()));
  assert.equal(status, 200);
  assert.deepEqual(body.policyTypes.map((row: any) => row.code), ["property", "room_type", "rate"]);
  assert.deepEqual(body.timeUnits.map((row: any) => row.code), ["hours", "days"]);
  assert.deepEqual(body.geoRegions.map((row: any) => row.code), ["europe", "asia", "mexico", "canada", "united_states"]);
  assert.equal(body.locations.length, 2);
  assert.equal(body.roomTypes.length, 2);
  db.close();
});

test("policy definitions create, validate, update and delete with tenant scope", async () => {
  const db = apiDb();
  const created = await call(createAdminPolicy(makeCtx(db, { typeId: "rate", name: "Deposit Policy" }), authorize()));
  assert.equal(created.status, 200);
  const id = created.body.id as string;
  assert.equal(created.body.slug, "deposit_policy");

  const invalid = await call(createAdminPolicy(makeCtx(db, { typeId: "room_type", name: "Bad", cancellationPenaltyWindow: 2, cancellationPenaltyTimelineId: "days" }), authorize()));
  assert.equal(invalid.status, 400);
  assert.ok(invalid.body.issues.some((issue: any) => issue.code === "cancellation_rate_only"));

  const unknownUnit = await call(createAdminPolicy(makeCtx(db, { typeId: "rate", name: "Bad unit", cancellationPenaltyWindow: 2, cancellationPenaltyTimelineId: "weeks" }), authorize()));
  assert.equal(unknownUnit.status, 400);
  assert.equal(unknownUnit.body.error, "invalid_time_unit");

  const updated = await call(updateAdminPolicy(makeCtx(db, { name: "Deposit Policy 2" }, `https://x/api/admin/policies/${id}`, "PATCH"), id, authorize()));
  assert.equal(updated.status, 200);
  assert.equal(updated.body.name, "Deposit Policy 2");

  const list = await call(listAdminPolicies(makeCtx(db), authorize()));
  assert.ok(list.body.items.some((row: any) => row.id === id));

  const detail = await call(getAdminPolicy(makeCtx(db), id, authorize()));
  assert.equal(detail.body.assignmentCount, 0);

  assert.equal((await call(deleteAdminPolicy(makeCtx(db), id, authorize()))).status, 200);
  assert.equal((await call(getAdminPolicy(makeCtx(db), id, authorize()))).status, 404);

  const foreign = await call(getAdminPolicy(makeCtx(db), "policy-room", authorize("all", OTHER)));
  assert.equal(foreign.status, 404, "another tenant's policy is not readable");
  db.close();
});

test("restricted principal cannot read or write another property's policy target", async () => {
  const db = apiDb();
  const ctx = makeCtx(db);
  const denied = await call(getTargetPolicyAssignments(ctx, "rooms", "room-b", authorize([CATS])));
  assert.equal(denied.status, 403);
  const allowed = await call(getTargetPolicyAssignments(ctx, "rooms", "room-a", authorize([CATS])));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.locationId, CATS);
  const lookups = await call(getPolicyLookups(makeCtx(db), authorize([CATS])));
  assert.deepEqual(lookups.body.locations.map((row: any) => row.id), [CATS]);
  assert.ok(lookups.body.rates.every((row: any) => !row.location_id || row.location_id === CATS));
  assert.ok(lookups.body.roomTypes.every((row: any) => !row.location_id || row.location_id === CATS));
  db.close();
});

test("assignments validate target type, property availability and priority ties", async () => {
  const db = apiDb();
  const ctx = makeCtx(db, {
    targetType: "rate",
    targetId: "rate-a",
    overridePriority: 1,
  });
  const wrongType = await call(createPolicyAssignment(ctx, "policy-room", authorize()));
  assert.equal(wrongType.status, 400);
  assert.ok(wrongType.body.issues.some((issue: any) => issue.code === "target_type_mismatch"));

  const ok = await call(createPolicyAssignment(makeCtx(db, { targetType: "rate", targetId: "rate-a", overridePriority: 1 }), "policy-rate", authorize()));
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const assignmentId = ok.body.id as string;
  const updated = await call(updatePolicyAssignment(
    makeCtx(db, { overridePriority: 2 }, `https://x/api/admin/policies/policy-rate/assignments/${assignmentId}`, "PATCH"),
    "policy-rate", assignmentId, authorize(),
  ));
  assert.equal(updated.status, 200);
  assert.equal(updated.body.overridePriority, 2);
  assert.equal(updated.body.enabled, 1);
  const tie = await call(createPolicyAssignment(makeCtx(db, { targetType: "rate", targetId: "rate-a", overridePriority: 2 }), "policy-rate-2", authorize()));
  assert.equal(tie.status, 409);
  assert.equal(tie.body.error, "ambiguous_policy_priority");
  assert.equal((await call(deletePolicyAssignment(makeCtx(db), "policy-rate", assignmentId, authorize()))).status, 200);
  assert.equal((await call(deletePolicyAssignment(makeCtx(db), "policy-rate", assignmentId, authorize()))).status, 404);

  // Property-scoped definition must be available at the target property.
  db.exec(`UPDATE policies SET availability_scope='location' WHERE id='policy-rate'`);
  db.exec(`INSERT INTO policy_availability_locations (tenant_id, policy_id, location_id) VALUES ('${TENANT}','policy-rate','${CATS}')`);
  const unavailable = await call(createPolicyAssignment(makeCtx(db, { targetType: "rate", targetId: "rate-b", overridePriority: 2 }), "policy-rate", authorize()));
  assert.equal(unavailable.status, 409);
  assert.equal(unavailable.body.error, "policy_not_available_at_target_property");
  db.close();
});

test("contextual replacement preserves ids, order, priority and windows for a rate", async () => {
  const db = apiDb();
  const first = await call(replaceTargetPolicyAssignments(
    makeCtx(db, { items: [{ policyId: "policy-rate", displayOrder: 2, overridePriority: 4, enabled: false, bookingStartDate: "2027-01-01", bookingEndDate: "2027-02-01" }] },
      "https://x/api/admin/policy-targets/rates/rate-a/assignments", "PUT"),
    "rates", "rate-a", authorize(),
  ));
  assert.equal(first.status, 200);
  const id = first.body.items[0].id as string;

  // A global assignment is inherited context, never edited from a rate.
  db.exec(`INSERT INTO policy_assignments (id,tenant_id,policy_id,policy_type_id,is_global,override_priority)
    VALUES ('global-prop','${TENANT}','policy-prop','property',1,9)`);
  const context = await call(getTargetPolicyAssignments(makeCtx(db), "rates", "rate-a", authorize()));
  assert.ok(context.body.inherited.some((row: any) => row.policyId === "policy-prop"));
  assert.ok(!context.body.items.some((row: any) => row.policyId === "policy-prop"));

  const second = await call(replaceTargetPolicyAssignments(
    makeCtx(db, { items: [{ policyId: "policy-rate", displayOrder: 5 }] },
      "https://x/api/admin/policy-targets/rates/rate-a/assignments", "PUT"),
    "rates", "rate-a", authorize(),
  ));
  assert.equal(second.status, 200);
  assert.equal(second.body.items[0].id, id, "same policy keeps its assignment id");
  assert.equal(second.body.items[0].displayOrder, 5);
  assert.equal(second.body.items[0].overridePriority, 4, "omitted priority keeps the stored value");
  assert.equal(second.body.items[0].bookingStartDate, "2027-01-01", "omitted window keeps the stored value");

  const duplicate = await call(replaceTargetPolicyAssignments(
    makeCtx(db, { items: [{ policyId: "policy-rate" }, { policyId: "policy-rate" }] },
      "https://x/api/admin/policy-targets/rates/rate-a/assignments", "PUT"),
    "rates", "rate-a", authorize(),
  ));
  assert.equal(duplicate.status, 400);
  assert.equal(duplicate.body.error, "duplicate_policy");
  db.close();
});

test("rate geo targeting reads and writes exact modes and regions", async () => {
  const db = apiDb();
  const initial = await call(getRateGeoTargeting(makeCtx(db), "rate-a", authorize()));
  assert.equal(initial.status, 200);
  assert.equal(initial.body.mode, "none");
  assert.deepEqual(initial.body.regionIds, []);

  const saved = await call(updateRateGeoTargeting(
    makeCtx(db, { mode: "international_selected", regionIds: ["europe", "canada"] },
      "https://x/api/admin/rates/rate-a/geo-targeting", "PUT"),
    "rate-a", authorize(),
  ));
  assert.equal(saved.status, 200);
  assert.equal(saved.body.mode, "international_selected");
  assert.deepEqual(saved.body.regionIds, ["europe", "canada"], "system sort order");

  const invalid = await call(updateRateGeoTargeting(
    makeCtx(db, { mode: "exclude_us", regionIds: ["europe"] },
      "https://x/api/admin/rates/rate-a/geo-targeting", "PUT"),
    "rate-a", authorize(),
  ));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, "invalid_geo_rule");

  const excluded = await call(updateRateGeoTargeting(
    makeCtx(db, { mode: "exclude_us", regionIds: [] },
      "https://x/api/admin/rates/rate-a/geo-targeting", "PUT"),
    "rate-a", authorize(),
  ));
  assert.equal(excluded.status, 200);
  assert.equal(excluded.body.mode, "exclude_us");
  assert.deepEqual(excluded.body.regionIds, []);
  db.close();
});
