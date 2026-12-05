#!/usr/bin/env python3
"""Separate system copy definitions from tenant and location overrides."""
import argparse,csv,json,pathlib,sqlite3
from split_rate_cards import objects,cols,q

SYSTEM="""
CREATE TABLE sys_app_copy (
 copy_key TEXT PRIMARY KEY NOT NULL,
 group_name TEXT NOT NULL DEFAULT 'General',
 portal_name TEXT NOT NULL, description TEXT,
 default_text TEXT NOT NULL DEFAULT '',
 is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(copy_key,is_global)
)
"""
TENANT="""
CREATE TABLE app_copy (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 copy_key TEXT NOT NULL, is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
 custom_text TEXT, amenity_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,copy_key), UNIQUE(tenant_id,id,is_global),
 FOREIGN KEY(copy_key,is_global) REFERENCES sys_app_copy(copy_key,is_global),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id)
)
"""
LOCATION="""
CREATE TABLE app_copy_locations (
 tenant_id TEXT NOT NULL, copy_id TEXT NOT NULL, location_id TEXT NOT NULL,
 global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
 custom_text TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,copy_id,location_id),
 FOREIGN KEY(tenant_id,copy_id,global_flag) REFERENCES app_copy(tenant_id,id,is_global) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
)
"""
EFFECTIVE="""
CREATE VIEW effective_app_copy AS
 SELECT t.id AS tenant_id,s.copy_key,s.group_name,s.portal_name,s.description,s.default_text,s.is_global,s.sort_order,
 a.id AS copy_id, COALESCE(NULLIF(trim(a.custom_text),''),s.default_text) AS effective_text,
 a.amenity_id,a.icon_id
 FROM tenants t CROSS JOIN sys_app_copy s
 LEFT JOIN app_copy a ON a.tenant_id=t.id AND a.copy_key=s.copy_key
"""
LOCATION_EFFECTIVE="""
CREATE VIEW effective_app_copy_locations AS
 SELECT l.tenant_id,l.id AS location_id,s.copy_key,s.group_name,s.portal_name,s.description,s.default_text,s.is_global,s.sort_order,
 COALESCE(NULLIF(trim(o.custom_text),''),s.effective_text) AS effective_text,s.copy_id,s.amenity_id,s.icon_id
 FROM locations l JOIN effective_app_copy s ON s.tenant_id=l.tenant_id
 LEFT JOIN app_copy_locations o ON o.tenant_id=l.tenant_id AND o.location_id=l.id AND o.copy_id=s.copy_id AND s.is_global=0
"""
def main():
    p=argparse.ArgumentParser()
    p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path)
    a=p.parse_args();assert not a.destination.exists()
    old=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True)
    db=sqlite3.connect(':memory:')
    tables=[n for typ,n,_,_ in objects(old) if typ=='table']
    assert all(old.execute('select count(*) from '+q(t)).fetchone()[0]==0 for t in tables if not t.startswith('sys_'))
    for typ,n,t,s in objects(old):
        if typ=='table':
            s={'app_copy':TENANT,'app_copy_locations':LOCATION}.get(n,s)
        db.execute(s)
    for s in (SYSTEM,EFFECTIVE,LOCATION_EFFECTIVE):
        db.execute(s)
    db.execute('CREATE INDEX ix_app_copy_definition ON app_copy(copy_key,is_global)')
    db.commit();db.execute('PRAGMA foreign_keys=ON')
    for typ,n,t,s in objects(db):
        if typ=='table':
            names=[r[1] for r in cols(db,n) if not r[6]]
            db.execute('EXPLAIN INSERT INTO '+q(n)+' DEFAULT VALUES')
            db.execute('EXPLAIN UPDATE '+q(n)+' SET '+','.join(q(k)+'='+q(k) for k in names)+' WHERE 0')
            db.execute('EXPLAIN DELETE FROM '+q(n)+' WHERE 0')
        elif typ=='view':db.execute('SELECT * FROM '+q(n)+' LIMIT 0')
    assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
    a.output.mkdir(parents=True,exist_ok=True)
    with (a.output/'previous-column-dispositions.csv').open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n');w.writerow(['previous_table','previous_column','proposed_destination','disposition','note'])
        for t in tables:
            for c in cols(old,t):
                k=c[1];dt='sys_app_copy' if t=='app_copy' and k in ('group_name','portal_name','description','default_text') else t
                assert k in {r[1] for r in cols(db,dt)}
                w.writerow([t,k,dt+'.'+k,'retain' if t==dt else 'move to system catalog','Copy key is constrained to system definition' if t=='app_copy' and k=='copy_key' else ''])
    (a.output/'target-schema.sql').write_text('-- M4 owner-feedback v6; review-only.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n')
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'))
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:db.backup(out)
    print(stats)
if __name__=='__main__':main()
