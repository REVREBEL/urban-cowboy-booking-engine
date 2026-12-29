#!/usr/bin/env python3
"""M3 candidate: separate reusable policy definitions, typed assignments and activities.

Consumes the normalized M3 SQLite copy, leaves it unchanged, and writes a new
populated candidate plus schema-only DDL and an explicit data disposition log.
No deployment or application integration. Legacy source evidence remains intact.
"""
import argparse
import collections
import json
import pathlib
import sqlite3

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=pathlib.Path)
p.add_argument('destination',type=pathlib.Path)
p.add_argument('output',type=pathlib.Path)
args=p.parse_args()
assert not args.destination.exists(),'Refusing to overwrite existing candidate'
assert args.source.resolve()!=args.destination.resolve()
args.output.mkdir(parents=True,exist_ok=True)
source=sqlite3.connect(args.source.resolve().as_uri()+'?mode=ro',uri=True)
db=sqlite3.connect(':memory:');source.backup(db);db.row_factory=sqlite3.Row
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
db.execute('PRAGMA foreign_keys=OFF')
legacy=list(map(dict,db.execute('SELECT * FROM amenities_features WHERE type_id IS NULL ORDER BY id')))
by_id={r['id']:r for r in legacy}
family='6acb3c6dd423991cbf6a43ec';dogs='6abc8c9ca5f47abed271d0f7';adults='6abc8c9c09f60a24832b181d';skiing='6abc8c9ac276b0bf8312e42a'
policy_ids={family,dogs,adults}
assert set(by_id)==policy_ids|{skiing}
assert all(r['auto_include_in_rooms'] is None and r['is_global']==0 for r in legacy)
assert by_id[skiing]['icon_id'] is None
old_policies=list(map(dict,db.execute('SELECT * FROM policies ORDER BY id')))
assert all(r['policy_id'] in (None,r['id']) for r in old_policies), 'Shared policy clones require explicit reconciliation'
assert all(r['amenities_features_id'] is None and r['amenities_features_name'] is None for r in old_policies)
assert all(r['sort']==r['sort_order'] for r in old_policies)
assert not db.execute('SELECT 1 FROM room_type_policies UNION ALL SELECT 1 FROM location_policies').fetchone()
# Existing policy source IDs and units must be fully resolved before dropping
# duplicate provider-specific option IDs from the canonical definition.
periods={'96d9f63af466d3052a7b0ab42fc1132d':'hours','a9907e83d9c4b7a0dd29301f0f99eaeb':'days','a6e5acdee6ebd912a3a5fc622260402d':'hours','430cad6b7405352504dbf34e0d49da7c':'days'}
for r in old_policies:
    for stem in ('cancellation_penalty','cancellation_full_forfeit'):
        assert r[stem+'_period_source_id'] is None or periods[r[stem+'_period_source_id']]==r[stem+'_timeline_id']
# No non-scope live references may be silently stranded by moving these records.
ids=tuple(by_id)
for table, in db.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
    for fk in db.execute('PRAGMA foreign_key_list("'+table+'")'):
        if fk['table']=='amenities_features' and fk['to']=='id' and table!='amenity_feature_locations':
            assert not db.execute('SELECT 1 FROM "'+table+'" WHERE "'+fk['from']+'" IN (?,?,?,?)',ids).fetchone(),(table,fk['from'])
    cols={r['name'] for r in db.execute('PRAGMA table_xinfo("'+table+'")')}
    if 'target_id' in cols and table!='content_provenance':
        assert not db.execute('SELECT 1 FROM "'+table+'" WHERE target_id IN (?,?,?,?)',ids).fetchone(),table

scopes={i:list(map(dict,db.execute('SELECT * FROM amenity_feature_locations WHERE amenity_feature_id=?',(i,)))) for i in ids}
assert all(v and all(r['overrides_json']=='{}' for r in v) for v in scopes.values())
# Historical source evidence is retained separately from active business rows.
refs=[]
for r in db.execute("SELECT r.id,r.tenant_id,r.webflow_policy_ids,m.dog_policy,m.age_policy FROM room_types r LEFT JOIN room_match_profiles m ON m.tenant_id=r.tenant_id AND m.room_type_id=r.id WHERE r.webflow_policy_ids IS NOT NULL"):
    for order,policy in enumerate(json.loads(r['webflow_policy_ids'])):
        assert policy in policy_ids
        match=(r['dog_policy']=='allowed' if policy==dogs else r['age_policy']=='adultsOnly21' if policy==adults else r['age_policy'] in ('none','adult21Required'))
        refs.append(dict(tenant_id=r['tenant_id'],room_type_id=r['id'],policy_id=policy,source_ordinal=order,dog_policy=r['dog_policy'],age_policy=r['age_policy'],disposition='assigned' if match else 'source_conflicts_with_verified_match_profile'))

