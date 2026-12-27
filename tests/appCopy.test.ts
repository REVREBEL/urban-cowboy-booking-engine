// COW-159 Wordsmith: system definitions, inheritance, typed overrides,
// property scope, validation and published guest copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  guestAppCopy,
  listAppCopy,
  loadPolicyLanguageOverrides,
  saveAppCopyOverride,
  type AppCopyAuthorize,
} from "../worker/app-copy.ts";
import { policyLanguageRead } from "../worker/content-adapters.ts";
import { featureSectionStories } from "../src/types/app-copy.ts";
import { resolvePropertyLocationId } from "../worker/app-copy.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER = "other-tenant";
const CATS = "catskills";
const DENVER = "denver";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const manifest = JSON.parse(read("migration-history/0001-0048/manifest.json")) as { migrations: { file: string }[] };
  for (const entry of manifest.migrations) db.exec(read(`migration-history/0001-0048/${entry.file}`));
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}','urban-cowboy','Urban Cowboy'),
      ('${OTHER}','other','Other Tenant');
    INSERT INTO locations (id, tenant_id, slug, name, mews_hotel_id) VALUES
      ('${CATS}','${TENANT}','catskills','Catskills','mews-config-hotel'),
      ('${DENVER}','${TENANT}','denver','Denver','mews-config-denver'),
      ('foreign-location','${OTHER}','foreign','Foreign Place',NULL);
    INSERT INTO icons
      (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, is_global, status)
    VALUES
      ('icon-global','${TENANT}','Global Icon','global-icon','other','other','<svg/>','hash-global','norm-global',1,'active'),
      ('icon-cats','${TENANT}','Cats Icon','cats-icon','other','other','<svg/>','hash-cats','norm-cats',0,'active'),
      ('icon-denver','${TENANT}','Denver Icon','denver-icon','other','other','<svg/>','hash-denver','norm-denver',0,'active'),
      ('icon-other','${OTHER}','Other Icon','other-icon','other','other','<svg/>','hash-other','norm-other',1,'active');
    INSERT INTO icon_locations (tenant_id, icon_id, location_id) VALUES
      ('${TENANT}','icon-cats','${CATS}'),
      ('${TENANT}','icon-denver','${DENVER}');
  `);
  return db;
}

function d1(db: DatabaseSync): any {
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
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      db.exec("BEGIN");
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

const admin = (async () => ({
  tenantId: TENANT, authorizedProperties: "all" as const, roles: ["admin"], sub: "admin", email: "admin@example.test",
})) as AppCopyAuthorize;
const catsAdmin = (async () => ({
  tenantId: TENANT, authorizedProperties: [CATS], roles: ["admin"], sub: "cats", email: "cats@example.test",
})) as AppCopyAuthorize;
const viewer = (async () =>
  new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })) as AppCopyAuthorize;

function ctx(db: DatabaseSync, body?: unknown, url = "https://example.test/api/admin/app-copy") {
  return {
    request: new Request(url, body === undefined ? undefined : {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
    env: { DB: d1(db), TENANT_ID: TENANT } as any,
  };
}

async function bodyOf(response: Response): Promise<any> {
  return response.json() as Promise<any>;
}

const POLICY_KEY = "policy_language.refundable_language";
const FEATURE_ICON_KEY = "feature_section.icon_1";

function seedPolicyLanguage(db: DatabaseSync, id = "policy-canonical", locationId = CATS) {
  const revisionId = `${id}-r1`;
  const payload = {
    "refundable-language": "D1 refundable",
    "refundable-language-sub-title": "D1 refundable subtitle",
    "partially-refundable-language": "D1 partially refundable",
    "partially-refundable-language-sub-title": "D1 partially refundable subtitle",
    "non-refundable-language": "D1 non-refundable",
    "non-refundable-language-sub-title": "D1 non-refundable subtitle",
    "at-time-of-booking": "D1 due today",
    "at-time-of-booking-sub-title": "D1 due today subtitle",
    "next-due-date": "D1 final payment",
    "next-due-date-sub-title": "D1 final payment subtitle",
  };
  db.prepare(
    "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id) VALUES (?, ?, ?, 'policy', 'policy-language', 'published', ?)",
  ).run(id, TENANT, locationId, revisionId);
  db.prepare(
    "INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by) VALUES (?, ?, 1, ?, 'test')",
  ).run(revisionId, id, JSON.stringify(payload));
}

test("migration seeds the 19 verified definitions with group, order and type", () => {
  const db = makeDb();
  try {
    const rows = db.prepare("SELECT copy_key, group_name, value_type, default_icon_path FROM sys_app_copy ORDER BY sort_order").all() as any[];
    assert.equal(rows.length, 19);
    assert.equal(rows.filter((row) => row.group_name === "Policy Language" && row.value_type === "text").length, 10);
    assert.equal(rows.filter((row) => row.group_name === "Feature Section" && row.value_type === "text").length, 6);
    assert.equal(rows.filter((row) => row.group_name === "Feature Section" && row.value_type === "icon").length, 3);
    assert.equal(new Set(rows.map((row) => row.copy_key)).size, 19);
    assert.ok(rows.every((row) => row.group_name && row.copy_key));

    const manifest = JSON.parse(read("seeds/reference-data-manifest.json"));
    const expected = manifest.reference_tables.find((entry: any) => entry.table === "sys_app_copy").records;
    for (const record of expected) {
      const actual = rows.find((row) => row.copy_key === record.copy_key);
      assert.ok(actual, record.copy_key);
      assert.equal(actual.group_name, record.group_name);
      assert.equal(actual.value_type, record.value_type);
      if (record.value_type === "icon") assert.equal(actual.default_icon_path, record.default_icon_path);
    }
  } finally { db.close(); }
});

test("property override wins over tenant override, then system default; clearing restores inheritance", async () => {
  const db = makeDb();
  try {
    let response = await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Tenant refund" }), POLICY_KEY, admin);
    assert.equal(response.status, 200);
    let list = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
    let policy = list.definitions.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(policy.effectiveText, "Tenant refund");
    assert.equal(policy.source, "tenant");

    response = await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "Cats refund" }), POLICY_KEY, admin);
    assert.equal(response.status, 200);
    list = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
    policy = list.definitions.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(policy.effectiveText, "Cats refund");
    assert.equal(policy.source, "property");
    const denver = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${DENVER}`), admin));
    assert.equal(denver.definitions.find((entry: any) => entry.copyKey === POLICY_KEY).effectiveText, "Tenant refund");

    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, inherit: true }), POLICY_KEY, admin);
    await saveAppCopyOverride(ctx(db, { scope: "tenant", inherit: true }), POLICY_KEY, admin);
    list = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
    policy = list.definitions.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(policy.effectiveText, "Full refund");
    assert.equal(policy.source, "system");
    // The parent row is a stable identity and is never deleted by clearing:
    // it remains with NULL values so location/editorial references stay valid.
    const parent = db.prepare("SELECT custom_text, icon_id FROM app_copy WHERE copy_key=?").get(POLICY_KEY) as any;
    assert.ok(parent);
    assert.equal(parent.custom_text, null);
    assert.equal(parent.icon_id, null);
  } finally { db.close(); }
});

