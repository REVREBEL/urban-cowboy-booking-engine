#!/usr/bin/env python3
"""Extend the v6 copy catalog with typed feature icons and property overrides."""
import argparse,csv,json,pathlib,sqlite3
from split_rate_cards import objects,cols,q

SYSTEM="""
CREATE TABLE sys_app_copy (
 copy_key TEXT PRIMARY KEY NOT NULL,
 group_name TEXT NOT NULL DEFAULT 'General',
 portal_name TEXT NOT NULL, description TEXT,
 default_text TEXT NOT NULL DEFAULT '',
 value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
 default_icon_path TEXT,
 is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(copy_key,is_global,value_type),
 CHECK((value_type='text' AND default_icon_path IS NULL) OR (value_type='icon' AND default_text='' AND default_icon_path IS NOT NULL AND length(trim(default_icon_path))>0))
)
"""
TENANT="""
CREATE TABLE app_copy (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 copy_key TEXT NOT NULL, is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
 value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
 custom_text TEXT, amenity_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,copy_key), UNIQUE(tenant_id,id,is_global,value_type),
 FOREIGN KEY(copy_key,is_global,value_type) REFERENCES sys_app_copy(copy_key,is_global,value_type),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(value_type='text' OR custom_text IS NULL)
)
"""
LOCATION="""
CREATE TABLE app_copy_locations (
 tenant_id TEXT NOT NULL, copy_id TEXT NOT NULL, location_id TEXT NOT NULL,
 global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
 value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
 custom_text TEXT, icon_id TEXT, updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,copy_id,location_id),
 FOREIGN KEY(tenant_id,copy_id,global_flag,value_type) REFERENCES app_copy(tenant_id,id,is_global,value_type) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK((value_type='text' AND custom_text IS NOT NULL AND icon_id IS NULL) OR (value_type='icon' AND custom_text IS NULL AND icon_id IS NOT NULL))
)
"""
EFFECTIVE="""
CREATE VIEW effective_app_copy AS
 SELECT t.id AS tenant_id,s.copy_key,s.group_name,s.portal_name,s.description,s.default_text,s.is_global,s.sort_order,s.value_type,s.default_icon_path,
 a.id AS copy_id, COALESCE(NULLIF(trim(a.custom_text),''),s.default_text) AS effective_text,
 a.amenity_id,a.icon_id
 FROM tenants t CROSS JOIN sys_app_copy s
 LEFT JOIN app_copy a ON a.tenant_id=t.id AND a.copy_key=s.copy_key
"""
LOCATION_EFFECTIVE="""
CREATE VIEW effective_app_copy_locations AS
 SELECT l.tenant_id,l.id AS location_id,s.copy_key,s.group_name,s.portal_name,s.description,s.default_text,s.is_global,s.sort_order,s.value_type,s.default_icon_path,
 COALESCE(NULLIF(trim(o.custom_text),''),s.effective_text) AS effective_text,s.copy_id,s.amenity_id,
 CASE WHEN s.value_type='icon' THEN COALESCE(
  (SELECT i.id FROM icons i WHERE i.tenant_id=l.tenant_id AND i.id=o.icon_id AND i.status='active' AND (i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=l.tenant_id AND il.icon_id=i.id AND il.location_id=l.id))),
  (SELECT i.id FROM icons i WHERE i.tenant_id=l.tenant_id AND i.id=s.icon_id AND i.status='active' AND (i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=l.tenant_id AND il.icon_id=i.id AND il.location_id=l.id)))) ELSE s.icon_id END AS icon_id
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
            s={'sys_app_copy':SYSTEM,'app_copy':TENANT,'app_copy_locations':LOCATION}.get(n,s)
        elif typ=='view':
            s={'effective_app_copy':EFFECTIVE,'effective_app_copy_locations':LOCATION_EFFECTIVE}.get(n,s)
            if n=='icon_links':
                s+="\n UNION ALL SELECT tenant_id,icon_id,'app_copy_locations',json_array(copy_id,location_id) FROM app_copy_locations WHERE icon_id IS NOT NULL"
        elif typ=='index' and n=='ix_app_copy_definition':
            s='CREATE INDEX ix_app_copy_definition ON app_copy(copy_key,is_global,value_type)'
        db.execute(s)
    db.execute('CREATE INDEX ix_app_copy_locations_icon ON app_copy_locations(tenant_id,icon_id) WHERE icon_id IS NOT NULL')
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
                k=c[1];dt=t
                assert k in {r[1] for r in cols(db,dt)}
                w.writerow([t,k,dt+'.'+k,'retain' if t==dt else 'move to system catalog','Copy key is constrained to system definition' if t=='app_copy' and k=='copy_key' else ''])
    (a.output/'target-schema.sql').write_text('-- M4 owner-feedback v7; review-only.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n')
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'))
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:db.backup(out)
    print(stats)
if __name__=='__main__':main()