# Preserve current icon linkage behavior for policies; remove triggers/indexes
# whose generic target references are replaced by real typed foreign keys.
policy_icon_triggers=[r['sql'] for r in db.execute("SELECT sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='policies' AND name LIKE 'policies_icon_link_%' ORDER BY name")]
for r in db.execute("SELECT name FROM sqlite_schema WHERE type='trigger' AND name LIKE '%policy_target_%'").fetchall():
    db.execute('DROP TRIGGER "'+r['name']+'"')
db.executescript('DROP TABLE room_type_policies; DROP TABLE location_policies; DROP TABLE policies;')
db.executescript("""
CREATE TABLE policies (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, type_id TEXT NOT NULL,
 name TEXT NOT NULL, slug TEXT NOT NULL, full_name TEXT, short_name TEXT,
 short_description TEXT, long_description TEXT, benefit_headline TEXT, benefit_body TEXT,
 marketing_headline TEXT, marketing_subheadline TEXT,
 image_name TEXT, image_path TEXT, icon_id TEXT,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0,
 availability_scope TEXT NOT NULL DEFAULT 'unknown' CHECK(availability_scope IN ('unknown','tenant','location')),
 cancellation_penalty_window INTEGER CHECK(cancellation_penalty_window>=0),
 cancellation_penalty_timeline_id TEXT REFERENCES policy_timeline(id),
 cancellation_full_forfeit_window INTEGER CHECK(cancellation_full_forfeit_window>=0),
 cancellation_full_forfeit_timeline_id TEXT REFERENCES policy_timeline(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,id,type_id),
 FOREIGN KEY(tenant_id,type_id) REFERENCES policy_types(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(type_id='rate' OR (cancellation_penalty_window IS NULL AND cancellation_penalty_timeline_id IS NULL AND cancellation_full_forfeit_window IS NULL AND cancellation_full_forfeit_timeline_id IS NULL))
);
CREATE INDEX idx_policies_tenant_slug ON policies(tenant_id,slug);
CREATE INDEX idx_policies_type ON policies(tenant_id,type_id,active,sort_order);
CREATE INDEX idx_policies_icon ON policies(tenant_id,icon_id);
-- Definition availability is not a property-level policy assignment.
CREATE TABLE policy_availability_locations (
 tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, location_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 PRIMARY KEY(tenant_id,policy_id,location_id),
 FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE INDEX idx_policy_availability_locations_location ON policy_availability_locations(tenant_id,location_id);
CREATE TRIGGER policy_availability_locations_scope_insert BEFORE INSERT ON policy_availability_locations
WHEN NOT EXISTS(SELECT 1 FROM policies WHERE tenant_id=NEW.tenant_id AND id=NEW.policy_id AND availability_scope='location')
BEGIN SELECT RAISE(ABORT,'policy_definition_not_location_scoped'); END;
CREATE TRIGGER policy_availability_locations_scope_update BEFORE UPDATE ON policy_availability_locations
WHEN NOT EXISTS(SELECT 1 FROM policies WHERE tenant_id=NEW.tenant_id AND id=NEW.policy_id AND availability_scope='location')
BEGIN SELECT RAISE(ABORT,'policy_definition_not_location_scoped'); END;
CREATE TRIGGER policies_availability_scope_update BEFORE UPDATE OF availability_scope ON policies
WHEN NEW.availability_scope<>'location' AND EXISTS(SELECT 1 FROM policy_availability_locations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_definition_has_location_assignments'); END;
CREATE TABLE policy_assignments (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, policy_type_id TEXT NOT NULL,
 location_id TEXT, room_type_id TEXT, rate_id TEXT,
 is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 member_only INTEGER NOT NULL DEFAULT 0 CHECK(member_only IN (0,1)),
 display_order INTEGER NOT NULL DEFAULT 0, override_priority INTEGER NOT NULL DEFAULT 0,
 booking_start_date TEXT, booking_start_time TEXT, booking_end_date TEXT, booking_end_time TEXT,
 stay_start_date TEXT, stay_start_time TEXT, stay_end_date TEXT, stay_end_time TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT,
 FOREIGN KEY(tenant_id,policy_id,policy_type_id) REFERENCES policies(tenant_id,id,type_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id),
 CHECK(
   (is_global=1 AND location_id IS NULL AND room_type_id IS NULL AND rate_id IS NULL)
   OR (is_global=0 AND (
     (policy_type_id='property' AND location_id IS NOT NULL AND room_type_id IS NULL AND rate_id IS NULL)
     OR (policy_type_id='room_type' AND room_type_id IS NOT NULL AND location_id IS NULL AND rate_id IS NULL)
     OR (policy_type_id='rate' AND rate_id IS NOT NULL AND location_id IS NULL AND room_type_id IS NULL)
   ))
 ),
 CHECK(booking_start_date IS NULL OR booking_end_date IS NULL OR booking_start_date<=booking_end_date),
 CHECK(stay_start_date IS NULL OR stay_end_date IS NULL OR stay_start_date<=stay_end_date)
);
CREATE UNIQUE INDEX idx_policy_assignments_global ON policy_assignments(tenant_id,policy_id) WHERE is_global=1;
CREATE UNIQUE INDEX idx_policy_assignments_property ON policy_assignments(tenant_id,policy_id,location_id) WHERE location_id IS NOT NULL;
CREATE UNIQUE INDEX idx_policy_assignments_room_type ON policy_assignments(tenant_id,policy_id,room_type_id) WHERE room_type_id IS NOT NULL;
CREATE UNIQUE INDEX idx_policy_assignments_rate ON policy_assignments(tenant_id,policy_id,rate_id) WHERE rate_id IS NOT NULL;
CREATE INDEX idx_policy_assignments_policy ON policy_assignments(tenant_id,policy_id,policy_type_id);
CREATE INDEX idx_policy_assignments_location ON policy_assignments(tenant_id,location_id,enabled,override_priority DESC,display_order);
CREATE INDEX idx_policy_assignments_room ON policy_assignments(tenant_id,room_type_id,enabled,override_priority DESC,display_order);
CREATE INDEX idx_policy_assignments_rate_lookup ON policy_assignments(tenant_id,rate_id,enabled,override_priority DESC,display_order);
CREATE VIEW policy_assignment_scope_violations AS
SELECT a.id AS assignment_id,a.tenant_id,a.policy_id
FROM policy_assignments a
JOIN policies p ON p.tenant_id=a.tenant_id AND p.id=a.policy_id
LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
WHERE p.availability_scope='location' AND
 (a.is_global=1 OR NOT EXISTS(
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
   AND l.location_id=COALESCE(a.location_id,rt.location_id,r.location_id)));
CREATE TRIGGER policy_assignments_scope_insert AFTER INSERT ON policy_assignments
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE assignment_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;
CREATE TRIGGER policy_assignments_scope_update AFTER UPDATE ON policy_assignments
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE assignment_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;
CREATE TRIGGER policy_availability_in_use_delete AFTER DELETE ON policy_availability_locations
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.policy_id)
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;
CREATE TRIGGER policy_availability_in_use_update AFTER UPDATE ON policy_availability_locations
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.policy_id)
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;
CREATE TRIGGER policies_assignment_scope_update AFTER UPDATE OF availability_scope ON policies
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=NEW.tenant_id AND policy_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;
CREATE TRIGGER room_types_policy_scope_location_update AFTER UPDATE OF location_id ON room_types
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations v JOIN policy_assignments a ON a.id=v.assignment_id WHERE a.tenant_id=NEW.tenant_id AND a.room_type_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;
CREATE TRIGGER rates_policy_scope_location_update AFTER UPDATE OF location_id ON rates
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations v JOIN policy_assignments a ON a.id=v.assignment_id WHERE a.tenant_id=NEW.tenant_id AND a.rate_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;
CREATE TABLE activities (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL,
 full_name TEXT, short_name TEXT, short_description TEXT, long_description TEXT,
 benefit_headline TEXT, benefit_body TEXT, marketing_headline TEXT, marketing_subheadline TEXT,
 image_name TEXT, image_path TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,slug), FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);
CREATE TABLE activity_locations (
 tenant_id TEXT NOT NULL, activity_id TEXT NOT NULL, location_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json) AND json_type(overrides_json)='object'),
 PRIMARY KEY(tenant_id,activity_id,location_id),
 FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE INDEX idx_activity_locations_location ON activity_locations(tenant_id,location_id);
""")
def insert(table,row):
    db.execute('INSERT INTO "'+table+'"('+','.join('"'+k+'"' for k in row)+') VALUES('+','.join('?' for _ in row)+')',tuple(row.values()))
