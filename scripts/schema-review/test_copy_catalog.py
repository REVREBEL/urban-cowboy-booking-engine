#!/usr/bin/env python3
"""Verify the system copy catalog and sparse, scoped overrides."""
import argparse,csv,json,pathlib,sqlite3
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
from build_copy_seed_manifest import FIELDS

p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
manifest=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v3.json");checks=[]
def eq(label,sql,expected,args=()):
    actual=[tuple(r) for r in db.execute(sql,args)]
    assert actual==expected,(label,actual,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,args=()):
    try:db.execute(sql,args)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
def passed(label):checks.append(dict(test=label,result='pass'))

r=seed_connection(db,manifest,scope='global')
assert r['inserted']==1180 and r['audit']['matched_seed_records']==1180
passed('All system catalogs seed before any tenant exists')
eq('Ten copy definitions','SELECT count(*) FROM sys_app_copy',[(10,)])
eq('No tenant copy rows','SELECT count(*) FROM app_copy',[(0,)])
eq('No property copy rows','SELECT count(*) FROM app_copy_locations',[(0,)])
eq('All ten definitions permit property customization','SELECT count(*) FROM sys_app_copy WHERE is_global=0',[(10,)])
assert not {'tenant_id','is_system_owned'} & {r[1] for r in db.execute('PRAGMA table_xinfo(sys_app_copy)')}
passed('System ownership defined at table level')
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
for t,l in [('a','a1'),('a','a2'),('b','b1')]:
    db.execute('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(l,t,l,l,'America/New_York'))
eq('Every property inherits ten copy defaults without duplication','SELECT location_id,count(*) FROM effective_app_copy_locations GROUP BY location_id ORDER BY location_id',[('a1',10),('a2',10),('b1',10)])
key='policy_language.refundable_language'
def values():
    return "SELECT location_id,effective_text FROM effective_app_copy_locations WHERE copy_key=? ORDER BY location_id"
eq('Original application fallback',values(),[('a1','Full refund'),('a2','Full refund'),('b1','Full refund')],(key,))
reject('Unknown copy key rejected',"INSERT INTO app_copy(id,tenant_id,copy_key,is_global) VALUES('bad','a','unknown',0)")
reject('Wrong scope rejected',"INSERT INTO app_copy(id,tenant_id,copy_key,is_global) VALUES('bad','a',?,1)",(key,))
db.execute("INSERT INTO app_copy(id,tenant_id,copy_key,is_global,custom_text) VALUES('a-copy','a',?,0,'Tenant wording')",(key,))
eq('Tenant override inherited by both tenant properties',values(),[('a1','Tenant wording'),('a2','Tenant wording'),('b1','Full refund')],(key,))
reject('Duplicate tenant key rejected',"INSERT INTO app_copy(id,tenant_id,copy_key,is_global) VALUES('dup','a',?,0)",(key,))
db.execute("INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES('a','a-copy','a1','Property wording')")
eq('Property override takes priority',values(),[('a1','Property wording'),('a2','Tenant wording'),('b1','Full refund')],(key,))
reject('Cross-tenant property rejected',"INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES('a','a-copy','b1','Bad')")
reject('Cross-tenant copy parent rejected',"INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES('b','a-copy','b1','Bad')")
db.execute("UPDATE app_copy_locations SET custom_text='   ' WHERE copy_id='a-copy'")
eq('Blank property copy inherits tenant wording',values(),[('a1','Tenant wording'),('a2','Tenant wording'),('b1','Full refund')],(key,))
db.execute("UPDATE app_copy SET custom_text=NULL WHERE id='a-copy'")
eq('NULL tenant override inherits system wording',values(),[('a1','Full refund'),('a2','Full refund'),('b1','Full refund')],(key,))
db.execute("DELETE FROM app_copy WHERE id='a-copy'")
eq('Deleting tenant override clears dependent property overrides','SELECT count(*) FROM app_copy_locations',[(0,)])
# Synthetic global-only definition exercises scope enforcement.
db.execute("INSERT INTO sys_app_copy(copy_key,portal_name,default_text,is_global) VALUES('test.global','Test','Default',1)")
db.execute("INSERT INTO app_copy(id,tenant_id,copy_key,is_global) VALUES('global-copy','a','test.global',1)")
reject('Tenant-global copy cannot have property override',"INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES('a','global-copy','a1','Bad')")
db.execute("DELETE FROM app_copy WHERE id='global-copy'")
db.execute("DELETE FROM sys_app_copy WHERE copy_key='test.global'")
eq('All table definitions cataloged',"SELECT count(*) FROM sys_schema_tables",[(102,)])
eq('All field definitions cataloged',"SELECT count(*) FROM sys_schema_fields",[(1029,)])
eq('No missing field metadata',"""SELECT count(*) FROM sqlite_schema t JOIN pragma_table_xinfo(t.name) c
 WHERE t.type='table' AND t.name NOT LIKE 'sqlite_%' AND NOT EXISTS(SELECT 1 FROM sys_schema_fields f WHERE f.table_name=t.name AND f.field_name=c.name)""",[(0,)])
rows=list(csv.DictReader((a.catalog/'policy-language-source-fields.csv').open()))
assert len(rows)==21 and {r['source_header'] for r in rows if r['canonical_destination'].startswith('app_copy_locations.custom_text:')}=={f[2] for f in FIELDS}
passed('All 21 supplied Webflow headers accounted for')
assert audit_connection(db,manifest)['matched_seed_records']==1180
passed('All global seeds still match after tenant customization')
eq('SQLite integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign key integrity','PRAGMA foreign_key_check',[])
eq('No triggers',"SELECT count(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=checks),indent=2)+'\n')
print(len(checks),'copy catalog checks passed')
