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
  db.exec(read("migration-history/0001-0048/0001_baseline.sql"));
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
const allow = async () => ({ tenantId: TENANT, authorizedProperties: "all" as const, roles: ["admin"], sub: "admin", email: "admin@example.test" } as any);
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
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings_locations WHERE setting_id=?").get(id)?.n, 2);
  const global = await saveAppSetting(ctx(db, { ...base, isGlobal: true, locationIds: [], enabled: true }), id, allow);
  assert.equal(global.status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings_locations WHERE setting_id=?").get(id)?.n, 0);
  assert.throws(() => db.prepare("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES (?,?,?)")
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
  const other = async () => ({ tenantId: "other-tenant", authorizedProperties: "all" as const, roles: ["admin"] } as any);
  assert.equal((await saveAppSetting(ctx(db, base), id, other)).status, 400);
  assert.equal((await saveAppSetting(ctx(db, { ...base, locationIds: [] }), id, other)).status, 404);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("database constraints prevent global relationships and cross-tenant references", () => {
  const db = makeDb();
  db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,is_global,enabled)
     VALUES ('g',?,'global','Global',1,1),('p',?,'property','Property',0,1)`).run(TENANT,TENANT);
  assert.throws(() => db.prepare("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES(?,?,?)")
    .run(TENANT,"g",CATS), /global_setting_cannot_have_locations/);
  assert.throws(() => db.prepare("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES(?,?,?)")
    .run(TENANT,"p","foreign-location"), /FOREIGN KEY constraint failed/);
  db.prepare("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES(?,?,?)")
    .run(TENANT,"p",CATS);
  db.prepare("UPDATE app_settings SET is_global=1 WHERE id='p'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_settings_locations").get()?.n,0);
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

test("visual rate product card is a global-only Boolean setting for existing and new tenants", async () => {
  const db = makeDb();
  db.exec(read("migration-history/0001-0048/0002_rate_card_theme_fields.sql"));
  const key = "booking.visual_rate_product_card";
  const setting = db.prepare("SELECT * FROM app_settings WHERE tenant_id=? AND setting_key=?").get(TENANT,key) as any;
  assert.equal(setting.is_global,1);
  assert.equal(setting.value_type,"boolean");
  assert.equal(setting.default_value,"false");
  assert.deepEqual(await resolveAppSetting(d1(db),TENANT,key,null),{enabled:true,value:false,source:"default"});
  assert.throws(()=>db.prepare("UPDATE app_settings SET is_global=0 WHERE id=?").run(setting.id),/global_boolean_required/);
  assert.throws(()=>db.prepare("UPDATE app_settings SET value='123' WHERE id=?").run(setting.id),/global_boolean_required/);
  assert.throws(()=>db.prepare("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES (?,?,?)").run(TENANT,setting.id,CATS),/global_setting_cannot_have_locations/);
  const result = await listAppSettings(ctx(db),allow);
  const visual = (await result.json() as any).items.find((item:any)=>item.settingKey===key);
  assert.equal((await saveAppSetting(ctx(db,{...writableAppSetting(visual),value:true}),setting.id,allow)).status,200);
  assert.equal((await saveAppSetting(ctx(db,{...writableAppSetting(visual),isGlobal:false}),setting.id,allow)).status,400);
  assert.deepEqual(await resolveAppSetting(d1(db),TENANT,key,DENVER),{enabled:true,value:true,source:"custom"});
  db.exec("INSERT INTO tenants(id,slug,name) VALUES ('new-tenant','new','New')");
  assert.equal(db.prepare("SELECT is_global FROM app_settings WHERE tenant_id='new-tenant' AND setting_key=?").get(key)?.is_global,1);
  db.close();
});

test("theme migration preserves records, derives slugs, validates enum and color fields", () => {
  const db=makeDb();
  db.exec("INSERT INTO rate_card_themes(id,tenant_id,name,accent_color_2,button_color,text_color) VALUES ('theme-1','urban-cowboy','Mountain Lodge','#112233','#abcdef','#ABCDEF')");
  db.exec(read("migration-history/0001-0048/0002_rate_card_theme_fields.sql"));
  const row=db.prepare("SELECT * FROM rate_card_themes WHERE id='theme-1'").get() as any;
  assert.equal(row.slug_name,"mountain_lodge");
  assert.equal(row.accent_color,"#112233");
  assert.equal(row.button_style,"Filled");
  assert.equal(row.border_options,"None");
  assert.equal(row.desktop_overlay_position,"Normal");
  assert.equal(row.mobile_overlay_position,"Normal");
  assert.equal(row.is_default_theme,0);
  for (const [col,val] of [["button_color","blue"],["button_color","#12345G"],["text_color","123456"],["button_style","Solid"],["border_options","Dashed"],["desktop_overlay_position","Middle"],["mobile_overlay_position","Bottom"],["is_default_theme",2]]) {
    assert.throws(()=>db.prepare("UPDATE rate_card_themes SET "+col+"=? WHERE id='theme-1'").run(val));
  }
  db.exec("UPDATE rate_card_themes SET name='New Theme',button_style='Outline',border_options='Double Solid Line',desktop_overlay_position='High',mobile_overlay_position='Low',is_default_theme=1 WHERE id='theme-1'");
  assert.equal(db.prepare("SELECT slug_name FROM rate_card_themes WHERE id='theme-1'").get()?.slug_name,"new_theme");
  assert.throws(()=>db.exec("INSERT INTO rate_card_themes(id,tenant_id,name,is_default_theme) VALUES ('theme-2','urban-cowboy','Second',1)"),/UNIQUE/);
  assert.throws(()=>db.exec("INSERT INTO rate_card_themes(id,tenant_id,name,text_color) VALUES ('theme-3','urban-cowboy','Bad','#GGGGGG')"),/invalid_hex/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});

test("geographic consolidation preserves existing rule modes and legacy switch values", () => {
  const db=makeDb();
  db.exec(read("migration-history/0001-0048/0002_rate_card_theme_fields.sql"));
  db.exec("INSERT INTO rate_card_global_settings(tenant_id,configurable_rate_cards) VALUES ('urban-cowboy',1)");
  const columns=db.prepare("PRAGMA table_info(rates)").all();
  assert.ok(columns.some(c=>c.name==="id"));
  db.exec("INSERT INTO rates(id,tenant_id,name) VALUES ('rate-a','urban-cowboy','Rate A'),('rate-b','urban-cowboy','Rate B')");
  db.exec("INSERT INTO rate_card_configuration(tenant_id,rate_id) VALUES ('urban-cowboy','rate-a'),('urban-cowboy','rate-b')");
  db.exec("INSERT INTO rate_card_geographic_settings(tenant_id,rate_id,mode) VALUES ('urban-cowboy','rate-a','international_selected'),('urban-cowboy','rate-b','none')");
  db.exec("INSERT INTO rate_card_eligible_regions(tenant_id,rate_id,region) VALUES ('urban-cowboy','rate-a','asia'),('urban-cowboy','rate-a','canada')");
  db.exec(read("migration-history/0001-0048/0003_rate_geo_targets.sql"));
  const rule=(id:string)=>JSON.parse((db.prepare("SELECT value FROM app_settings WHERE target_table='rates' AND target_id=?").get(id) as any).value);
  assert.deepEqual(rule("rate-a"),{mode:"international_selected",regions:["asia","canada"]});
  assert.deepEqual(rule("rate-b"),{mode:"none",regions:[]});
  assert.equal(db.prepare("SELECT value FROM app_settings WHERE setting_key='booking.configurable_rate_cards' AND tenant_id='urban-cowboy'").get()?.value,"true");
  assert.equal(db.prepare("SELECT value FROM app_settings WHERE setting_key='booking.rate_geo_targeting' AND tenant_id='urban-cowboy'").get()?.value,"true");
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name IN ('rate_card_global_settings','rate_card_geographic_settings','rate_card_eligible_regions')").get()?.n,0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});

test("rate target catalog exactly matches required flags and protects global settings", async () => {
  const db=makeDb();
  db.exec(read("migration-history/0001-0048/0002_rate_card_theme_fields.sql"));
  db.exec(read("migration-history/0001-0048/0003_rate_geo_targets.sql"));
  const expected=[
    ["all","Worldwide",1,1,1],["asia","Region",0,0,1],["canada","Region",0,1,1],
    ["europe","Region",0,0,1],["international","Mega Region",0,1,1],
    ["mexico","Region",0,1,1],["north_america","Mega Region",0,1,1],
    ["united_states","Region",1,1,0]
  ];
  const actual=db.prepare("SELECT slug_name,geo_group,is_domestic,is_north_america,is_international FROM rate_geo_targets WHERE tenant_id='urban-cowboy' ORDER BY slug_name").all();
  assert.deepEqual(actual.map(r=>Object.values(r)),expected);
  assert.equal(db.prepare("SELECT count(*) AS n FROM rate_geo_targets t JOIN app_settings s ON s.tenant_id=t.tenant_id AND s.id=t.app_setting_id WHERE s.setting_key='booking.rate_geo_targeting' AND s.is_global=1").get()?.n,16);
  const id="rate-geo-targeting:urban-cowboy";
  assert.throws(()=>db.prepare("UPDATE app_settings SET is_global=0 WHERE id=?").run(id),/rate_card_global_boolean_required/);
  assert.throws(()=>db.prepare("UPDATE rate_geo_targets SET app_setting_id=? WHERE tenant_id='urban-cowboy' AND slug_name='all'").run("configurable-rate-cards:urban-cowboy"),/rate_geo_target_setting_required/);
  assert.throws(()=>db.exec("UPDATE rate_geo_targets SET geo_group='Country'"),/CHECK/);
  assert.throws(()=>db.exec("UPDATE rate_geo_targets SET is_international=2"),/CHECK/);
  assert.deepEqual(await resolveAppSetting(d1(db),TENANT,"booking.rate_geo_targeting",CATS),{enabled:true,value:false,source:"default"});
  db.exec("INSERT INTO tenants(id,slug,name) VALUES ('new-geo-tenant','new-geo','New Geography')");
  assert.equal(db.prepare("SELECT count(*) AS n FROM rate_geo_targets WHERE tenant_id='new-geo-tenant'").get()?.n,8);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});

test("policy consolidation preserves original policies and every rate assignment", () => {
  const db=makeDb();
  db.exec(read("migration-history/0001-0048/0002_rate_card_theme_fields.sql"));
  db.exec(read("migration-history/0001-0048/0003_rate_geo_targets.sql"));
  db.exec("INSERT INTO rates(id,tenant_id,name) VALUES ('rate-a','urban-cowboy','Rate A'),('rate-b','urban-cowboy','Rate B')");
  db.exec("INSERT INTO policies(id,tenant_id,type_id,name,active,sort_order,cancellation_penalty_window,cancellation_penalty_period_source_id,cancellation_full_forfeit_window,cancellation_full_forfeit_period_source_id) VALUES ('p','urban-cowboy','rate','Cancellation Policy',1,5,14,'a9907e83d9c4b7a0dd29301f0f99eaeb',5,'430cad6b7405352504dbf34e0d49da7c')");
  db.exec("INSERT INTO rate_policies(tenant_id,rate_id,policy_id,display_order) VALUES ('urban-cowboy','rate-a','p',3),('urban-cowboy','rate-b','p',4)");
  db.exec(read("migration-history/0001-0048/0004_policy_and_mews_collections.sql"));
  const rows=db.prepare("SELECT id,policy_id,policy_type,target_table,target_id,display_order,slug_name,enabled,is_global,sort,cancellation_penalty_timeline_id,cancellation_full_forfeit_timeline_id FROM policies ORDER BY target_id").all();
  assert.equal(rows.length,2);
  assert.equal(rows[0].id,"p");
  for(const [i,row] of rows.entries()){
    assert.equal(row.policy_id,"p");assert.equal(row.policy_type,"rate");assert.equal(row.target_table,"rates");
    assert.equal(row.target_id,i===0?"rate-a":"rate-b");assert.equal(row.display_order,i+3);
    assert.equal(row.slug_name,"cancellation_policy");assert.equal(row.enabled,1);assert.equal(row.is_global,0);assert.equal(row.sort,5);
    assert.equal(row.cancellation_penalty_timeline_id,"days");assert.equal(row.cancellation_full_forfeit_timeline_id,"days");
  }
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name='rate_policies'").get()?.n,0);
  assert.throws(()=>db.exec("UPDATE policies SET is_global=1 WHERE id='p'"),/invalid_policy_scope_or_reference/);
  assert.throws(()=>db.exec("UPDATE policies SET target_id='missing' WHERE id='p'"),/invalid_policy_scope_or_reference/);
  assert.throws(()=>db.exec("UPDATE policies SET cancellation_penalty_timeline_id='unknown' WHERE id='p'"),/FOREIGN KEY/);
  assert.throws(()=>db.exec("DELETE FROM rates WHERE id='rate-a'"),/policy_target_in_use|FOREIGN KEY/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});

test("Mews mapping vocabulary and member rate settings are referentially enforced", async () => {
  const db=makeDb();
  db.exec(read("migration-history/0001-0048/0002_rate_card_theme_fields.sql"));
  db.exec(read("migration-history/0001-0048/0003_rate_geo_targets.sql"));
  db.exec("INSERT INTO mews_mappings(id,tenant_id,location_id,type,mews_id,mews_name,internal_id,internal_name) VALUES ('mapping-1','urban-cowboy','catskills','rate','mews-rate','Rate','internal-rate','Internal Rate')");
  const original=db.prepare("SELECT * FROM mews_mappings").all();
  db.exec(read("migration-history/0001-0048/0004_policy_and_mews_collections.sql"));
  assert.deepEqual(db.prepare("SELECT * FROM mews_mappings").all(),original);
  const expected=["rate","room_type","space","extra","policy","amenity","feature","location","outlet","availability_block","company_contract","voucher"];
  assert.deepEqual(db.prepare("SELECT id FROM mews_data_collection ORDER BY sort_order").all().map(r=>r.id),expected);
  assert.deepEqual(db.prepare("SELECT name FROM policy_timeline ORDER BY sort_order").all().map(r=>r.name),["Hours","Days","Months","Full Commitment"]);
  for(const type of expected)db.prepare("UPDATE mews_mappings SET type=? WHERE id='mapping-1'").run(type);
  assert.throws(()=>db.exec("UPDATE mews_mappings SET type='not_a_collection'"),/FOREIGN KEY/);
  assert.throws(()=>db.exec("DELETE FROM mews_data_collection WHERE id='voucher'"),/FOREIGN KEY/);
  db.exec("INSERT INTO rates(id,tenant_id,name,promo_code,rate_access_code) VALUES ('rate-code','urban-cowboy','Rate Code','PROMO','ACCESS')");
  assert.equal(db.prepare("SELECT promo_code FROM rates WHERE id='rate-code'").get()?.promo_code,"PROMO");
  assert.equal(db.prepare("SELECT rate_access_code FROM rates WHERE id='rate-code'").get()?.rate_access_code,"ACCESS");
  assert.deepEqual(await resolveAppSetting(d1(db),TENANT,"booking.member_rates",CATS),{enabled:true,value:false,source:"default"});
  assert.throws(()=>db.exec("UPDATE app_settings SET is_global=0 WHERE setting_key='booking.member_rates'"),/member_rates_global_boolean_required/);
  db.exec("INSERT INTO tenants(id,slug,name) VALUES ('new-member-tenant','new-member','New Member')");
  assert.equal(db.prepare("SELECT count(*) AS n FROM app_settings WHERE tenant_id='new-member-tenant' AND setting_key='booking.member_rates'").get()?.n,1);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});
