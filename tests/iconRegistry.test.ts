import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  checkIconDuplicates, createIcon, replaceIconSvg, createAmenityFeature, listIcons, serveIcon,
  setFeatureIcon, updateFeatureScope, updateIconScope, setIconStatus, validateSvg,
} from "../worker/icon-registry.ts";

import { listScopedAmenities, listRoomAmenityAssignments } from "../worker/d1.ts";
import { buildSnapshot } from "../worker/content-provider.ts";
import { amenitySnapshotRevision, getSnapshotPointer, saveAmenitySnapshotBatch } from "../worker/published-snapshots.ts";

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const MIGRATIONS = readdirSync(new URL("../migration-history/0001-0031/", import.meta.url)).filter(f=>f.endsWith(".sql")).sort();
const TENANT = "urban-cowboy";
const CATS = "6abc9142d98b325b2821ca23";
const DENVER = "6abd3af61c527fc4985231ee";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" d="M2 2 L20 20"/></svg>';
function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of MIGRATIONS.filter(f=>f<"0014_")) db.exec(read(`migration-history/0001-0031/${file}`));
  db.exec(read("seed.sql"));
  for (const file of MIGRATIONS.filter(f=>f>="0014_")) {
    const sql=read(`migration-history/0001-0031/${file}`);
    if (/^-- d1-migration: transaction-required$/m.test(sql)) {
      db.exec("BEGIN IMMEDIATE");
      try { db.exec(sql); db.exec("COMMIT"); }
      catch(e) {db.exec("ROLLBACK");throw e;}
    } else db.exec(sql);
  }
  // COW-151: align the archived 0001-0031 lineage with the production
  // (migration-history/0001-0048/) names the Worker targets. RENAME COLUMN/TABLE keeps foreign
  // keys, triggers and indexes consistent (SQLite >= 3.25).
  db.exec("ALTER TABLE amenity_feature_locations RENAME COLUMN amenities_features_id TO amenity_feature_id");
  db.exec("ALTER TABLE amenity_registry_revision RENAME TO amenity_registry_revisions");
  db.exec(read("migration-history/0001-0048/0028_system_content_categories.sql"));
  db.exec(read("migration-history/0001-0048/0030_correct_system_content_categories.sql"));
  db.exec(read("migration-history/0001-0048/0031_icon_category_consistency.sql"));
  db.exec(read("migration-history/0001-0048/0032_policy_content_category.sql"));
  db.exec(read("migration-history/0001-0048/0001_baseline.sql").match(/CREATE TABLE "audit_logs" \([\s\S]*?\);/)![0]);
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
const admin = async () => ({tenantId:TENANT, authorizedProperties: "all" as const, roles:["admin"],sub:"s",email:"admin@example.test"} as any);
const viewer = async () => ({tenantId:TENANT, authorizedProperties: "all" as const, roles:["viewer"],sub:"s",email:"viewer@example.test"} as any);
const forbidden = async () => new Response("forbidden", {status:403});
function ctx(db:DatabaseSync, body: unknown, requestMethod="POST") : any {
  return { env:{DB:d1(db),TENANT_ID:TENANT}, request:new Request("https://example.test/api/admin/icons",{
    method:requestMethod,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  }) };
}
function input(name="Copper Tub", overrides:Record<string,unknown>={}) {
  return {name,slug:name.toLowerCase().replaceAll(" ","-"),category:"other",svgContent:SVG,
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

test("SVG validation accepts exporter XML prologs and strips external DTD without resolving it", () => {
  const artwork = '<svg version="1.0" xmlns="http://www.w3.org/2000/svg" width="2400.000000pt" height="1792.000000pt" viewBox="0 0 2400 1792" preserveAspectRatio="xMidYMid meet"><g transform="translate(0,1792) scale(0.1,-0.1)" fill="#000000" stroke="none"><path d="M10 20 L30 40"/></g></svg>';
  const exported = `\uFEFF<?xml version="1.0" standalone="no"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 20010904//EN"\n "http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd">\n${artwork}`;
  const valid = validateSvg(exported);
  assert.ok(valid);
  assert.equal(valid.sanitized, artwork.replace(/ width="[^"]*" height="[^"]*"/, ""));
  assert.equal(valid.normalized, valid.sanitized);
  assert.equal(valid.viewBox, "0 0 2400 1792");
  assert.equal(validateSvg('<!DOCTYPE svg [<!ENTITY x "unsafe">]><svg></svg>'), null);
  assert.equal(validateSvg('<?xml version="1.0"?><svg><script/></svg>'), null);
});

test("exported SVG uploads store only the sanitized SVG document", async () => {
  const db = makeDb();
  const artwork = '<svg version="1.0" xmlns="http://www.w3.org/2000/svg" width="2400.000000pt" height="1792.000000pt" viewBox="0 0 2400 1792" preserveAspectRatio="xMidYMid meet"><g transform="translate(0,1792) scale(0.1,-0.1)" fill="#000000" stroke="none"><path d="M10 20 L30 40"/></g></svg>';
  const exported = `<?xml version="1.0" standalone="no"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 20010904//EN"\n "http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd">\n${artwork}`;
  const response = await createIcon(ctx(db, input("Pendleton Thunderbird", { svgContent: exported })), admin);
  assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
  const id = (await response.json() as any).id;
  const stored = db.prepare("SELECT svg_content,view_box FROM icons WHERE id=?").get(id) as any;
  assert.equal(stored.svg_content, validateSvg(artwork)?.sanitized);
  assert.equal(stored.view_box, "0 0 2400 1792");
  assert.equal((await checkIconDuplicates(d1(db), TENANT, "Pendleton Thunderbird", exported)).matches[0].matchType, "exact_svg");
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
  const retry=await createIcon(ctx(db,input("Icon B",{confirmUnique:true})),admin);
  assert.equal(retry.status,409);
  const differentSvg=SVG.replace("L20 20","L19 19");
  const unique=await createIcon(ctx(db,input("Icon B",{confirmUnique:true,svgContent:differentSvg})),admin);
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
  assert.equal(await served.text(),differentSvg);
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
  db.exec("INSERT INTO tenants(id,slug,name) VALUES('foreign-tenant','foreign-tenant','Foreign'); INSERT INTO locations(id,tenant_id,slug,name) VALUES('foreign-id','foreign-tenant','foreign','Foreign');");
  assert.throws(()=>db.prepare("INSERT INTO user_locations(tenant_id,user_id,location_id) VALUES(?,?,?)").run(TENANT,"u1","foreign-id"),/FOREIGN KEY/);
  db.prepare("UPDATE users SET is_global=1 WHERE id='u1'").run();
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM user_locations WHERE user_id='u1'").get() as any).n,0);
  assert.throws(()=>db.prepare("INSERT INTO user_locations(tenant_id,user_id,location_id) VALUES(?,?,?)").run(TENANT,"u1",CATS),/global_user_cannot_have_locations/);
  assert.throws(()=>db.prepare(`INSERT INTO users(id,tenant_id,auth_provider,external_subject,email) VALUES ('u2',?,?,?,?)`)
    .run(TENANT,"cloudflare_access","subject-1","different@example.com"),/UNIQUE/);
  assert.throws(()=>db.prepare(`INSERT INTO users(id,tenant_id,auth_provider,external_subject,email) VALUES ('u3',?,?,?,?)`)
    .run(TENANT,"cloudflare_access","subject-3","person@example.com"),/UNIQUE/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  db.close();
});


test("new amenities/features can be created and their icon upload linked automatically", async () => {
  const db=makeDb();
  // Historical icon fixture predates the baseline reference tables. Mirror the
  // actual baseline tables and trigger's tenant defaults for this legacy test.
  const baseline=read("migration-history/0001-0048/0001_baseline.sql");
  for(const table of ["amenity_feature_categories","amenity_feature_types"]) {
    const start=baseline.indexOf('CREATE TABLE "'+table+'"');
    db.exec(baseline.slice(start,baseline.indexOf(");",start)+2));
  }
  db.prepare("INSERT INTO amenity_feature_categories(tenant_id,id,name) VALUES (?,'rooms','Rooms')").run(TENANT);
  db.prepare("INSERT INTO amenity_feature_types(tenant_id,id,name) VALUES (?,'feature','Feature'),(?,'amenity','Amenity')").run(TENANT,TENANT);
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
  // COW-151 review: unknown category/type codes must be rejected against the
  // tenant lookup records — without inserting the feature.
  const badCategory=await createAmenityFeature(ctx(db,{
    name:"Bad Category",slug:"bad-category",typeId:"feature",categoryId:"nonexistent",isGlobal:true,locationIds:[],
  }),admin);
  assert.equal(badCategory.status,400);
  assert.equal((await badCategory.json() as any).error,"invalid_feature_reference");
  const badType=await createAmenityFeature(ctx(db,{
    name:"Bad Type",slug:"bad-type",typeId:"nonexistent",categoryId:"rooms",isGlobal:true,locationIds:[],
  }),admin);
  assert.equal(badType.status,400);
  assert.equal((await badType.json() as any).error,"invalid_feature_reference");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM amenities_features WHERE slug IN ('bad-category','bad-type')").get() as any).n,0);
  db.close();
});


test("saving feature scope preserves retained location overrides and enabled state", async () => {
  const db = makeDb();
  const feature = (db.prepare("SELECT id FROM amenities_features a WHERE tenant_id=? AND icon_id IS NULL AND NOT EXISTS(SELECT 1 FROM room_type_amenities ra WHERE ra.amenity_id=a.id) LIMIT 1").get(TENANT) as any).id;
  await updateFeatureScope(ctx(db, {isGlobal:false, locationIds:[CATS]}, "PATCH"), feature, admin);
  db.prepare("UPDATE amenity_feature_locations SET enabled=0, overrides_json=? WHERE tenant_id=? AND amenity_feature_id=? AND location_id=?").run(JSON.stringify({short_name:"Local"}), TENANT, feature, CATS);
  const response = await updateFeatureScope(ctx(db, {isGlobal:false, locationIds:[CATS,DENVER]}, "PATCH"), feature, admin);
  assert.equal(response.status, 200);
  const row = db.prepare("SELECT enabled,overrides_json FROM amenity_feature_locations WHERE tenant_id=? AND amenity_feature_id=? AND location_id=?").get(TENANT,feature,CATS) as any;
  assert.equal(row.enabled, 0);
  assert.deepEqual(JSON.parse(row.overrides_json), {short_name:"Local"});
  assert.equal(db.prepare("SELECT count(*) AS n FROM amenity_feature_locations WHERE tenant_id=? AND amenity_feature_id=?").get(TENANT,feature)?.n, 2);
  db.close();
});


test("scoped catalog and room icon reads preserve editable local paths and enforce location", async () => {
  const db=makeDb();
  const feature=(db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? LIMIT 1").get(TENANT) as any).id;
  const legacyPath="assets/icons/icons-simple/marshall_speaker.svg";
  db.prepare("UPDATE amenities_features SET image_path=? WHERE id=?").run(legacyPath,feature);
  const local=await updateFeatureScope(ctx(db,{isGlobal:false,locationIds:[CATS]},"PATCH"),feature,admin);
  assert.equal(local.status,200);
  const created=await createIcon(ctx(db,input("Scoped test",{isGlobal:false,locationIds:[CATS],amenitiesFeaturesId:feature})),admin);
  assert.equal(created.status,201);
  const {id}=await created.json() as any;
  const api=d1(db);
  assert.equal((await listScopedAmenities(api,{tenantId:TENANT})).some(row=>row.id===feature),false);
  assert.equal((await listScopedAmenities(api,{tenantId:TENANT,locationId:DENVER})).some(row=>row.id===feature),false);
  assert.equal((await listScopedAmenities(api,{tenantId:TENANT,locationId:CATS})).find(row=>row.id===feature)?.imagePath,`api/icons/${id}.svg?location=${CATS}`);
  assert.equal((await listScopedAmenities(api,{tenantId:TENANT},true)).find(row=>row.id===feature)?.imagePath,legacyPath);
  db.close();
});

test("scope edits cannot strand room assignments and assignment writes reject ineligible locations", async () => {
  const db=makeDb();
  const assigned=db.prepare("SELECT ra.amenity_id,ra.room_type_id FROM room_type_amenities ra JOIN room_types rt ON rt.id=ra.room_type_id WHERE rt.location_id=? LIMIT 1").get(CATS) as any;
  const deny=await updateFeatureScope(ctx(db,{isGlobal:false,locationIds:[DENVER]},"PATCH"),assigned.amenity_id,admin);
  assert.equal(deny.status,409);
  assert.equal(db.prepare("SELECT is_global FROM amenities_features WHERE id=?").get(assigned.amenity_id)?.is_global,1);
  const local=await updateFeatureScope(ctx(db,{isGlobal:false,locationIds:[CATS]},"PATCH"),assigned.amenity_id,admin);
  assert.equal(local.status,200);
  db.prepare("INSERT INTO room_types(id,tenant_id,mews_room_category_id,name,slug) VALUES('no-location',?,'no-location-mews','No Location','no-location')").run(TENANT);
  assert.throws(()=>db.prepare("INSERT INTO room_type_amenities(room_type_id,amenity_id,display_order,excluded) VALUES('no-location',?,0,0)").run(assigned.amenity_id),/amenity_not_available_for_room/);
  const globalFeature=(db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? AND is_global=1 LIMIT 1").get(TENANT) as any).id;
  const icon=await createIcon(ctx(db,input("Global room icon",{amenitiesFeaturesId:globalFeature})),admin);
  assert.equal(icon.status,201);
  const {id}=await icon.json() as any;
  db.prepare("INSERT INTO room_type_amenities(room_type_id,amenity_id,display_order,excluded) VALUES('no-location',?,0,0)").run(globalFeature);
  assert.equal((await listRoomAmenityAssignments(d1(db),TENANT,"no-location",true))[0].imagePath,`api/icons/${id}.svg`);
  db.close();
});

test("a concurrent icon scope change cannot commit an incompatible feature link", async () => {
  const db=makeDb();
  const feature=(db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? LIMIT 1").get(TENANT) as any).id;
  assert.equal((await updateFeatureScope(ctx(db,{isGlobal:false,locationIds:[CATS]},"PATCH"),feature,admin)).status,200);
  const created=await createIcon(ctx(db,input("Concurrent icon")),admin);
  const {id}=await created.json() as any;
  const request=ctx(db,{iconId:id},"PATCH");
  const batch=request.env.DB.batch.bind(request.env.DB);
  let inject=true;
  request.env.DB.batch=async(statements:any[])=>{
    if(inject){inject=false;db.prepare("UPDATE icons SET is_global=0 WHERE id=?").run(id);db.prepare("INSERT INTO icon_locations(tenant_id,icon_id,location_id) VALUES(?,?,?)").run(TENANT,id,DENVER);}
    return batch(statements);
  };
  const response=await setFeatureIcon(request,feature,admin);
  assert.equal(response.status,409);
  assert.equal(db.prepare("SELECT icon_id FROM amenities_features WHERE id=?").get(feature)?.icon_id,null);
  db.close();
});

test("snapshot pair publication is atomic and rejects stale source generations", async () => {
  const db=makeDb(), api=d1(db), scope={tenantId:TENANT};
  const entries=async(name:string)=>Promise.all((["amenities","roomAmenities"] as const).map(async collection=>({collection,built:await buildSnapshot(collection,[{id:"test",collection,payload:{name}}])})));
  const before=await amenitySnapshotRevision(api);
  const original=await entries("Original");
  await saveAmenitySnapshotBatch(api,scope,before,original);
  db.prepare("UPDATE amenities_features SET name=name||' updated' WHERE id=(SELECT id FROM amenities_features LIMIT 1)").run();
  const current=await amenitySnapshotRevision(api);
  const newer=await entries("Newer");
  await saveAmenitySnapshotBatch(api,scope,current,newer);
  await assert.rejects(()=>saveAmenitySnapshotBatch(api,scope,before,original),/CHECK constraint/);
  const bad=await entries("Broken");
  bad[1].built.version=newer[1].built.version;
  await assert.rejects(()=>saveAmenitySnapshotBatch(api,scope,current,bad),/CHECK constraint/);
  for(const entry of newer) assert.equal((await getSnapshotPointer(api,scope,entry.collection))?.currentVersion,entry.built.version);
  assert.equal(db.prepare("SELECT count(*) AS n FROM published_snapshots WHERE version=?").get(bad[0].built.version)?.n,0);
  db.close();
});

const seedIcon = (db: DatabaseSync, id: string, name: string, category: string, status: string) => {
  db.prepare("INSERT OR IGNORE INTO sys_content_categories(id,code,name,sort_order) VALUES(?,?,?,100)").run(category,category,category);
  const hash = createHash("sha256").update(id).digest("hex");
  const categoryId = (db.prepare("SELECT id FROM sys_content_categories WHERE code=?").get(category) as any).id;
  db.prepare(`INSERT INTO icons(id,tenant_id,name,slug,category,category_id,svg_content,svg_hash,normalized_svg_hash,status)
     VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id,TENANT,name,id,category,categoryId,SVG,hash,hash,status);
  return id;
};
const listCtx = (db: DatabaseSync, query = "") => ({
  request: new Request(`https://example.test/api/admin/icons${query}`),
  env: { DB: d1(db) } as any,
});

test("listIcons filters by category and exposes a full category facet", async () => {
  const db = makeDb();
  seedIcon(db, "icon-a", "Icon A", "property", "active");
  seedIcon(db, "icon-b", "Icon B", "rooms", "active");
  seedIcon(db, "icon-inactive", "Inactive Icon", "other", "inactive");

  const cats = await listIcons(listCtx(db, "?category=property"), viewer);
  assert.equal(cats.status, 200);
  const catsJson = await cats.json() as any;
  assert.deepEqual(catsJson.items.map((item: any) => item.id), ["icon-a"]);
  // Viewers only see categories from active icons they can access.
  assert.deepEqual(catsJson.categories.map((c:any)=>c.code), ["property", "rooms"]);

  const rooms = await listIcons(listCtx(db, "?category=rooms"), viewer);
  assert.deepEqual((await rooms.json() as any).items.map((item: any) => item.id), ["icon-b"]);

  // Omitted category/status keeps the guest-safe active-only default.
  const defaults = await listIcons(listCtx(db), viewer);
  assert.deepEqual((await defaults.json() as any).items.map((item: any) => item.id).sort(), ["icon-a", "icon-b"]);

  // Admins can see categories across all statuses for the picker.
  const adminView = await listIcons(listCtx(db, "?status=all"), admin);
  assert.deepEqual(((await adminView.json() as any).categories).map((c:any)=>c.code).sort(), ["location", "other", "outlet", "policy", "property", "rooms"]);
  db.close();
});

test("listIcons supports status filters including all and rejects invalid filters", async () => {
  const db = makeDb();
  seedIcon(db, "icon-active", "Active", "other", "active");
  seedIcon(db, "icon-inactive", "Inactive", "other", "inactive");
  seedIcon(db, "icon-archived", "Archived", "other", "archived");

  for (const [query, expected] of [
    ["", ["icon-active"]],
    ["?status=active", ["icon-active"]],
    ["?status=inactive", ["icon-inactive"]],
    ["?status=archived", ["icon-archived"]],
    ["?status=all", ["icon-active", "icon-archived", "icon-inactive"]],
  ] as const) {
    const response = await listIcons(listCtx(db, query), admin);
    assert.equal(response.status, 200, query);
    assert.deepEqual((await response.json() as any).items.map((item: any) => item.id).sort(), [...expected]);
  }

  // Viewers may not request non-active status filters.
  for (const query of ["?status=inactive", "?status=archived", "?status=all"]) {
    const response = await listIcons(listCtx(db, query), viewer);
    assert.equal(response.status, 403, query);
  }
  // Viewer default/active remains allowed.
  assert.equal((await listIcons(listCtx(db, "?status=active"), viewer)).status, 200);

  const badCategory = await listIcons(listCtx(db, "?category="), viewer);
  assert.equal(badCategory.status, 400);
  assert.equal((await badCategory.json() as any).error, "invalid_category");
  const longCategory = await listIcons(listCtx(db, `?category=${"x".repeat(101)}`), viewer);
  assert.equal(longCategory.status, 400);
  const badStatus = await listIcons(listCtx(db, "?status=unknown"), admin);
  assert.equal(badStatus.status, 400);
  assert.equal((await badStatus.json() as any).error, "invalid_status");
  db.close();
});

test("category facet includes global icons when a property is selected", async () => {
  const db = makeDb();
  seedIcon(db, "global-icon", "Global", "other", "active");
  seedIcon(db, "local-icon", "Local", "rooms", "active");
  db.prepare("UPDATE icons SET is_global=0 WHERE id=?").run("local-icon");
  db.prepare("INSERT INTO icon_locations(tenant_id,icon_id,location_id) VALUES(?,?,?)").run(TENANT, "local-icon", CATS);
  const response = await listIcons(listCtx(db, `?location=${CATS}&status=all`), admin);
  assert.equal(response.status, 200);
  const json = await response.json() as any;
  assert.deepEqual(json.categories.map((c:any)=>c.code).sort(), ["location", "other", "outlet", "policy", "property", "rooms"]);
  assert.deepEqual(json.items.map((item: any) => item.id).sort(), ["global-icon", "local-icon"]);
  db.close();
});

test("setIconStatus retires an unlinked icon and rejects invalid or unauthorized writes", async () => {
  const db = makeDb();
  const id = seedIcon(db, "icon-retire", "Retire", "other", "active");

  const forbiddenResponse = await setIconStatus(ctx(db, { status: "inactive" }, "PATCH"), id, forbidden);
  assert.equal(forbiddenResponse.status, 403);
  assert.equal((db.prepare("SELECT status FROM icons WHERE id=?").get(id) as any).status, "active");

  const ok = await setIconStatus(ctx(db, { status: "inactive" }, "PATCH"), id, admin);
  assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()));
  const body = await ok.json() as any;
  assert.equal(body.id, id);
  assert.equal(body.status, "inactive");
  assert.equal((db.prepare("SELECT status FROM icons WHERE id=?").get(id) as any).status, "inactive");

  assert.equal((await setIconStatus(ctx(db, { status: "inactive" }, "PATCH"), "missing", admin)).status, 404);
  assert.equal((await setIconStatus(ctx(db, { status: "archived", extra: true }, "PATCH"), id, admin)).status, 400);
  db.close();
});

test("an icon linked to a feature cannot be retired or archived", async () => {
  const db = makeDb();
  const feature = (db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? LIMIT 1").get(TENANT) as any).id;
  const id = seedIcon(db, "icon-linked", "Linked", "other", "active");
  db.prepare("UPDATE amenities_features SET icon_id=? WHERE tenant_id=? AND id=?").run(id, TENANT, feature);
  const response = await setIconStatus(ctx(db, { status: "archived" }, "PATCH"), id, admin);
  assert.equal(response.status, 409);
  assert.equal((await response.json() as any).error, "icon_linked_to_features");
  assert.equal((db.prepare("SELECT status FROM icons WHERE id=?").get(id) as any).status, "active");
  db.close();
});

test("a concurrent feature link cannot commit while an icon is being retired", async () => {
  const db = makeDb();
  const feature = (db.prepare("SELECT id FROM amenities_features WHERE tenant_id=? LIMIT 1").get(TENANT) as any).id;
  const id = seedIcon(db, "icon-race", "Race", "other", "active");
  const request = ctx(db, { status: "inactive" }, "PATCH");
  const batch = request.env.DB.batch.bind(request.env.DB);
  let inject = true;
  request.env.DB.batch = async (statements: any[]) => {
    if (inject) {
      inject = false;
      // Simulate a concurrent link committed before the retirement batch executes.
      db.prepare("UPDATE amenities_features SET icon_id=?1 WHERE tenant_id=?2 AND id=?3").run(id, TENANT, feature);
    }
    return batch(statements);
  };
  const response = await setIconStatus(request, id, admin);
  assert.equal(response.status, 409);
  assert.equal((await response.json() as any).error, "icon_linked_to_features");
  assert.equal((db.prepare("SELECT status FROM icons WHERE id=?").get(id) as any).status, "active");
  db.close();
});

test("non-active icons are not served on the public endpoint", async () => {
  const db = makeDb();
  const id = seedIcon(db, "icon-archived", "Archived", "other", "archived");
  const served = await serveIcon({
    request: new Request(`https://example.test/api/icons/${id}.svg`),
    env: { DB: d1(db), TENANT_ID: TENANT } as any,
  }, id);
  assert.equal(served.status, 404);
  db.close();
});

 test("responsive SVG optimization preserves child dimensions and geometry", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">\n<rect width="100" height="200"/><path d="M 0  0\n L 100 200"/></svg>';
  const result = validateSvg(svg)!;
  assert.ok(result);
  assert.equal(result.viewBox, "0 0 1200 1200");
  assert.ok(!result.sanitized.split(">")[0].includes("width="));
  assert.ok(result.sanitized.includes('<rect width="100" height="200"/>'));
  assert.ok(result.sanitized.includes('d="M 0 0 L 100 200"'));
  assert.equal(validateSvg(result.sanitized)?.sanitized, result.sanitized);
  assert.equal(validateSvg(svg.replace('0 0 1200 1200', '0 0 0 1200')), null);
});


test("SVG replacement preserves identity, rejects stale writes and duplicates, and audits the change", async()=>{
  const db=makeDb();
  const created=await createIcon(ctx(db,input()),admin);
  assert.equal(created.status,201);
  const {id}=await created.json() as any;
  const before=db.prepare("SELECT * FROM icons WHERE id=?").get(id) as any;
  const next=SVG.replace("M2 2 L20 20","M3 3 L18 18");
  const request=(svgContent:string,expectedHash=before.svg_hash)=>ctx(db,{svgContent,expectedHash},"PUT");
  assert.equal((await replaceIconSvg(request(next),id,forbidden)).status,403);
  assert.equal((await replaceIconSvg(request(next,"0".repeat(64)),id,admin)).status,409);
  assert.equal((await replaceIconSvg(request("<svg><script/></svg>"),id,admin)).status,400);
  const result=await replaceIconSvg(request(next),id,admin);
  assert.equal(result.status,200);
  const after=db.prepare("SELECT * FROM icons WHERE id=?").get(id) as any;
  assert.equal(after.slug,before.slug);assert.equal(after.category_id,before.category_id);assert.equal(after.is_global,before.is_global);assert.notEqual(after.svg_hash,before.svg_hash);
  assert.equal(after.svg_content,validateSvg(next)?.sanitized);
  assert.equal((db.prepare("SELECT count(*) n FROM audit_logs WHERE target_id=? AND action='icon_svg_replaced'").get(id) as any).n,1);
  assert.equal((await replaceIconSvg(request(SVG),id,admin)).status,409);
  const other=SVG.replace("M2 2 L20 20","M4 4 L16 16");
  assert.equal((await createIcon(ctx(db,input("Other artwork",{svgContent:other})),admin)).status,201);
  assert.equal((await replaceIconSvg(request(other,after.svg_hash),id,admin)).status,409);
  const response=await serveIcon({env:{DB:d1(db),TENANT_ID:TENANT},request:new Request("https://example.test/icon",{headers:{"If-None-Match":`"${before.svg_hash}"`}})} as any,id);
  assert.equal(response.status,200);assert.equal(response.headers.get("ETag"),`"${after.svg_hash}"`);
});
