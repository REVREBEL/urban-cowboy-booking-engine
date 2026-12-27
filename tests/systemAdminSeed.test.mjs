import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { seedEmails, seedSystemAdmins } from '../scripts/lib/system-admin-seed.mjs';
test('seed preserves existing identity, status and role on replay',async()=>{
 const db=new DatabaseSync(':memory:');try{db.exec('CREATE TABLE tenants(id TEXT PRIMARY KEY); CREATE TABLE audit_logs(id TEXT PRIMARY KEY,actor TEXT,action TEXT,target_type TEXT,target_id TEXT,metadata_json TEXT);');db.exec(readFileSync(new URL('../migration-history/0001-0048/0029_system_administration.sql',import.meta.url),'utf8'));const client={executeSql:async sql=>db.exec(sql)};const emails=seedEmails(' Gary@revrebel.io,helpdesk@revrebel.io,gary@revrebel.io ');await seedSystemAdmins(client,emails);db.exec("UPDATE system_users SET status='suspended',role_id='system_support',external_subject='verified' WHERE email='gary@revrebel.io'");await seedSystemAdmins(client,emails);const row=db.prepare("SELECT status,role_id,external_subject FROM system_users WHERE email='gary@revrebel.io'").get();assert.equal(row.status,'suspended');assert.equal(row.role_id,'system_support');assert.equal(row.external_subject,'verified');assert.equal(db.prepare('SELECT count(*) n FROM audit_logs').get().n,2);assert.throws(()=>seedEmails("bad'; DROP TABLE users;--"));}finally{db.close()}
});
