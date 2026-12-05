#!/usr/bin/env python3
"""Validate approved setting scopes and separate uploaded font storage paths."""
import argparse,json,pathlib,sqlite3
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
from build_scoped_settings_manifest import GLOBAL,LOCATION,REMOVED
p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
m=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v5.json");checks=[]
def eq(label,sql,expected,params=()):
    rows=[tuple(r) for r in db.execute(sql,params)]
    assert rows==expected,(label,rows,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
r=seed_connection(db,m,scope='global')
assert r['inserted']==1194 and r['audit']['matched_seed_records']==1194
checks.append(dict(test='Complete system catalogs seeded',result='pass'))
eq('Five global keys','SELECT setting_key FROM sys_app_settings WHERE is_global=1 ORDER BY setting_key',[(k,) for k in sorted(GLOBAL)])
eq('Four location keys','SELECT setting_key FROM sys_app_settings WHERE is_global=0 ORDER BY setting_key',[(k,) for k in sorted(LOCATION)])
eq('Duplicate visual rate card removed','SELECT count(*) FROM sys_app_settings WHERE setting_key=?',[(0,)],(REMOVED,))
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
for t,l in [('a','a1'),('a','a2'),('b','b1')]:
    db.execute('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(l,t,l,l,'America/New_York'))
for key in sorted(GLOBAL|LOCATION):
    kind,scope,default=db.execute('SELECT value_type,is_global,default_value FROM sys_app_settings WHERE setting_key=?',(key,)).fetchone()
    reject('Incorrect scope rejected: '+key,'INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global) VALUES(?,?,?,?,?)',(key,'a',key,kind,1-scope))
    value='"photo"' if kind=='string' else 'false' if default=='true' else 'true'
    db.execute('INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES(?,?,?,?,?,?)',(key,'a',key,kind,scope,value if scope else None))
    if scope:
        reject('Global property override rejected: '+key,'INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES(?,?,?,?,?)',('a',key,'a1',kind,value))
        expected=[('a1',value),('a2',value),('b1',default)]
    else:
        db.execute('INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES(?,?,?,?,?)',('a',key,'a1',kind,value))
        expected=[('a1',value),('a2',default),('b1',default)]
    eq('Effective scope: '+key,'SELECT location_id,value FROM effective_app_settings_locations WHERE setting_key=? ORDER BY location_id',expected,(key,))
reject('Retired key cannot be customized',"INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('retired','a',?,'boolean',1,'true')",(REMOVED,))
db.execute("INSERT INTO ref_fonts(tenant_id,code,name,css_family,file_path) VALUES('a','upload','Uploaded Font','Uploaded Font','fonts/a/font-01.woff2')")
db.execute("INSERT INTO ref_fonts(tenant_id,code,name,css_family,source_uri) VALUES('a','external','External Font','External Font','https://example.com/font.woff2')")
db.execute("INSERT INTO ref_fonts(tenant_id,code,name,css_family,source_uri) VALUES('a','bundled','Bundled Font','Bundled Font','/assets/fonts/font.woff2')")
eq('Font sources and uploaded paths remain distinct','SELECT code,source_uri,file_path,fallback_font_code FROM ref_fonts ORDER BY code',[('bundled','/assets/fonts/font.woff2',None,'sans_serif'),('external','https://example.com/font.woff2',None,'sans_serif'),('upload',None,'fonts/a/font-01.woff2','sans_serif')])
for invalid in ('','  ','fonts/a/x\x00.woff2',sqlite3.Binary(b'font')):
    reject('Invalid upload path rejected: '+repr(invalid),"UPDATE ref_fonts SET file_path=? WHERE code='upload'",(invalid,))
reject('Fallback font validation retained',"UPDATE ref_fonts SET fallback_font_code='unregistered' WHERE code='upload'")
eq('Uploaded path reflected in system metadata',"SELECT count(*) FROM sys_schema_fields WHERE table_name='ref_fonts' AND field_name='file_path'",[(1,)])
eq('Policy and feature definitions retained','SELECT count(*) FROM sys_app_copy',[(19,)])
eq('Integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign keys','PRAGMA foreign_key_check',[])
eq('No triggers',"SELECT count(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
assert audit_connection(db,m)['matched_seed_records']==1194
checks.append(dict(test='System seed audit retained after overrides',result='pass'))
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=checks),indent=2)+'\n')
print(len(checks),'setting scope and font path checks passed')