test("catalog metadata is surfaced by the admin definition read", async () => {
  const db = makeDb();
  try {
    const list = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
    assert.deepEqual(list.groups, [
      { id: "feature-section", name: "Feature Section", description: "Customize the feature cards displayed on the booking engine home page.", sortOrder: 10, settingKey: "booking.enable_feature_section", isEnabled: false },
      { id: "policy-language", name: "Policy Language", description: "Customize guest-facing labels for payment schedules, refunds and cancellation policies.", sortOrder: 20, settingKey: null, isEnabled: true },
      { id: "general", name: "General", description: "General application copy.", sortOrder: 100, settingKey: null, isEnabled: true },
    ]);
    const policy = list.definitions.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(policy.groupName, "Policy Language");
    assert.equal(policy.groupId, "policy-language");
    assert.equal(policy.maxCharacters, 75, "database-driven per-record limit");
    assert.equal(policy.contentSlot, "headline");
    assert.equal(policy.subgroup, "Refundable");
    assert.ok(policy.subgroupDescription);
    assert.match(policy.description, /main guest-facing heading/);
    const feature = list.definitions.find((entry: any) => entry.copyKey === "feature_section.headline_1");
    assert.equal(feature.groupId, "feature-section");
    assert.equal(feature.contentSlot, "headline");
    assert.equal(feature.subgroup, "Feature 1");
    assert.ok(feature.subgroupDescription);
    const body = list.definitions.find((entry: any) => entry.copyKey === "feature_section.paragraph_1");
    assert.equal(body.contentSlot, "body");
    assert.equal(body.maxCharacters, null);
    const icon = list.definitions.find((entry: any) => entry.copyKey === "feature_section.icon_1");
    assert.equal(icon.contentSlot, "icon");
    assert.equal(icon.valueType, "icon");
    const policySubtitles = list.definitions.filter((entry: any) => entry.groupId === "policy-language" && entry.copyKey.endsWith("_subtitle"));
    assert.ok(policySubtitles.every((entry: any) => entry.contentSlot === "subheadline" && entry.maxCharacters === 75));
  } finally { db.close(); }
});