common=('id','tenant_id','name','short_name','short_description','long_description','image_name','image_path','active','sort_order','created_at','updated_at')
copy_fields=('full_name','benefit_headline','benefit_body','marketing_headline','marketing_subheadline')
schedule=('booking_start_date','booking_start_time','booking_end_date','booking_end_time','stay_start_date','stay_start_time','stay_end_date','stay_end_time')
for r in old_policies:
    d={k:r[k] for k in common+('type_id','icon_id','cancellation_penalty_window','cancellation_penalty_timeline_id','cancellation_full_forfeit_window','cancellation_full_forfeit_timeline_id')}
    d['slug']=r['slug_name'];insert('policies',d)
    if r['target_table'] is not None or r['is_global']:
        a={k:r[k] for k in ('tenant_id','is_global','enabled','member_only','display_order','override_priority','created_at','updated_at')+schedule}
        a.update(id='assignment:'+r['id'],policy_id=r['id'],policy_type_id=r['type_id'])
        if r['target_table']:a[{'rates':'rate_id','locations':'location_id','room_types':'room_type_id'}[r['target_table']]]=r['target_id']
        insert('policy_assignments',a)
for r in legacy:
    d={k:r[k] for k in common+copy_fields+('slug',)}
    if r['id'] in policy_ids:
        d.update(type_id='room_type',icon_id=r['icon_id'],availability_scope='location')
        insert('policies',d)
        for sc in scopes[r['id']]:
            insert('policy_availability_locations',dict(tenant_id=sc['tenant_id'],policy_id=r['id'],location_id=sc['location_id'],enabled=sc['enabled']))
        table='policies'
    else:
        insert('activities',d)
        for sc in scopes[r['id']]:
            insert('activity_locations',dict(tenant_id=sc['tenant_id'],activity_id=r['id'],location_id=sc['location_id'],enabled=sc['enabled'],overrides_json=sc['overrides_json']))
        table='activities'
    # Verify the complete moved payload before removing the old record.
    assert tuple(db.execute('SELECT '+','.join('"'+k+'"' for k in d)+' FROM '+table+' WHERE id=?',(r['id'],)).fetchone())==tuple(d.values())
    db.execute("UPDATE content_provenance SET target_table=? WHERE tenant_id=? AND target_table='amenities_features' AND target_id=?",(table,r['tenant_id'],r['id']))
    db.execute('DELETE FROM amenity_feature_locations WHERE tenant_id=? AND amenity_feature_id=?',(r['tenant_id'],r['id']))
    db.execute('DELETE FROM amenities_features WHERE tenant_id=? AND id=?',(r['tenant_id'],r['id']))
