import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  checkIconDuplicates, createIcon, createAmenityFeature, listIcons, serveIcon,
  setFeatureIcon, updateFeatureScope, updateIconScope, validateSvg,
} from "../worker/icon-registry.ts";

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const MIGRATIONS = readdirSync(new URL("../migrations/", import.meta.url)).filter(f=>f.endsWith(".sql")).sort();
const TENANT = "urban-cowboy";
const CATS = "6abc9142d98b325b2821ca23";
const DENVER = "6abd3af61c527fc4985231ee";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" d="M2 2 L20 20"/></svg>';
function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of MIGRATIONS.filter(f=>f<"0014_")) db.exec(read(`migrations/${file}`));
  db.exec(read("seed.sql"));
  for (const file of MIGRATIONS.filter(f=>f>="0014_")) {
    const sql=read(`migrations/${file}`);
    if (/^-- d1-migration: transaction-required$/m.test(sql)) {
      db.exec("BEGIN IMMEDIATE");
      try { db.exec(sql); db.exec("COMMIT"); }
      catch(e) {db.exec("ROLLBACK");throw e;}
    } else db.exec(sql);
  }
  return db;
}
function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let args: any[]=[];
      return {
        bind(...values: any[]) { args=values;return this; },
        async first() {return db.prepare(sql).get(...args) ?? null;},
        async all() {return {results:db.prepare(sql).all(...args)};},
        async run() {db.prepare(sql).run(...args);return {success:true};},
      };
    },
    async batch(statements: any[]) {
      db.exec("BEGIN IMMEDIATE");
      try {for(const statement of statements) await statement.run(); db.exec("COMMIT");}
      catch(e){db.exec("ROLLBACK");throw e;}
      return [];
    },
  };
}
const admin = async () => ({tenantId:TENANT, roles:["admin"],sub:"s",email:"admin@example.test"} as any);
const viewer = async () => ({tenantId:TENANT, roles:["viewer"],sub:"s",email:"viewer@example.test"} as any);
const forbidden = async () => new Response("forbidden", {status:403});
function ctx(db:DatabaseSync, body: unknown, requestMethod="POST") : any {
  return { env:{DB:d1(db),TENANT_ID:TENANT}, request:new Request("https://example.test/api/admin/icons",{
    method:requestMethod,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  }) };
}
function input(name="Copper Tub", overrides:Record<string,unknown>={}) {
  return {name,slug:name.toLowerCase().replaceAll(" ","-"),category:"amenities",svgContent:SVG,
    isGlobal:true,locationIds:[],...overrides};
}

test("SVG validation rejects executable markup and external resources", () => {
  assert.ok(validateSvg(SVG));
  for(const invalid of [
    '<svg onload="alert(1)"></svg>',
    '<svg><script>alert(1)</script></svg>',
    '<svg><image href="https://example.org/p.png"/></svg>',
    '<svg><path style="fill:url(https://example.org/x)"/></svg>',
    '<svg><foreignObject/></svg>',
  ]) assert.equal(validateSvg(invalid),null,invalid);
});

test("upload requires explicit duplicate confirmation; confirmed upload updates linked IDs", async () => {
  const db=makeDb();
  const feature = db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? LIMIT 1").get(TENANT) as {id:string};
  assert.ok(feature.id);
  const first=await createIcon(ctx(db,input("Icon A",{amenitiesFeaturesId:feature.id})),admin);
  assert.equal(first.status,201,JSON.stringify(await first.clone().json()));
  const firstId=(await first.json() as any).id;
  assert.equal(db.prepare("SELECT icon_id FROM amenities_features WHERE id=?").get(feature.id)?.icon_id,firstId);
  const refs=db.prepare("SELECT linked_ids FROM icons WHERE id=?").get(firstId) as any;
  assert.deepEqual(JSON.parse(refs.linked_ids),{amenities_features:[feature.id]});
  const duplicate=await createIcon(ctx(db,input("Icon B")),admin);
  assert.equal(duplicate.status,409);
  assert.equal((await duplicate.json() as any).matches[0].matchType,"exact_svg");
  assert.equal((await checkIconDuplicates(d1(db),TENANT,"Icon B",SVG)).matches.length,1);
  const unique=await createIcon(ctx(db,input("Icon B",{confirmUnique:true})),admin);
  assert.equal(unique.status,201);
  const firstAfter=db.prepare("SELECT linked_ids FROM icons WHERE id=?").get(firstId) as any;
  assert.deepEqual(JSON.parse(firstAfter.linked_ids),{amenities_features:[feature.id]});
  const secondId=(await unique.json() as any).id;
  const link=await setFeatureIcon(ctx(db,{iconId:secondId},"PATCH"),feature.id,admin);
  assert.equal(link.status,200);
  assert.deepEqual(JSON.parse((db.prepare("SELECT linked_ids FROM icons WHERE id=?").get(firstId) as any).linked_ids),{});
  assert.deepEqual(JSON.parse((db.prepare("SELECT linked_ids FROM icons WHERE id=?").get(secondId) as any).linked_ids),{amenities_features:[feature.id]});
  const served=await serveIcon({request:new Request(`https://example.test/api/icons/${secondId}.svg`),env:{DB:d1(db),TENANT_ID:TENANT} as any},secondId);
  assert.equal(served.status,200);
  assert.equal(await served.text(),SVG);
  assert.equal((await listIcons({request:new Request("https://example.test/api/admin/icons"),env:{DB:d1(db)} as any},viewer)).status,200);
  assert.equal((await createIcon(ctx(db,input("Icon C")),forbidden)).status,403);
  db.close();
});