test("0041/0042 canonicalize provisional metadata and restore the 75-character limit", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys = ON");
    const manifest = JSON.parse(read("migration-history/0001-0048/manifest.json")) as { migrations: { file: string }[] };
    const parity = manifest.migrations.find((entry) => entry.file.startsWith("0041_"));
    const limit = manifest.migrations.find((entry) => entry.file.startsWith("0042_"));
    assert.ok(parity, "0041 migration is recorded");
    assert.ok(limit, "0042 migration is recorded");
    for (const entry of manifest.migrations) {
      if (entry.file === parity.file || entry.file === limit.file) continue;
      db.exec(read(`migration-history/0001-0048/${entry.file}`));
    }
    db.exec(`
      INSERT INTO tenants (id, slug, name) VALUES ('${TENANT}', 'urban-cowboy', 'Urban Cowboy');
      INSERT INTO locations (id, tenant_id, slug, name) VALUES ('${CATS}', '${TENANT}', 'catskills', 'Catskills');
      INSERT INTO icons
        (id, tenant_id, name, slug, category, category_id, svg_content, svg_hash, normalized_svg_hash, is_global, status)
      VALUES ('icon-global', '${TENANT}', 'Global Icon', 'global-icon', 'other', 'other', '<svg/>', 'h', 'n', 1, 'active');
      INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status)
        VALUES ('ci-1', '${TENANT}', '${CATS}', 'policy', 'policy-language', 'draft');
      INSERT INTO app_copy (id, tenant_id, copy_key, is_global, value_type, custom_text)
        VALUES ('parent-1', '${TENANT}', '${POLICY_KEY}', 0, 'text', 'Tenant override');
      INSERT INTO app_copy_locations (tenant_id, copy_id, location_id, global_flag, value_type, custom_text)
        VALUES ('${TENANT}', 'parent-1', '${CATS}', 0, 'text', 'Property override');
      INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, copy_id)
        VALUES ('${TENANT}', 'ci-1', 'policy', 'parent-1');
    `);
    // Reproduce the provisional metadata observed on the deployed catalog.
    db.exec("UPDATE sys_app_copy SET max_characters = 100 WHERE group_id = 'policy-language' AND value_type = 'text'");
    db.exec("UPDATE sys_app_copy SET content_slot = 'paragraph' WHERE group_id = 'feature-section' AND content_slot = 'body'");
    db.exec("UPDATE sys_app_copy SET description = 'Provisional tooltip' WHERE copy_key = 'feature_section.headline_1'");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(read(`migration-history/0001-0048/${parity.file}`));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    assert.equal(
      (db.prepare("SELECT max_characters FROM sys_app_copy WHERE copy_key=?").get(POLICY_KEY) as any).max_characters,
      100,
      "0041 remains an immutable applied migration",
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(read(`migration-history/0001-0048/${limit.file}`));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    const policy = db.prepare("SELECT max_characters FROM sys_app_copy WHERE copy_key=?").get(POLICY_KEY) as any;
    assert.equal(policy.max_characters, 75, "0042 restores the approved 75-character limit");
    const feature = db.prepare("SELECT content_slot, description FROM sys_app_copy WHERE copy_key='feature_section.paragraph_1'").get() as any;
    assert.equal(feature.content_slot, "body");
    const headline = db.prepare("SELECT description FROM sys_app_copy WHERE copy_key='feature_section.headline_1'").get() as any;
    assert.match(headline.description, /Disappear for a While/);
    assert.equal((db.prepare("SELECT custom_text FROM app_copy WHERE id='parent-1'").get() as any).custom_text, "Tenant override");
    assert.equal((db.prepare("SELECT custom_text FROM app_copy_locations").get() as any).custom_text, "Property override");
    assert.equal((db.prepare("SELECT copy_id FROM editorial_entity_links").get() as any).copy_id, "parent-1");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("authorized write/read-back at 75 vs 76 characters uses the catalog limit", async () => {
  const db = makeDb();
  const adminList = async () => bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
  const guestList = async () => bodyOf(await guestAppCopy(ctx(db, undefined, `https://example.test/api/content/app-copy?location=${CATS}`)));
  try {
    const accepted = "x".repeat(75);
    const write = await saveAppCopyOverride(ctx(db, { scope: "tenant", text: accepted }), POLICY_KEY, admin);
    assert.equal(write.status, 200, "75 characters is allowed by max_characters = 75");
    // Read back through both the admin definition view and the published guest path.
    const adminPolicy = (await adminList()).definitions.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(adminPolicy.effectiveText, accepted);
    assert.equal(adminPolicy.source, "tenant");
    assert.equal((await guestList()).items.find((entry: any) => entry.copyKey === POLICY_KEY).text, accepted);

    // One over the catalog limit is rejected and cannot overwrite persisted copy.
    const rejected = await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "x".repeat(76) }), POLICY_KEY, admin);
    assert.equal(rejected.status, 400);
    assert.equal((await bodyOf(rejected)).error, "policy_language_too_long");
    assert.equal((await adminList()).definitions.find((entry: any) => entry.copyKey === POLICY_KEY).effectiveText, accepted);
    assert.equal((await guestList()).items.find((entry: any) => entry.copyKey === POLICY_KEY).text, accepted);

    for (const [text, expected] of [["line\r\nbreak", 400], ["", 200]] as const) {
      const response = await saveAppCopyOverride(ctx(db, { scope: "tenant", text }), POLICY_KEY, admin);
      assert.equal(response.status, expected, JSON.stringify(text));
    }
    const row = db.prepare("SELECT custom_text FROM app_copy WHERE copy_key=?").get(POLICY_KEY) as any;
    assert.equal(row.custom_text, "");
    const overrides = await loadPolicyLanguageOverrides(d1(db), TENANT, CATS);
    assert.deepEqual(overrides, {});
  } finally { db.close(); }
});