for ref in refs:
    if ref['disposition']=='assigned':
        insert('policy_assignments',dict(id='source-assignment:'+ref['room_type_id']+':'+ref['policy_id'],tenant_id=ref['tenant_id'],policy_id=ref['policy_id'],policy_type_id='room_type',room_type_id=ref['room_type_id'],display_order=ref['source_ordinal']))
# Persist exact legacy references and their dispositions outside the runtime schema.
# The original source snapshot and review DB are also immutable.
db.execute('ALTER TABLE room_types DROP COLUMN webflow_policy_ids')
for sql in policy_icon_triggers:db.executescript(sql+';')
db.commit();db.execute('PRAGMA foreign_keys=ON')
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('SELECT count(*) FROM policy_assignment_scope_violations').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM amenities_features WHERE type_id IS NULL').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM room_type_amenities').fetchone()[0]==source.execute('SELECT count(*) FROM room_type_amenities').fetchone()[0]
assert db.execute('SELECT count(*) FROM photo_hotspot_import_queue').fetchone()[0]==238
assert db.execute("SELECT count(*) FROM policy_assignments WHERE policy_type_id='rate'").fetchone()[0]==4
assert db.execute("SELECT count(*) FROM policy_assignments WHERE policy_type_id='room_type'").fetchone()[0]==sum(r['disposition']=='assigned' for r in refs)
# The complete migrated schema is independently replayable.
sql=[r['sql'] for r in db.execute("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name")]
ddl='-- M3 domain candidate; schema only, awaiting M4 finalization and separate seed data.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for s in sql)+'\n'
probe=sqlite3.connect(':memory:');probe.executescript(ddl);probe.execute('PRAGMA foreign_keys=ON');assert not probe.execute('PRAGMA foreign_key_check').fetchall();probe.close()
dest=sqlite3.connect(args.destination);db.backup(dest);dest.close()
(args.output/'target-schema-draft.sql').write_text(ddl)
report={'legacy_policy_records_moved':len(policy_ids),'legacy_activity_records_moved':1,'existing_rate_policies_preserved':len(old_policies),'source_room_policy_reference_counts':dict(collections.Counter(r['disposition'] for r in refs)),'room_policy_source_references':refs,'legacy_classification_metadata':[{k:r[k] for k in ('id','tenant_id','category_id','type_id','is_global','auto_include_in_rooms')} for r in legacy],'policy_assignment_model':'One reusable definition, one typed assignment table, and separate definition availability. No duplicated policy text on assignment rows. One assignment per target and policy proposed; date overrides are represented by separate definitions if required.','retired_tables':['location_policies','room_type_policies'],'retired_column':'room_types.webflow_policy_ids','historical_snapshot_handling':'Immutable snapshot payloads remain as evidence; regenerate and review active pointers during M5, after schema approval.','integrity_check':'pass','foreign_key_check':'pass'}
(args.output/'policy-activity-evidence.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k not in ('room_policy_source_references','legacy_classification_metadata')},indent=2))
