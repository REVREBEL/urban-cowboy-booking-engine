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

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "urban-cowboy";
const OTHER = "other-tenant";
const CATS = "catskills";
const DENVER = "denver";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const manifest = JSON.parse(read("migrations/manifest.json")) as { migrations: { file: string }[] };
  for (const entry of manifest.migrations) db.exec(read(`migrations/${entry.file}`));
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}','urban-cowboy','Urban Cowboy'),
      ('${OTHER}','other','Other Tenant');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('${CATS}','${TENANT}','catskills','Catskills'),
      ('${DENVER}','${TENANT}','denver','Denver'),
      ('foreign-location','${OTHER}','foreign','Foreign Place');
    INSERT INTO icons
      (id, tenant_id, name, slug, category, svg_content, svg_hash, normalized_svg_hash, is_global, status)
    VALUES
      ('icon-global','${TENANT}','Global Icon','global-icon','general','<svg/>','hash-global','norm-global',1,'active'),
      ('icon-cats','${TENANT}','Cats Icon','cats-icon','general','<svg/>','hash-cats','norm-cats',0,'active'),
      ('icon-denver','${TENANT}','Denver Icon','denver-icon','general','<svg/>','hash-denver','norm-denver',0,'active'),
      ('icon-other','${OTHER}','Other Icon','other-icon','general','<svg/>','hash-other','norm-other',1,'active');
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
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_copy").get().n, 0);
  } finally { db.close(); }
});

test("Policy Language enforces 75 UTF-16 code units, single line, and explicit empty text", async () => {
  const db = makeDb();
  try {
    for (const [text, expected] of [["x".repeat(75), 200], ["x".repeat(76), 400], ["line\r\nbreak", 400]] as const) {
      const response = await saveAppCopyOverride(ctx(db, { scope: "tenant", text }), POLICY_KEY, admin);
      assert.equal(response.status, expected, JSON.stringify(text));
    }
    const empty = await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "" }), POLICY_KEY, admin);
    assert.equal(empty.status, 200);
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

test("guest policy route applies Wordsmith overrides over existing Webflow copy", async () => {
  const db = makeDb();
  const originalFetch = globalThis.fetch;
  try {
    await saveAppCopyOverride(ctx(db, { scope: "tenant", text: "Wordsmith refund" }), POLICY_KEY, admin);
    globalThis.fetch = (async (input: unknown) => {
      assert.match(String(input), /refundable-language\/live/);
      return new Response(JSON.stringify({
        id: "refundable-language", isDraft: false, isArchived: false,
        fieldData: { "refundable-language": "Webflow refund", "next-due-date": "Webflow final" },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const response = await policyLanguageRead({
      request: new Request(`https://example.test/api/content/policy-language?location=${CATS}`),
      env: {
        DB: d1(db), TENANT_ID: TENANT,
        WEBFLOW_SITE_ID: "site", WEBFLOW_CMS_API_TOKEN: "token",
        WEBFLOW_CONTENT_SETTINGS_COLLECTION_ID: "settings",
        WEBFLOW_POLICY_LANGUAGE_ITEM_ID: "refundable-language",
        CONTENT_SOURCE_POLICY_LANGUAGE: "webflow",
      } as any,
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 200);
    const body = await bodyOf(response);
    assert.equal(body.language.refundableLanguage, "Wordsmith refund");
    assert.equal(body.language.nextDueDate, "Webflow final");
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