test("icon overrides are typed and must be active and available at the property", async () => {
  const db = makeDb();
  try {
    let response = await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "wrong type" }), FEATURE_ICON_KEY, admin);
    assert.equal(response.status, 400);

    response = await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, iconId: "icon-denver" }), FEATURE_ICON_KEY, admin);
    assert.equal(response.status, 409);
    assert.equal((await bodyOf(response)).error, "icon_not_available");

    response = await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, iconId: "icon-other" }), FEATURE_ICON_KEY, admin);
    assert.equal(response.status, 400);

    response = await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, iconId: "icon-cats" }), FEATURE_ICON_KEY, admin);
    assert.equal(response.status, 200);
    const list = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
    const icon = list.definitions.find((entry: any) => entry.copyKey === FEATURE_ICON_KEY);
    assert.equal(icon.effectiveIconId, "icon-cats");
    assert.equal(icon.effectiveIconPath, `/api/icons/icon-cats.svg?location=${CATS}`);
    assert.equal(icon.source, "property");
  } finally { db.close(); }
});

test("authorization keeps viewers read-only and property admins inside their grant", async () => {
  const db = makeDb();
  try {
    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "no" }), POLICY_KEY, viewer)).status, 403);
    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "no" }), POLICY_KEY, catsAdmin)).status, 403);
    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "property", locationId: DENVER, text: "no" }), POLICY_KEY, catsAdmin)).status, 403);
    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "yes" }), POLICY_KEY, catsAdmin)).status, 200);
    assert.equal((await listAppCopy(ctx(db, undefined, "https://example.test/api/admin/app-copy"), catsAdmin)).status, 403);
    assert.equal((await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), catsAdmin)).status, 200);
  } finally { db.close(); }
});

test("guest copy resolves effective text and eligible icon path without admin metadata", async () => {
  const db = makeDb();
  try {
    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Guest refund" }), POLICY_KEY, admin);
    await saveAppCopyOverride(ctx(db, { scope: "tenant", iconId: "icon-denver" }), FEATURE_ICON_KEY, admin);
    const response = await guestAppCopy(ctx(db, undefined, `https://example.test/api/content/app-copy?location=${CATS}`));
    assert.equal(response.status, 200);
    const body = await bodyOf(response);
    const policy = body.items.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(policy.text, "Guest refund");
    assert.equal("source" in policy, false);
    assert.equal("iconId" in policy, false);
    // Tenant icon exists but is not available at Catskills: bundled default wins.
    const icon = body.items.find((entry: any) => entry.copyKey === FEATURE_ICON_KEY);
    assert.equal(icon.iconPath, "/assets/icons/icons-simple/hammock.svg");

    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, iconId: "icon-cats" }), FEATURE_ICON_KEY, admin);
    const scoped = await bodyOf(await guestAppCopy(ctx(db, undefined, `https://example.test/api/content/app-copy?location=${CATS}`)));
    assert.equal(scoped.items.find((entry: any) => entry.copyKey === FEATURE_ICON_KEY).iconPath, `/api/icons/icon-cats.svg?location=${CATS}`);
  } finally { db.close(); }
});

