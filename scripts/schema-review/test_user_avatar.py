#!/usr/bin/env python3
"""Validate optional, tenant-scoped user avatar references."""
import argparse,csv,json,pathlib,sqlite3
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
m=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v8.json");checks=[]
def eq(label,sql,expected,params=()):
    actual=[tuple(r) for r in db.execute(sql,params)]
    assert actual==expected,(label,actual,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
r=seed_connection(db,m,scope='global');assert r['inserted']==1214 and r['audit']['matched_seed_records']==1214
eq('No users seeded','SELECT count(*) FROM users',[(0,)])
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
    db.execute("INSERT INTO users(id,tenant_id,external_subject,email) VALUES(?,?,?,?)",(t+'user',t,t,t+'@example.test'))
    db.execute("INSERT INTO media_assets(id,tenant_id,kind) VALUES(?,?,'image')",(t+'avatar',t))
eq('Avatar optional','SELECT id,avatar_asset_id FROM users ORDER BY id',[('auser',None),('buser',None)])
db.execute("UPDATE users SET avatar_asset_id='aavatar' WHERE id='auser'")
eq('Same-tenant avatar accepted','SELECT avatar_asset_id FROM users WHERE id=\'auser\'',[('aavatar',)])
reject('Cross-tenant avatar rejected',"UPDATE users SET avatar_asset_id='bavatar' WHERE id='auser'")
reject('Missing avatar rejected',"UPDATE users SET avatar_asset_id='missing' WHERE id='auser'")
reject('Referenced avatar asset cannot be deleted',"DELETE FROM media_assets WHERE id='aavatar'")
db.execute("INSERT INTO media_versions(id,tenant_id,media_asset_id,version,source_url) VALUES('av1','a','aavatar',1,'https://example.test/avatar.png')")
db.execute("UPDATE media_assets SET current_version_id='av1' WHERE id='aavatar'")
eq('Current media version resolves avatar','SELECT v.id FROM users u JOIN media_assets a ON a.tenant_id=u.tenant_id AND a.id=u.avatar_asset_id JOIN media_versions v ON v.tenant_id=a.tenant_id AND v.media_asset_id=a.id AND v.id=a.current_version_id WHERE u.id=\'auser\'',[('av1',)])
db.execute("UPDATE users SET avatar_asset_id=NULL WHERE id='auser'")
eq('Avatar removal preserves user','SELECT avatar_asset_id FROM users WHERE id=\'auser\'',[(None,)])
eq('System metadata includes avatar',"SELECT count(*) FROM sys_schema_fields WHERE table_name='users' AND field_name='avatar_asset_id'",[(1,)])
eq('Integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign keys','PRAGMA foreign_key_check',[])
eq('Zero triggers',"SELECT count(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
assert audit_connection(db,m)['matched_seed_records']==1214
assert len(list(csv.DictReader((a.catalog/'source-field-dispositions.csv').open())))==322
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=checks),indent=2)+'\n')
print(len(checks),'avatar checks passed')
