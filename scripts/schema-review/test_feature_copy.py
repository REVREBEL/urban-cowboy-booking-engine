#!/usr/bin/env python3
"""Verify typed feature definitions, property overrides and icon scope."""
import argparse,csv,json,pathlib,sqlite3
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
m=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v4.json");checks=[]
def eq(label,sql,expected,params=()):
    actual=[tuple(r) for r in db.execute(sql,params)]
    assert actual==expected,(label,actual,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
def passed(label):checks.append(dict(test=label,result='pass'))
r=seed_connection(db,m,scope='global')
assert r['inserted']==1194 and r['audit']['matched_seed_records']==1194
passed('All system catalogs seeded before tenant creation')
eq('Nineteen copy definitions','SELECT count(*) FROM sys_app_copy',[(19,)])
eq('Feature text and icon types',"SELECT value_type,count(*) FROM sys_app_copy WHERE group_name='Feature Section' GROUP BY value_type ORDER BY value_type",[('icon',3),('text',6)])
eq('All three default bundled icons',"SELECT default_icon_path FROM sys_app_copy WHERE group_name='Feature Section' AND value_type='icon' ORDER BY sort_order",[('/assets/icons/icons-simple/hammock.svg',),('/assets/icons/icons-simple/estonian_sauna.svg',),('/assets/icons/icons-simple/campfire.svg',)])
eq('Property-capable feature fields',"SELECT count(*) FROM sys_app_copy WHERE group_name='Feature Section' AND is_global=0",[(9,)])
eq('No tenant copies seeded','SELECT count(*) FROM app_copy',[(0,)])
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
for t,l in [('a','a1'),('a','a2'),('b','b1')]:
    db.execute('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(l,t,l,l,'America/New_York'))
eq('Each property inherits nine feature definitions',"SELECT location_id,count(*) FROM effective_app_copy_locations WHERE group_name='Feature Section' GROUP BY location_id ORDER BY location_id",[('a1',9),('a2',9),('b1',9)])
eq('All inherit existing headline',"SELECT location_id,effective_text FROM effective_app_copy_locations WHERE copy_key='feature_section.headline_1' ORDER BY location_id",[('a1','Disappear for a While'),('a2','Disappear for a While'),('b1','Disappear for a While')])
db.execute("INSERT INTO app_copy(id,tenant_id,copy_key,is_global,custom_text) VALUES('text','a','feature_section.headline_1',0,'Tenant')")
db.execute("INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES('a','text','a1','Property')")
eq('Property then tenant then system text',"SELECT location_id,effective_text FROM effective_app_copy_locations WHERE copy_key='feature_section.headline_1' ORDER BY location_id",[('a1','Property'),('a2','Tenant'),('b1','Disappear for a While')])
for id,t,g in [('global','a',1),('local','a',0),('foreign','b',1)]:
    db.execute("INSERT INTO icons(id,tenant_id,name,slug,svg_content,svg_hash,normalized_svg_hash,is_global) VALUES(?,?,?,?,?,?,?,?)",(id,t,id,id,'<svg/>',id,id,g))
db.execute("INSERT INTO icon_locations(tenant_id,icon_id,location_id) VALUES('a','local','a1')")
reject('Icon definition cannot be instantiated as text',"INSERT INTO app_copy(id,tenant_id,copy_key,is_global) VALUES('wrong','a','feature_section.icon_1',0)")
reject('Icon definition rejects custom text',"INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type,custom_text) VALUES('wrong','a','feature_section.icon_1',0,'icon','URL')")
reject('Cross-tenant icon rejected',"INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type,icon_id) VALUES('wrong','a','feature_section.icon_1',0,'icon','foreign')")
db.execute("INSERT INTO app_copy(id,tenant_id,copy_key,is_global,value_type,icon_id) VALUES('icon','a','feature_section.icon_1',0,'icon','global')")
db.execute("INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,value_type,icon_id) VALUES('a','icon','a1','icon','local')")
q="SELECT location_id,icon_id,default_icon_path FROM effective_app_copy_locations WHERE copy_key='feature_section.icon_1' ORDER BY location_id"
path='/assets/icons/icons-simple/hammock.svg'
eq('Property icon then tenant icon then bundled default',q,[('a1','local',path),('a2','global',path),('b1',None,path)])
reject('Property icon cannot be a text override',"INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,custom_text) VALUES('a','icon','a2','bad')")
reject('Property icon from other tenant rejected',"INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,value_type,icon_id) VALUES('a','icon','a2','icon','foreign')")
reject('Icon ID cannot be attached as text override',"UPDATE app_copy_locations SET icon_id='global' WHERE copy_id='text'")
db.execute("INSERT INTO app_copy_locations(tenant_id,copy_id,location_id,value_type,icon_id) VALUES('a','icon','a2','icon','local')")
eq('Unavailable property icon falls back to tenant icon',q,[('a1','local',path),('a2','global',path),('b1',None,path)])
db.execute("UPDATE icons SET status='inactive' WHERE id='local'")
eq('Inactive property icon falls back to tenant icon',q,[('a1','global',path),('a2','global',path),('b1',None,path)])
db.execute("UPDATE icons SET status='inactive' WHERE id='global'")
eq('Inactive tenant icon falls back to bundled default',q,[('a1',None,path),('a2',None,path),('b1',None,path)])
eq('Property icon backlinks tracked',"SELECT count(*) FROM icon_links WHERE target_table='app_copy_locations' AND icon_id='local'",[(2,)])
rows=list(csv.DictReader((a.catalog/'source-field-dispositions.csv').open()))
features=[r for r in rows if r['collection']=='Locations' and r['source_field'].startswith(('feature-headline-','feature-paragraph-','feature-icon-'))]
assert len(features)==9 and all(r['proposed_target'].startswith('app_copy_locations.') and r['archive_destination'] for r in features)
passed('All nine source fields map to canonical typed overrides')
assert audit_connection(db,m)['matched_seed_records']==1194
passed('System seed audit remains unchanged after tenant overrides')
eq('SQLite integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign key integrity','PRAGMA foreign_key_check',[])
eq('No triggers',"SELECT count(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=checks),indent=2)+'\n')
print(len(checks),'feature copy checks passed')
