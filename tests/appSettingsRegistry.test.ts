import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { listAppSettings, resolveAppSetting, saveAppSetting } from "../worker/app-settings.ts";
import { writableAppSetting } from "../src/dashboard/appSettingsPayload.ts";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const TENANT = "urban-cowboy";
const CATS = "catskills";
const DENVER = "denver";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(read("migration-history/0001-0031/0001_init.sql"));
  db.exec(read("migration-history/0001-0031/0012_editorial_publication_state.sql"));
  db.exec(read("migration-history/0001-0031/0029_app_settings_registry.sql"));
  db.exec(`
    INSERT INTO tenants(id,slug,name) VALUES
      ('${TENANT}','urban-cowboy','Urban Cowboy'),('other-tenant','other','Other');
    INSERT INTO locations(id,tenant_id,slug,name) VALUES
      ('${CATS}','${TENANT}','catskills','Catskills'),
      ('${DENVER}','${TENANT}','denver','Denver'),
      ('foreign-location','other-tenant','foreign','Other Place');
  `);
  return db;
}
function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let params: any[] = [];
      return {
        bind(...values: any[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() { return { success: true, meta: db.prepare(sql).run(...params) }; },
      };
    },
    async batch(statements: any[]) {
      db.exec("BEGIN");
      try {
        for (const s of statements) await s.run();
        db.exec("COMMIT");
      } catch (err) { db.exec("ROLLBACK"); throw err; }
      return [];
    },
  };
}
const allow = async () => ({ tenantId: TENANT, roles: ["admin"], sub: "admin", email: "admin@example.test" } as any);
const deny = async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
const base = {
  settingKey: "booking.room_feature", groupName: "Rooms", portalName: "Room Feature",
  description: "Show the room feature", valueType: "boolean",
  defaultValue: false, value: true, enabled: true, isGlobal: false,
  targetTable: "room_types", targetId: "feature-1", locationIds: [CATS],
};
function ctx(db: DatabaseSync, body?: unknown): any {
  return {
    request: new Request("https://example.test/api/admin/app-settings", body === undefined
      ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    env: { DB: d1(db) },
  };
}

test("setting targets, multi-location scope, and global transition are persisted", async () => {
  const db = makeDb();
  const created = await saveAppSetting(ctx(db, base), null, allow);
  assert.equal(created.status, 201);
  const { id } = await created.json() as any;
  const list = await listAppSettings(ctx(db), allow);
  const content = await list.json() as any;
  assert.equal(content.items.length, 1);
  assert.equal(content.items[0].targetTable, "room_types");
  assert.equal(content.items[0].targetId, "feature-1");
  assert.deepEqual(content.items[0].locationIds, [CATS]);
  const fromList = writableAppSetting(content.items[0]);
  assert.equal((await saveAppSetting(ctx(db, fromList), id, allow)).status, 200);
  const update = await saveAppSetting(ctx(db, { ...base, targetTable: "app_copy", targetId: "feature-3", locationIds: [CATS,DENVER] }), id, allow);
  assert.equal(update.status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_setting_locations WHERE setting_id=?").get(id)?.n, 2);
  const global = await saveAppSetting(ctx(db, { ...base, isGlobal: true, locationIds: [], enabled: true }), id, allow);
  assert.equal(global.status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_setting_locations WHERE setting_id=?").get(id)?.n, 0);
  assert.throws(() => db.prepare("INSERT INTO app_setting_locations(tenant_id,setting_id,location_id) VALUES (?,?,?)")
    .run(TENANT,id,CATS), /global_setting_cannot_have_locations/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("setting inputs enforce location ownership, typed values, global scope, and target pair", async () => {
  const db = makeDb();
  for (const patch of [
    { locationIds: ["foreign-location"] },
    { isGlobal: true },
    { targetTable: null },
    { valueType: "number", value: true },
    { locationIds: [CATS,CATS] },
  ]) {
    const result = await saveAppSetting(ctx(db, { ...base, ...patch }), null, allow);
    assert.equal(result.status, 400, JSON.stringify(patch));
  }
  assert.equal((await saveAppSetting(ctx(db, base), null, deny)).status, 403);
  assert.equal((await listAppSettings(ctx(db), deny)).status, 403);
  const created = await saveAppSetting(ctx(db, base), null, allow);
  const { id } = await created.json() as any;
  assert.equal((await saveAppSetting(ctx(db, { ...base, settingKey: "booking.room_feature_second" }), null, allow)).status, 201);
  assert.equal((await saveAppSetting(ctx(db, base), null, allow)).status, 409);
  const other = async () => ({ tenantId: "other-tenant", roles: ["admin"] } as any);
  assert.equal((await saveAppSetting(ctx(db, base), id, other)).status, 400);
  assert.equal((await saveAppSetting(ctx(db, { ...base, locationIds: [] }), id, other)).status, 404);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("database constraints prevent global relationships and cross-tenant references", () => {
  const db = makeDb();
  db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,is_global,enabled)
     VALUES ('g',?,'global','Global',1,1),('p',?,'property','Property',0,1)`).run(TENANT,TENANT);
  assert.throws(() => db.prepare("INSERT INTO app_setting_locations(tenant_id,setting_id,location_id) VALUES(?,?,?)")
    .run(TENANT,"g",CATS), /global_setting_cannot_have_locations/);
  assert.throws(() => db.prepare("INSERT INTO app_setting_locations(tenant_id,setting_id,location_id) VALUES(?,?,?)")
    .run(TENANT,"p","foreign-location"), /FOREIGN KEY constraint failed/);
  db.prepare("INSERT INTO app_setting_locations(tenant_id,setting_id,location_id) VALUES(?,?,?)")
    .run(TENANT,"p",CATS);
  db.prepare("UPDATE app_settings SET is_global=1 WHERE id='p'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_setting_locations").get()?.n,0);
  db.close();
});


test("runtime resolver honors global and selected-property scope", async () => {
  const db = makeDb();
  await saveAppSetting(ctx(db, base), null, allow);
  const adapter = d1(db);
  assert.deepEqual(await resolveAppSetting(adapter, TENANT, base.settingKey, CATS),
    { enabled: true, value: true, source: "custom" });
  assert.deepEqual(await resolveAppSetting(adapter, TENANT, base.settingKey, DENVER),
    { enabled: false, value: false, source: "default" });
  assert.deepEqual(await resolveAppSetting(adapter, TENANT, base.settingKey, null),
    { enabled: false, value: false, source: "default" });
  const id = (db.prepare("SELECT id FROM app_settings WHERE setting_key=?").get(base.settingKey) as any).id;
  await saveAppSetting(ctx(db, { ...base, isGlobal: true, locationIds: [] }), id, allow);
  assert.deepEqual(await resolveAppSetting(adapter, TENANT, base.settingKey, DENVER),
    { enabled: true, value: true, source: "custom" });
  await saveAppSetting(ctx(db, { ...base, isGlobal: true, enabled: false, locationIds: [] }), id, allow);
  assert.deepEqual(await resolveAppSetting(adapter, TENANT, base.settingKey, CATS),
    { enabled: false, value: false, source: "default" });
  assert.equal(await resolveAppSetting(adapter, TENANT, "unknown", CATS), null);
  db.close();
});
