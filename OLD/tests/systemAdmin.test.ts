import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {systemAdminRoute} from '../worker/system-admin.ts';
function setup(){
 const db=new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON; CREATE TABLE tenants(id TEXT PRIMARY KEY,slug TEXT,name TEXT); CREATE TABLE audit_logs(id TEXT PRIMARY KEY,actor TEXT,action TEXT,target_type TEXT,target_id TEXT,metadata_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP); CREATE TABLE amenity_registry_assertions(valid INTEGER CHECK(valid=1));');
 db.exec(readFileSync(new URL('../migration-history/0001-0048/0029_system_administration.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO tenants VALUES('a','a','Tenant A'); INSERT INTO system_users(id,email,external_subject,role_id) VALUES('owner','owner@example.com','owner','system_admin')");
 const binding={prepare(sql:string){let args:any[]=[];return {bind(...v:any[]){args=v;return this},async first(){return db.prepare(sql).get(...args)??null},async all(){return {results:db.prepare(sql).all(...args)}},async run(){return db.prepare(sql).run(...args)}}},async batch(stmts:any[]){db.exec('BEGIN');try{for(const s of stmts)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}};
 const admin=async()=>({systemRole:'system_admin',sub:'owner',email:'owner@example.com'} as any);
 const call=(path:string,method='GET',body?:unknown,auth=admin)=>systemAdminRoute(new Request('https://test/api/admin/'+path,{method,body:body===undefined?undefined:JSON.stringify(body)}),{DB:binding as any},auth);
 return {db,call};
}
test('system administration provisions, assigns, audits and rejects unsafe mutations',async()=>{
 const {db,call}=setup();try{
 assert.equal((await call('system-users','GET',undefined,async()=>({systemRole:'system_support'} as any))).status,403);
 const created=await call('system-users','POST',{email:'support@example.com',externalSubject:'support',displayName:'Support',roleId:'system_support',status:'active'});assert.equal(created.status,201);const {id}=await created.json() as any;
 assert.equal((await call('system-users/'+id+'/access','PUT',{assignments:[{tenantId:'a',accessMode:'read',permissionIds:['tenant.write']}]})).status,400);
 assert.equal((await call('system-users/'+id+'/access','PUT',{assignments:[{tenantId:'a',accessMode:'delegated',permissionIds:['tenant.read','tenant.write']}]})).status,200);
 assert.equal((await call('system-users/owner','PATCH',{status:'suspended'})).status,403);
 assert.equal((await call('system-users/'+id,'PATCH',{displayName:'Updated'})).status,200);
 assert.equal((await call('system-users/'+id,'PATCH',{email:'other@example.com'})).status,400);
 assert.equal((await call('system-users/'+id,'PATCH',{roleId:'system_admin'})).status,200);
 assert.equal(db.prepare('SELECT count(*) AS n FROM system_user_tenant_access').get()?.n,0);
 assert.equal((await call('system-users/audit')).status,200);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_logs').get()?.n,4);
 for(const p of ['system-roles','system-permissions','system-tenants','system-users'])assert.equal((await call(p)).status,200);
 }finally{db.close()}
});
