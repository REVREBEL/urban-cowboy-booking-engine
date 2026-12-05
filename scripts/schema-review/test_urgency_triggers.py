#!/usr/bin/env python3
"""Validate urgency definition seeds, inheritance, scope and fail-closed configuration."""
import argparse,csv,json,pathlib,sqlite3
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
m=load_manifest();checks=[]
def eq(label,sql,expected,params=()):
    actual=[tuple(r) for r in db.execute(sql,params)]
    assert actual==expected,(label,actual,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
r=seed_connection(db,m,scope='global');assert r['inserted']==1271 and r['audit']['matched_seed_records']==1271
eq('Nine system definitions disabled by default','SELECT count(*),sum(enabled) FROM sys_urgency_triggers',[(9,0)])
eq('Original scarcity bounds retained',"SELECT threshold_min,threshold_max FROM sys_urgency_triggers WHERE trigger_key='limited_availability'",[(1,3)])
eq('Verified seven-day booking window retained',"SELECT lookback_minutes FROM sys_urgency_triggers WHERE trigger_key='recently_booked'",[(10080,)])
eq('No invented high-demand threshold',"SELECT threshold_min,lookback_minutes FROM sys_urgency_triggers WHERE trigger_key='high_demand'",[(None,None)])
eq('No preloaded tenant or location overrides','SELECT (SELECT count(*) FROM urgency_triggers),(SELECT count(*) FROM urgency_trigger_locations)',[(0,0)])
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
for t,l in [('a','a1'),('a','a2'),('b','b1')]:
    db.execute('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(l,t,l,l,'America/New_York'))
eq('All properties inherit nine system definitions','SELECT location_id,count(*),sum(enabled) FROM effective_urgency_trigger_locations GROUP BY location_id ORDER BY location_id',[('a1',9,0),('a2',9,0),('b1',9,0)])
reject('Unknown trigger rejected',"INSERT INTO urgency_triggers(tenant_id,trigger_key) VALUES('a','unknown')")
db.execute("INSERT INTO urgency_triggers(tenant_id,trigger_key,enabled,threshold_max,title) VALUES('a','limited_availability',1,4,'Limited rooms')")
db.execute("INSERT INTO urgency_trigger_locations(tenant_id,trigger_key,location_id,threshold_max) VALUES('a','limited_availability','a1',2)")
q="SELECT location_id,threshold_min,threshold_max,enabled,title FROM effective_urgency_trigger_locations WHERE trigger_key='limited_availability' ORDER BY location_id"
eq('Sparse field-level inheritance preserves tenant isolation',q,[('a1',1,2,1,'Limited rooms'),('a2',1,4,1,'Limited rooms'),('b1',1,3,0,'Only {count} rooms left')])
reject('Cross-tenant location rejected',"INSERT INTO urgency_trigger_locations(tenant_id,trigger_key,location_id) VALUES('a','limited_availability','b1')")
reject('Property parent required',"INSERT INTO urgency_trigger_locations(tenant_id,trigger_key,location_id) VALUES('a','high_demand','a1')")
reject('Invalid boolean rejected',"UPDATE urgency_triggers SET enabled=2 WHERE tenant_id='a' AND trigger_key='limited_availability'")
reject('Negative threshold rejected',"UPDATE urgency_triggers SET threshold_min=-1 WHERE tenant_id='a' AND trigger_key='limited_availability'")
reject('Non-numeric threshold rejected',"UPDATE urgency_triggers SET threshold_min='abc' WHERE tenant_id='a' AND trigger_key='limited_availability'")
reject('Reversed local range rejected',"UPDATE urgency_triggers SET threshold_min=5 WHERE tenant_id='a' AND trigger_key='limited_availability'")
reject('Non-positive window rejected',"UPDATE urgency_triggers SET lookback_minutes=0 WHERE tenant_id='a' AND trigger_key='limited_availability'")
reject('Fractional window rejected',"UPDATE urgency_triggers SET lookback_minutes=1.5 WHERE tenant_id='a' AND trigger_key='limited_availability'")
db.execute("UPDATE urgency_trigger_locations SET threshold_max=0 WHERE tenant_id='a' AND trigger_key='limited_availability' AND location_id='a1'")
eq('Invalid inherited range fails closed',"SELECT requested_enabled,configuration_valid,enabled FROM effective_urgency_trigger_locations WHERE location_id='a1' AND trigger_key='limited_availability'",[(1,0,0)])
db.execute("UPDATE urgency_trigger_locations SET threshold_max=2.5 WHERE location_id='a1' AND trigger_key='limited_availability'")
eq('Fractional count threshold fails closed',"SELECT configuration_valid,enabled FROM effective_urgency_trigger_locations WHERE location_id='a1' AND trigger_key='limited_availability'",[(0,0)])
db.execute("UPDATE urgency_trigger_locations SET threshold_max=2,enabled=0 WHERE location_id='a1' AND trigger_key='limited_availability'")
eq('Property can disable inherited rule',"SELECT configuration_valid,enabled FROM effective_urgency_trigger_locations WHERE location_id='a1' AND trigger_key='limited_availability'",[(1,0)])
db.execute("INSERT INTO urgency_triggers(tenant_id,trigger_key,enabled) VALUES('a','high_demand',1)")
eq('Missing threshold and lookback fail closed',"SELECT requested_enabled,configuration_valid,enabled FROM effective_urgency_triggers WHERE tenant_id='a' AND trigger_key='high_demand'",[(1,0,0)])
db.execute("UPDATE urgency_triggers SET threshold_min=5,lookback_minutes=10080 WHERE tenant_id='a' AND trigger_key='high_demand'")
eq('Complete configured demand rule is eligible for evaluation',"SELECT configuration_valid,enabled FROM effective_urgency_triggers WHERE tenant_id='a' AND trigger_key='high_demand'",[(1,1)])
db.execute("INSERT INTO urgency_triggers(tenant_id,trigger_key,enabled,threshold_min) VALUES('a','guest_favourite',1,4.5)")
eq('Favourite requires sample count',"SELECT configuration_valid,enabled FROM effective_urgency_triggers WHERE tenant_id='a' AND trigger_key='guest_favourite'",[(0,0)])
db.execute("UPDATE urgency_triggers SET minimum_sample_count=10,threshold_min=6 WHERE tenant_id='a' AND trigger_key='guest_favourite'")
eq('Out-of-scale rating fails closed',"SELECT configuration_valid,enabled FROM effective_urgency_triggers WHERE tenant_id='a' AND trigger_key='guest_favourite'",[(0,0)])
db.execute("UPDATE urgency_triggers SET threshold_min=4.5 WHERE tenant_id='a' AND trigger_key='guest_favourite'")
eq('Rating and sample count complete',"SELECT configuration_valid,enabled FROM effective_urgency_triggers WHERE tenant_id='a' AND trigger_key='guest_favourite'",[(1,1)])
db.execute("DELETE FROM urgency_triggers WHERE tenant_id='a' AND trigger_key='limited_availability'")
eq('Dependent location override removed','SELECT count(*) FROM urgency_trigger_locations',[(0,)])
eq('System inheritance restored',"SELECT enabled,threshold_max FROM effective_urgency_trigger_locations WHERE location_id='a1' AND trigger_key='limited_availability'",[(0,3)])
eq('No triggers',"SELECT count(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
eq('Integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign keys','PRAGMA foreign_key_check',[])
assert audit_connection(db,m)['matched_seed_records']==1271
assert len(list(csv.DictReader((a.catalog/'source-field-dispositions.csv').open())))==322
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=checks),indent=2)+'\n')
print(len(checks),'urgency configuration checks passed')