test("guest policy route merges Wordsmith overrides over canonical D1 policy content", async () => {
  const db = makeDb();
  const originalFetch = globalThis.fetch;
  let externalAttempts = 0;
  try {
    seedPolicyLanguage(db);
    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Wordsmith refund" }), POLICY_KEY, admin);
    globalThis.fetch = (async () => {
      externalAttempts += 1;
      throw new Error("unexpected external request");
    }) as typeof fetch;
    const response = await policyLanguageRead({
      request: new Request(`https://example.test/api/content/policy-language?location=${CATS}`),
      env: { DB: d1(db), TENANT_ID: TENANT } as any,
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 200);
    const body = await bodyOf(response);
    assert.equal(body.language.refundableLanguage, "Wordsmith refund");
    assert.equal(body.language.nextDueDate, "D1 final payment");
    assert.equal(externalAttempts, 0);
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});

test("database boundary rejects unknown definitions, cross-tenant scope and untyped values", () => {
  const db = makeDb();
  try {
    assert.throws(() => db.prepare(
      "INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type) VALUES('bad',?,?,0,'text')",
    ).run(TENANT, "unknown.copy"), /FOREIGN KEY constraint failed/);

    db.prepare("INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type) VALUES('parent',?,?,0,'text')").run(TENANT, POLICY_KEY);
    assert.throws(() => db.prepare(
      "INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES(?, 'parent','foreign-location','x')",
    ).run(TENANT), /FOREIGN KEY constraint failed/);
    assert.throws(() => db.prepare(
      "INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,global_flag,custom_text) VALUES(?, 'parent',?,1,'x')",
    ).run(TENANT, CATS), /FOREIGN KEY constraint failed|CHECK constraint failed/);

    db.prepare("INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type) VALUES('icon-parent',?,?,0,'icon')").run(TENANT, FEATURE_ICON_KEY);
    assert.throws(() => db.prepare(
      "INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,value_type,icon_id) VALUES(?, 'icon-parent',?,'icon','icon-denver')",
    ).run(TENANT, CATS), /icon_not_available/);
    assert.throws(() => db.prepare(
      "INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type,icon_id) VALUES('mixed',?,?,0,'text','icon-global')",
    ).run(TENANT, POLICY_KEY), /app_copy_value_type_mismatch|UNIQUE constraint failed/);
  } finally { db.close(); }
});

test("blank property text inherits the nonblank tenant override in endpoint and view", async () => {
  const db = makeDb();
  try {
    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Tenant refund" }), POLICY_KEY, admin);
    const saved = await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "   " }), POLICY_KEY, admin);
    assert.equal(saved.status, 200);
    const list = await bodyOf(await listAppCopy(ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`), admin));
    const policy = list.definitions.find((entry: any) => entry.copyKey === POLICY_KEY);
    assert.equal(policy.effectiveText, "Tenant refund");
    assert.equal(policy.source, "tenant");
    // The blank override is still stored distinctly for administrators.
    assert.equal(policy.propertyOverride.text, "   ");
    const overrides = await loadPolicyLanguageOverrides(d1(db), TENANT, CATS);
    assert.equal(overrides.refundableLanguage, "Tenant refund");
    // Unknown explicit location ids never fall back to tenant-wide copy.
    await assert.rejects(
      () => loadPolicyLanguageOverrides(d1(db), TENANT, "unknown-location"),
      /property_not_found/,
    );
    const view = db.prepare(
      "SELECT effective_text, source FROM effective_app_copy_locations WHERE tenant_id=? AND location_id=? AND copy_key=?",
    ).get(TENANT, CATS, POLICY_KEY) as any;
    assert.equal(view.effective_text, "Tenant refund");
    assert.equal(view.source, "tenant");
  } finally { db.close(); }
});

test("clearing tenant override preserves the parent referenced by editorial links", async () => {
  const db = makeDb();
  try {
    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Linked tenant copy" }), POLICY_KEY, admin);
    const parent = db.prepare("SELECT id FROM app_copy WHERE copy_key=?").get(POLICY_KEY) as any;
    db.prepare(
      "INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES ('ci-link', ?, ?, 'policy', 'policy-language', 'draft')",
    ).run(TENANT, CATS);
    db.prepare(
      "INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, copy_id) VALUES (?, 'ci-link', 'policy', ?)",
    ).run(TENANT, parent.id);
    // A property override exists too; clearing tenant must not strand it.
    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "Cats copy" }), POLICY_KEY, admin);
    const cleared = await saveAppCopyOverride(ctx(db, { scope: "tenant", inherit: true }), POLICY_KEY, admin);
    assert.equal(cleared.status, 200);
    assert.ok(db.prepare("SELECT id FROM app_copy WHERE id=?").get(parent.id));
    assert.equal(db.prepare("SELECT copy_id FROM editorial_entity_links WHERE content_item_id='ci-link'").get().copy_id, parent.id);
    assert.equal(db.prepare("SELECT custom_text FROM app_copy_locations WHERE location_id=?").get(CATS).custom_text, "Cats copy");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("guest consumers resolve property scope and build Feature Section stories", () => {

  const item = (copyKey: string, text: string | null, iconPath: string | null = null) => ({
    copyKey, groupName: "Feature Section", portalName: copyKey, valueType: text === null && iconPath ? "icon" as const : "text" as const, text, iconPath,
  });
  const stories = featureSectionStories([
    item("feature_section.icon_2", null, "/assets/icons/icons-simple/estonian_sauna.svg"),
    item("feature_section.headline_1", " Headline One "),
    item("feature_section.paragraph_1", "Paragraph one"),
    item("feature_section.icon_1", null, "/api/icons/icon-1.svg?location=loc-hotel"),
    item("feature_section.headline_2", ""),
    item("feature_section.paragraph_2", "  "),
    item("feature_section.headline_3", "Headline Three"),
    item("feature_section.paragraph_3", "Paragraph three"),
    item("feature_section.icon_3", null, "/assets/icons/icons-simple/campfire.svg"),
  ]);
  assert.deepEqual(stories, [
    { title: "Headline One", text: "Paragraph one", icon: "/api/icons/icon-1.svg?location=loc-hotel" },
    { title: "Headline Three", text: "Paragraph three", icon: "/assets/icons/icons-simple/campfire.svg" },
  ]);
  assert.deepEqual(featureSectionStories([]), []);
});

test("actual guest screens request property-scoped copy and refetch on property change", () => {
  for (const file of ["steps/Rates.tsx", "journey/PhotoRateStep.tsx"]) {
    const source = read(`src/${file}`);
    assert.match(source, /api\.policyLanguage\(policyProperty\)/, file);
    assert.match(source, /\}, \[policyProperty\]\);/, file);
    assert.doesNotMatch(source, /d1LocationIdForProperty|locationIdForProperty/, file);
  }
  const arrival = read("src/journey/PhotoArrival.tsx");
  assert.match(arrival, /api\.appCopy\("hotel"\)/);
  assert.match(arrival, /featureSectionStories\(/);
  assert.match(arrival, /featureSectionEnabled/);
  assert.doesNotMatch(arrival, /published\.enableFeatureSection/);
  const apiSource = read("src/lib/api.ts");
  assert.match(apiSource, /policyLanguage: \(propertyKey\?: string \| null\)/);
  assert.match(apiSource, /appCopy: \(propertyKey\?: string \| null\)/);
});

function makeLegacyDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const manifest = JSON.parse(read("migration-history/0001-0048/manifest.json")) as { migrations: { file: string }[] };
  for (const entry of manifest.migrations) {
    if (entry.file < "0021_") db.exec(read(`migration-history/0001-0048/${entry.file}`));
  }
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES ('${TENANT}','urban-cowboy','Urban Cowboy');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES ('${CATS}','${TENANT}','catskills','Catskills');
    INSERT INTO icons (id, tenant_id, name, slug, category, svg_content, svg_hash, normalized_svg_hash, is_global, status)
      VALUES ('icon-global','${TENANT}','Global Icon','global-icon','general','<svg/>','hash-global','norm-global',1,'active');
    INSERT INTO app_copy (id, tenant_id, copy_key, portal_name, custom_text)
      VALUES ('legacy-text','${TENANT}','${POLICY_KEY}','Refundable Language','Legacy tenant refund');
    INSERT INTO app_copy (id, tenant_id, copy_key, portal_name, icon_id)
      VALUES ('legacy-icon','${TENANT}','${FEATURE_ICON_KEY}','Feature Icon 1','icon-global');
    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status)
      VALUES ('ci-legacy','${TENANT}','${CATS}','policy','policy-language','published');
    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, copy_id)
      VALUES ('${TENANT}','ci-legacy','policy','legacy-text');
  `);
  return db;
}

test("populated legacy copy, editorial links and icon links survive forward and rollback", () => {
  const db = makeLegacyDb();
  try {
    const linksBefore = db.prepare(
      "SELECT target_table, target_id, icon_id FROM icon_links WHERE tenant_id=? ORDER BY target_id",
    ).all(TENANT) as any[];
    assert.ok(linksBefore.some((row) => row.target_id === "legacy-icon"));

    db.exec("BEGIN IMMEDIATE");
    db.exec(read("migration-history/0001-0048/0021_wordsmith_app_copy.sql"));
    db.exec("COMMIT");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sys_app_copy").get().n, 19);
    assert.equal(db.prepare("SELECT custom_text FROM app_copy WHERE id='legacy-text'").get().custom_text, "Legacy tenant refund");
    assert.equal(db.prepare("SELECT icon_id FROM app_copy WHERE id='legacy-icon'").get().icon_id, "icon-global");
    assert.equal(db.prepare("SELECT copy_id FROM editorial_entity_links WHERE content_item_id='ci-legacy'").get().copy_id, "legacy-text");
    assert.deepEqual(
      db.prepare("SELECT target_table, target_id, icon_id FROM icon_links WHERE tenant_id=? ORDER BY target_id").all(TENANT),
      linksBefore,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

    // A property override added after the forward migration must survive rollback in the backup table.
    db.prepare(
      "INSERT INTO app_copy_locations (tenant_id, copy_id, location_id, global_flag, value_type, custom_text) VALUES (?, 'legacy-text', ?, 0, 'text', 'Legacy property refund')",
    ).run(TENANT, CATS);

    db.exec("BEGIN IMMEDIATE");
    db.exec(read("scripts/d1-rollback/0021_wordsmith_app_copy_down.sql"));
    db.exec("COMMIT");
    assert.equal(db.prepare("SELECT custom_text FROM app_copy WHERE id='legacy-text'").get().custom_text, "Legacy tenant refund");
    assert.equal(db.prepare("SELECT icon_id FROM app_copy WHERE id='legacy-icon'").get().icon_id, "icon-global");
    assert.equal(db.prepare("SELECT copy_id FROM editorial_entity_links WHERE content_item_id='ci-legacy'").get().copy_id, "legacy-text");
    assert.deepEqual(
      db.prepare("SELECT target_table, target_id, icon_id FROM icon_links WHERE tenant_id=? ORDER BY target_id").all(TENANT),
      linksBefore,
    );
    const backup = db.prepare(
      "SELECT copy_key, location_id, custom_text FROM app_copy_property_overrides_backup WHERE tenant_id=?",
    ).get(TENANT) as any;
    assert.equal(backup.copy_key, POLICY_KEY);
    assert.equal(backup.location_id, CATS);
    assert.equal(backup.custom_text, "Legacy property refund");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

function propertyEnv(db: DatabaseSync) {
  return {
    DB: d1(db), TENANT_ID: TENANT,
    MEWS_CONFIG_ID: "mews-config-hotel",
  } as any;
}

test("Worker resolves configured Mews property identity to canonical D1 location", async () => {
  const db = makeDb();
  try {
    const env = propertyEnv(db);
    assert.equal(await resolvePropertyLocationId(d1(db), env, TENANT, "hotel"), CATS);
    assert.equal(await resolvePropertyLocationId(d1(db), env, TENANT, "unknown-property"), null);
    seedPolicyLanguage(db);

    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Tenant refund" }), POLICY_KEY, admin);
    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "Cats refund" }), POLICY_KEY, admin);
    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: DENVER, text: "Denver refund" }), POLICY_KEY, admin);

    const readPolicy = async (query: string) => bodyOf(await policyLanguageRead({
      request: new Request(`https://example.test/api/content/policy-language${query}`),
      env, waitUntil: () => undefined,
    }));
    // ?property=hotel resolves canonically to the Catskills override.
    assert.equal((await readPolicy("?property=hotel")).language.refundableLanguage, "Cats refund");
    assert.equal((await readPolicy("?property=hotel")).language.nextDueDate, "D1 final payment");
    const unknownPolicy = await policyLanguageRead({
      request: new Request("https://example.test/api/content/policy-language?property=unknown-property"),
      env, waitUntil: () => undefined,
    });
    assert.equal(unknownPolicy.status, 404);
    assert.equal((await readPolicy("")).language.refundableLanguage, "Tenant refund");

    const guestText = async (query: string) => {
      const body = await bodyOf(await guestAppCopy(ctx(db, undefined, `https://example.test/api/content/app-copy${query}`)));
      return body.items.find((entry: any) => entry.copyKey === POLICY_KEY).text;
    };
    // guestAppCopy needs the same env bindings for resolution.
    const scopedGuest = async (query: string) => bodyOf(await guestAppCopy({
      request: new Request(`https://example.test/api/content/app-copy${query}`),
      env,
    }));
    assert.equal((await scopedGuest("?property=hotel")).items.find((e: any) => e.copyKey === POLICY_KEY).text, "Cats refund");
    const unknownGuest = await guestAppCopy({
      request: new Request("https://example.test/api/content/app-copy?property=unknown-property"),
      env,
    });
    assert.equal(unknownGuest.status, 404);
    assert.equal(await guestText("?location=catskills"), "Cats refund");
  } finally {
    db.close();
  }
});

