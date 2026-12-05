#!/usr/bin/env python3
"""Test canonical uppercase color values on inserts and updates."""
import argparse,json,pathlib,sqlite3
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
m=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v6.json");checks=[]
r=seed_connection(db,m,scope='global')
assert r['inserted']==1194 and r['audit']['matched_seed_records']==1194
checks.append('System catalog seeded')
db.execute("INSERT INTO tenants(id,slug,name) VALUES('a','a','Tenant A')")
def valid(v):
    db.execute("INSERT INTO ref_colors(tenant_id,code,name,hex_value) VALUES('a',?,?,?)",(v,v,v))
    assert db.execute("SELECT hex_value FROM ref_colors WHERE tenant_id='a' AND code=?",(v,)).fetchone()[0]==v
    checks.append('Accept '+repr(v))
def reject(v,update=False):
    try:
        if update:db.execute("UPDATE ref_colors SET hex_value=? WHERE tenant_id='a' AND code='#ABCDEF'",(v,))
        else:db.execute("INSERT INTO ref_colors(tenant_id,code,name,hex_value) VALUES('a','bad','Bad',?)",(v,))
    except sqlite3.IntegrityError:checks.append(('Reject update ' if update else 'Reject insert ')+repr(v))
    else:raise AssertionError(v)
for v in ('#ABCDEF','#FFFFFF','#000000','#123456','#00A9F1'):valid(v)
for v in ('#abcdef','#AbCDEF','#12345a','ABCDEF','#ABC','#ABCDE','#ABCDEF00','#ABCDEG','#ABCDEF ',' #ABCDEF','#ABCDEF\x00','',None,sqlite3.Binary(b'#ABCDEF')):
    reject(v);reject(v,True)
assert db.execute("SELECT hex_value FROM ref_colors WHERE code='#ABCDEF'").fetchone()[0]=='#ABCDEF'
checks.append('Rejected updates preserve stored value')
assert db.execute("PRAGMA integrity_check").fetchone()[0]=='ok'
assert not db.execute("PRAGMA foreign_key_check").fetchall()
checks.append('SQLite integrity and foreign keys')
assert audit_connection(db,m)['matched_seed_records']==1194
checks.append('System seed audit')
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),results=[dict(test=x,result='pass') for x in checks]),indent=2)+'\n')
print(len(checks),'uppercase color checks passed')