test("property-scoped icons, features and user locations enforce tenant and global rules", async () => {
  const db=makeDb();
  const feature=(db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? LIMIT 1").get(TENANT) as any).id;
  const featureLocal=await updateFeatureScope(ctx(db,{isGlobal:false,locationIds:[CATS]},"PATCH"),feature,admin);
  assert.equal(featureLocal.status,200);
  const created=await createIcon(ctx(db,input("Local Icon",{isGlobal:false,locationIds:[CATS],amenitiesFeaturesId:feature})),admin);
  assert.equal(created.status,201,JSON.stringify(await created.clone().json()));
  const iconId=(await created.json() as any).id;
  const denyOther=await updateIconScope(ctx(db,{isGlobal:false,locationIds:[DENVER]},"PATCH"),iconId,admin);
  assert.equal(denyOther.status,409);
  const enableGlobalFeature=await updateFeatureScope(ctx(db,{isGlobal:true,locationIds:[]},"PATCH"),feature,admin);
  assert.equal(enableGlobalFeature.status,400);
  const scopedResult=await listIcons({request:new Request(`https://example.test/api/admin/icons?location=${DENVER}`),env:{DB:d1(db)} as any},viewer);
  assert.equal((await scopedResult.json() as any).items.some((x:any)=>x.id===iconId),false);
  const served=await serveIcon({request:new Request(`https://example.test/api/icons/${iconId}.svg?location=${DENVER}`),env:{DB:d1(db),TENANT_ID:TENANT} as any},iconId);
  assert.equal(served.status,404);
  const local=await serveIcon({request:new Request(`https://example.test/api/icons/${iconId}.svg?location=${CATS}`),env:{DB:d1(db),TENANT_ID:TENANT} as any},iconId);
  assert.equal(local.status,200);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});

test("users are tenant-scoped, unique by provider subject and email, with global/location controls",()=>{
  const db=makeDb();
  db.prepare(`INSERT INTO users(id,tenant_id,auth_provider,external_subject,email,display_name,role,status)
     VALUES ('u1',?,'cloudflare_access','subject-1','person@example.com','Person','editor','active')`).run(TENANT);
  db.prepare("INSERT INTO user_locations(tenant_id,user_id,location_id) VALUES(?,?,?)").run(TENANT,"u1",CATS);
  assert.throws(()=>db.prepare("INSERT INTO user_locations(tenant_id,user_id,location_id) VALUES(?,?,?)").run(TENANT,"u1","foreign-id"),/FOREIGN KEY/);
  db.prepare("UPDATE users SET is_global=1 WHERE id='u1'").run();
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM user_locations WHERE user_id='u1'").get() as any).n,0);
  assert.throws(()=>db.prepare("INSERT INTO user_locations(tenant_id,user_id,location_id) VALUES(?,?,?)").run(TENANT,"u1",CATS),/global_user_cannot_have_locations/);
  assert.throws(()=>db.prepare(`INSERT INTO users(id,tenant_id,auth_provider,external_subject,email) VALUES ('u2',?,?,?,?)`)
    .run(TENANT,"cloudflare_access","subject-1","different@example.com"),/UNIQUE/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});


test("new amenities/features can be created and their icon upload linked automatically", async () => {
  const db=makeDb();
  const created=await createAmenityFeature(ctx(db,{
    name:"Copper Tub Test",slug:"copper-tub-test",typeId:"feature",categoryId:"rooms",isGlobal:true,locationIds:[],
  }),admin);
  assert.equal(created.status,201,JSON.stringify(await created.clone().json()));
  const featureId=(await created.json() as any).id;
  const upload=await createIcon(ctx(db,input("Unique Copper Tub",{
    amenitiesFeaturesId:featureId,svgContent:'<svg viewBox="0 0 24 24"><rect x="2" y="2" width="18" height="18"/></svg>',
  })),admin);
  assert.equal(upload.status,201,JSON.stringify(await upload.clone().json()));
  const iconId=(await upload.json() as any).id;
  assert.equal((db.prepare("SELECT icon_id FROM amenities_features WHERE id=?").get(featureId) as any).icon_id,iconId);
  assert.deepEqual(JSON.parse((db.prepare("SELECT linked_ids FROM icons WHERE id=?").get(iconId) as any).linked_ids),
    {amenities_features:[featureId]});
  assert.equal((await createAmenityFeature(ctx(db,{
    name:"Second",slug:"copper-tub-test",typeId:"amenity",categoryId:"rooms",isGlobal:true,locationIds:[],
  }),admin)).status,409);
  db.close();
});


test("saving feature scope preserves retained location overrides and enabled state", async () => {
  const db = makeDb();
  const feature = (db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? AND icon_id IS NULL LIMIT 1").get(TENANT) as any).id;
  await updateFeatureScope(ctx(db, {isGlobal:false, locationIds:[CATS]}, "PATCH"), feature, admin);
  db.prepare("UPDATE amenity_feature_locations SET enabled=0, overrides_json=? WHERE tenant_id=? AND amenities_features_id=? AND location_id=?").run(JSON.stringify({short_name:"Local"}), TENANT, feature, CATS);
  const response = await updateFeatureScope(ctx(db, {isGlobal:false, locationIds:[CATS,DENVER]}, "PATCH"), feature, admin);
  assert.equal(response.status, 200);
  const row = db.prepare("SELECT enabled,overrides_json FROM amenity_feature_locations WHERE tenant_id=? AND amenities_features_id=? AND location_id=?").get(TENANT,feature,CATS) as any;
  assert.equal(row.enabled, 0);
  assert.deepEqual(JSON.parse(row.overrides_json), {short_name:"Local"});
  assert.equal(db.prepare("SELECT count(*) AS n FROM amenity_feature_locations WHERE tenant_id=? AND amenities_features_id=?").get(TENANT,feature)?.n, 2);
  db.close();
});