test("D1 mode resolves property scope canonically and never leaks sibling property copy", async () => {
  const db = makeDb();
  try {
    seedPolicyLanguage(db, "policy-d1");

    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Tenant refund" }), POLICY_KEY, admin);
    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "Cats refund" }), POLICY_KEY, admin);
    await saveAppCopyOverride(ctx(db, { scope: "property", locationId: DENVER, text: "Denver refund" }), POLICY_KEY, admin);

    const readPolicy = async (query: string) => bodyOf(await policyLanguageRead({
      request: new Request(`https://example.test/api/content/policy-language${query}`),
      env: propertyEnv(db), waitUntil: () => undefined,
    }));
    const scoped = await readPolicy("?property=hotel");
    assert.equal(scoped.language.refundableLanguage, "Cats refund");
    assert.equal(scoped.language.nextDueDate, "D1 final payment");
    const unmapped = await policyLanguageRead({
      request: new Request("https://example.test/api/content/policy-language?property=unknown-property"),
      env: propertyEnv(db), waitUntil: () => undefined,
    });
    assert.equal(unmapped.status, 404);
  } finally {
    db.close();
  }
});

test("Wordsmith group visibility follows tenant setting without deleting copy", async () => {
  const db = makeDb();
  try {
    const readGroup = async () => (await bodyOf(await listAppCopy(ctx(db), admin))).groups.find((g: any) => g.id === "feature-section");
    assert.equal((await readGroup()).isEnabled, false);
    db.prepare("INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,value,enabled,is_global) VALUES(?,?,?,?,?,1,1)")
      .run("feature-toggle", TENANT, "booking.enable_feature_section", "Feature Section", "true");
    assert.equal((await readGroup()).isEnabled, true);
    db.exec("UPDATE app_settings SET enabled=0 WHERE id='feature-toggle'");
    assert.equal((await readGroup()).isEnabled, false);
    db.exec("UPDATE sys_app_copy_groups SET setting_key='booking.enable_demo_engine' WHERE id='feature-section'");
    db.prepare("INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,value,enabled,is_global) VALUES(?,?,?,?,?,1,0)").run("member-toggle", TENANT, "booking.enable_demo_engine", "Demo Engine", "true");
    assert.equal((await readGroup()).isEnabled, true);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM sys_app_copy WHERE group_id='feature-section'").get() as any).n, 9);
  } finally { db.close(); }
});

