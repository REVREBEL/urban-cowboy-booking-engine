#!/usr/bin/env python3
"""Validate global catalogs, sparse settings and validated typography/color references."""
import argparse,json,pathlib,sqlite3
from audit_reference_seeds import audit_connection,load_manifest,seed_connection
p=argparse.ArgumentParser()
p.add_argument('schema',type=pathlib.Path);p.add_argument('report',type=pathlib.Path)
a=p.parse_args()
db=sqlite3.connect(':memory:')
db.executescript(a.schema.read_text());db.execute('PRAGMA foreign_keys=ON')
manifest=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v2.json")
checks=[]
def eq(label,sql,expected,params=()):
    rows=[tuple(r) for r in db.execute(sql,params)]
    assert rows==expected,(label,rows,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
def passed(label):checks.append(dict(test=label,result='pass'))

result=seed_connection(db,manifest,scope='global')
assert result['inserted']==1163 and result['audit']['matched_seed_records']==1163
passed('All system catalogs seeded before tenant creation')
for t in (e['table'] for e in manifest['reference_tables'] if e['table'].startswith('sys_')):
    assert not {'tenant_id','is_system_owned'} & {r[1] for r in db.execute('PRAGMA table_xinfo('+t+')')}
passed('All ten system catalogs omit tenant and row ownership')
eq('Three global policy types','SELECT code FROM sys_policy_types ORDER BY sort_order',[('property',),('room_type',),('rate',)])
eq('System settings preloaded','SELECT COUNT(*) FROM sys_app_settings',[(10,)])
eq('No tenant override rows created','SELECT COUNT(*) FROM app_settings',[(0,)])
eq('All schema tables cataloged',"SELECT COUNT(*) FROM sys_schema_tables",[(101,)])
eq('All schema fields cataloged',"SELECT COUNT(*) FROM sys_schema_fields",[(1023,)])
eq('No uncataloged schema fields',"""SELECT COUNT(*) FROM sqlite_schema t JOIN pragma_table_xinfo(t.name) c
 WHERE t.type='table' AND t.name NOT LIKE 'sqlite_%' AND NOT EXISTS(SELECT 1 FROM sys_schema_fields f WHERE f.table_name=t.name AND f.field_name=c.name)""",[(0,)])
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
    db.execute('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(t+'loc',t,t,t,'America/New_York'))
    db.execute('INSERT INTO rates(id,tenant_id,location_id,name) VALUES(?,?,?,?)',(t+'rate',t,t+'loc','Rate'))
    db.execute('INSERT INTO ref_themes(tenant_id,code,name) VALUES(?,?,?)',(t,t+'theme','Theme'))
    db.execute('INSERT INTO rate_cards(tenant_id,rate_id,theme_id,is_default_theme) VALUES(?,?,?,1)',(t,t+'rate',t+'theme'))
# All five site settings inherit the actual source defaults and are property-capable.
eq('Property settings use the source defaults and permitted scope',
   "SELECT setting_key,value_type,default_value,is_global FROM sys_app_settings WHERE setting_key IN ('booking.production_layout','booking.demo_layout','booking.enable_demo_engine','booking.enable_feature_section','booking.enable_event_dates_quick_selection') ORDER BY setting_key",
   [('booking.demo_layout','string','"card"',0),('booking.enable_demo_engine','boolean','false',0),
    ('booking.enable_event_dates_quick_selection','boolean','false',0),('booking.enable_feature_section','boolean','false',0),('booking.production_layout','string','"card"',0)])
eq('Both properties inherit the standard card layout',
   "SELECT location_id,value FROM effective_app_settings_locations WHERE setting_key='booking.production_layout' ORDER BY location_id",
   [('aloc','"card"'),('bloc','"card"')])
for key,kind,default in [('production_layout','string','"photo"'),('demo_layout','string','"photo"'),('enable_demo_engine','boolean','true'),('enable_feature_section','boolean','true'),('enable_event_dates_quick_selection','boolean','true')]:
    sid='property-'+key
    db.execute('INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global) VALUES(?,?,?,?,0)',(sid,'a','booking.'+key,kind))
    db.execute('INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES(?,?,?,?,?)',('a',sid,'aloc',kind,default))
    eq('Independent property override: '+key,
       'SELECT value FROM effective_app_settings_locations WHERE tenant_id=? AND location_id=? AND setting_key=?',[(default,)],('a','aloc','booking.'+key))
    eq('Other tenant retains default: '+key,
       'SELECT value FROM effective_app_settings_locations WHERE tenant_id=? AND location_id=? AND setting_key=?',[('"card"' if kind=='string' else 'false',)],('b','bloc','booking.'+key))
reject('Layout setting cannot be a Boolean',"INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('wrong-layout','b','booking.production_layout','boolean',0,'true')")
reject('Feature section setting requires Boolean JSON',"UPDATE app_settings_locations SET value='1' WHERE setting_id='property-enable_feature_section'")
eq('Both tenants inherit false without overrides',"SELECT tenant_id,value FROM effective_app_settings WHERE setting_key='booking.configurable_rate_cards' ORDER BY tenant_id",[('a','false'),('b','false')])
eq('Default off hides configured cards','SELECT COUNT(*) FROM configurable_rate_cards',[(0,)])
reject('Unknown setting rejected',"INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('bad','a','fake','boolean',1,'true')")
reject('Wrong type rejected',"INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('bad','a','booking.configurable_rate_cards','string',1,'\"true\"')")
reject('Wrong scope rejected',"INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('bad','a','booking.configurable_rate_cards','boolean',0,'true')")
reject('Wrong value rejected',"INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('bad','a','booking.configurable_rate_cards','boolean',1,'1')")
db.execute("INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('a-setting','a','booking.configurable_rate_cards','boolean',1,'true')")
eq('Tenant activation exposes only its cards','SELECT tenant_id,rate_id,effective_theme_id FROM configurable_rate_cards',[('a','arate','atheme')])
reject('Global setting cannot be overridden by property',"INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES('a','a-setting','aloc','boolean','false')")
db.execute("UPDATE app_settings SET value='false' WHERE id='a-setting'")
eq('Disabling preserves card rows','SELECT COUNT(*) FROM rate_cards',[(2,)])
eq('Disabling hides cards','SELECT COUNT(*) FROM configurable_rate_cards',[(0,)])
db.execute("UPDATE app_settings SET value='true',enabled=0 WHERE id='a-setting'")
eq('Disabled setting hides cards','SELECT COUNT(*) FROM configurable_rate_cards',[(0,)])
# Synthetic definition exercises property-capable behavior; not an actual launch setting.
db.execute("INSERT INTO sys_app_settings(setting_key,portal_name,value_type,default_value,is_global) VALUES('test.property','Test','boolean','false',0)")
eq('Location inherits system default without tenant record',"SELECT value FROM effective_app_settings_locations WHERE location_id='aloc' AND setting_key='test.property'",[('false',)])
db.execute("INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('a-prop','a','test.property','boolean',0,'true')")
eq('Location inherits tenant override',"SELECT value FROM effective_app_settings_locations WHERE location_id='aloc' AND setting_key='test.property'",[('true',)])
db.execute("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES('a','a-prop','aloc','boolean','false')")
eq('Property override takes precedence',"SELECT value FROM effective_app_settings_locations WHERE location_id='aloc' AND setting_key='test.property'",[('false',)])
reject('Cross-tenant property override rejected',"INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES('a','a-prop','bloc','boolean','false')")
db.execute("UPDATE app_settings_locations SET enabled=0 WHERE setting_id='a-prop'")
eq('Disabled location override falls back to tenant',"SELECT value FROM effective_app_settings_locations WHERE location_id='aloc' AND setting_key='test.property'",[('true',)])
db.execute("DELETE FROM app_settings WHERE id='a-prop'")
db.execute("DELETE FROM sys_app_settings WHERE setting_key='test.property'")
db.execute("INSERT INTO ref_fonts(tenant_id,code,name,css_family,source_uri) VALUES('a','custom','Custom','Custom','fonts/a/custom.woff2')")
eq('Fallback defaults to generic sans-serif',"SELECT f.fallback_font_code,s.css_family FROM ref_fonts f JOIN sys_websafe_fonts s ON s.code=f.fallback_font_code",[('sans_serif','sans-serif')])
db.execute("UPDATE ref_fonts SET fallback_font_code='georgia'")
eq('Approved fallback resolves name and CSS',"SELECT s.name,s.css_family FROM ref_fonts f JOIN sys_websafe_fonts s ON s.code=f.fallback_font_code",[('Georgia','Georgia, serif')])
reject('Unapproved font fallback rejected',"UPDATE ref_fonts SET fallback_font_code='arbitrary'")
reject('NULL fallback rejected',"UPDATE ref_fonts SET fallback_font_code=NULL")
reject('Referenced fallback cannot be removed',"DELETE FROM sys_websafe_fonts WHERE code='georgia'")
for i,v in enumerate(('#ABCDEF','#abcdef','#123456')):
    db.execute("INSERT INTO ref_colors(tenant_id,code,name,hex_value) VALUES('a',?,?,?)",(str(i),str(i),v))
passed('Valid uppercase and lowercase RGB colors accepted')
for v in ('#ABC','#ABCDEF80','#GGHHII','ABCDEF','#12345 ','#12#456','#123456\x00x',None,sqlite3.Binary(b'#123456')):
    reject('Reject invalid hex '+repr(v),"INSERT INTO ref_colors(tenant_id,code,name,hex_value) VALUES('a','bad','bad',?)",(v,))
db.execute("INSERT INTO sys_websafe_fonts(code,name,css_family) VALUES('unexpected','Unexpected','Unexpected')")
assert any(i['code']=='unexpected_system_owned_record' for i in audit_connection(db,manifest)['issues'])
passed('Unexpected sys row flagged by full-table seed audit')
db.execute("DELETE FROM sys_websafe_fonts WHERE code='unexpected'")
db.execute("UPDATE sys_websafe_fonts SET css_family='drift' WHERE code='arial'")
assert any(i['code']=='seed_value_drift' for i in audit_connection(db,manifest)['issues'])
passed('System seed drift detected')
db.commit()
result=seed_connection(db,manifest,scope='global')
assert result['inserted']==0 and result['audit']['matched_seed_records']==1163
passed('Re-seeding repairs drift without duplicates')
assert not audit_connection(db,manifest,strict=True)['ok']
passed('Strict seed gate blocks unresolved tenant seed definitions')
eq('SQLite integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign-key integrity','PRAGMA foreign_key_check',[])
eq('Zero triggers',"SELECT COUNT(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
a.report.write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=checks),indent=2)+'\n')
print(len(checks),'system catalog checks passed')