test("admin list serializes unset and cleared tenantOverride/propertyOverride as null", async () => {
  const db = makeDb();
  try {
    const readPolicy = async () => (await bodyOf(await listAppCopy(
      ctx(db, undefined, `https://example.test/api/admin/app-copy?location=${CATS}`),
      admin,
    ))).definitions.find((entry: any) => entry.copyKey === POLICY_KEY);

    let policy = await readPolicy();
    assert.strictEqual(policy.tenantOverride, null);
    assert.strictEqual(policy.propertyOverride, null);

    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Tenant copy" }), POLICY_KEY, admin)).status, 200);
    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, text: "Cats copy" }), POLICY_KEY, admin)).status, 200);
    policy = await readPolicy();
    assert.deepEqual(policy.tenantOverride, { text: "Tenant copy", iconId: null });
    assert.deepEqual(policy.propertyOverride, { text: "Cats copy", iconId: null });

    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "property", locationId: CATS, inherit: true }), POLICY_KEY, admin)).status, 200);
    assert.equal((await saveAppCopyOverride(ctx(db, { scope: "tenant", inherit: true }), POLICY_KEY, admin)).status, 200);
    policy = await readPolicy();
    assert.strictEqual(policy.tenantOverride, null);
    assert.strictEqual(policy.propertyOverride, null);
  } finally {
    db.close();
  }
});
