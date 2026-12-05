#!/usr/bin/env python3
"""Exercise normalized M3 constraints against the populated candidate in memory."""
import argparse
import collections
import json
import pathlib
import sqlite3

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('candidate',type=pathlib.Path)
p.add_argument('schema',type=pathlib.Path)
p.add_argument('report',type=pathlib.Path)
args=p.parse_args()
src=sqlite3.connect(args.candidate.resolve().as_uri()+'?mode=ro',uri=True)
db=sqlite3.connect(':memory:');src.backup(db)
db.execute('PRAGMA foreign_keys=ON')
assert db.execute('PRAGMA foreign_keys').fetchone()[0]==1
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not db.execute('PRAGMA foreign_key_check').fetchall()
def catalog(c):
    return {(r[0],r[1]) for r in c.execute("SELECT type,name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'")}
fresh=sqlite3.connect(':memory:');fresh.executescript(args.schema.read_text());fresh.execute('PRAGMA foreign_keys=ON')
assert catalog(fresh)==catalog(db)
assert not fresh.execute('PRAGMA foreign_key_check').fetchall()
fresh.close()
results=[]
def good(label,sql,params=()):
    db.execute(sql,params);results.append(dict(test=label,outcome='pass'))
def bad(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError as e:results.append(dict(test=label,outcome='pass',rejection=str(e)))
    else:raise AssertionError('Accepted invalid relationship: '+label)

db.execute('SAVEPOINT validation')
try:
    for t in ('m3-a','m3-b'):
        db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
        db.execute('INSERT INTO locations(id,tenant_id,slug,name) VALUES(?,?,?,?)',(t+'-loc',t,t,t))
        db.execute('INSERT INTO buildings(id,tenant_id,location_id,name) VALUES(?,?,?,?)',(t+'-bld',t,t+'-loc',t))
        db.execute('INSERT INTO room_types(id,tenant_id,location_id,mews_room_category_id,name,building_id) VALUES(?,?,?,?,?,?)',(t+'-room',t,t+'-loc',t+'-mews',t,t+'-bld'))
        db.execute('INSERT INTO amenities_features(id,tenant_id,name) VALUES(?,?,?)',(t+'-amenity',t,t))
        db.execute('INSERT INTO media_assets(id,tenant_id,location_id,kind) VALUES(?,?,?,?)',(t+'-asset',t,t+'-loc','image'))
        db.execute('INSERT INTO media_versions(id,tenant_id,media_asset_id,version) VALUES(?,?,?,?)',(t+'-v1',t,t+'-asset',1))
        db.execute('UPDATE media_assets SET current_version_id=? WHERE id=?',(t+'-v1',t+'-asset'))
        db.execute('INSERT INTO outlets(id,tenant_id,location_id,name) VALUES(?,?,?,?)',(t+'-outlet',t,t+'-loc',t))
        db.execute('INSERT INTO content_items(id,tenant_id,location_id,kind,slug) VALUES(?,?,?,?,?)',(t+'-content',t,t+'-loc','extra','test'))
        db.execute('INSERT INTO content_revisions(id,content_item_id,revision,payload_json) VALUES(?,?,?,?)',(t+'-rev',t+'-content',1,'{}'))
        db.execute('UPDATE content_items SET current_revision_id=? WHERE id=?',(t+'-rev',t+'-content'))
    good('Same-tenant amenity assignment','INSERT INTO room_type_amenities(tenant_id,room_type_id,amenity_id) VALUES(?,?,?)',('m3-a','m3-a-room','m3-a-amenity'))
    bad('Cross-tenant building location','INSERT INTO buildings(id,tenant_id,location_id,name) VALUES(?,?,?,?)',('bad-building','m3-a','m3-b-loc','bad'))
    bad('Cross-tenant room building','UPDATE room_types SET building_id=? WHERE id=?',('m3-b-bld','m3-a-room'))
    bad('Cross-tenant room amenity','INSERT INTO room_type_amenities(tenant_id,room_type_id,amenity_id) VALUES(?,?,?)',('m3-a','m3-a-room','m3-b-amenity'))
    bad('Cannot move referenced room to another tenant','UPDATE room_types SET tenant_id=?,location_id=?,building_id=? WHERE id=?',('m3-b','m3-b-loc','m3-b-bld','m3-a-room'))
    good('Owned revision pointer','INSERT INTO content_item_pointers(tenant_id,content_item_id,working_revision_id) VALUES(?,?,?)',('m3-a','m3-a-content','m3-a-rev'))
    bad('Cross-content revision pointer','UPDATE content_item_pointers SET working_revision_id=? WHERE content_item_id=?',('m3-b-rev','m3-a-content'))
    bad('Cross-content published revision','UPDATE content_items SET current_revision_id=? WHERE id=?',('m3-b-rev','m3-a-content'))
    bad('Referenced content revision cannot be reparented','UPDATE content_revisions SET content_item_id=? WHERE id=?',('m3-b-content','m3-a-rev'))
    bad('Cannot delete pointed-to content revision','DELETE FROM content_revisions WHERE id=?',('m3-a-rev',))
    bad('Malformed revision JSON','INSERT INTO content_revisions(id,content_item_id,revision,payload_json) VALUES(?,?,?,?)',('bad-rev','m3-a-content',2,'not-json'))
    good('Typed placement in same tenant','INSERT INTO media_placements(id,tenant_id,media_asset_id,room_type_id,placement_type) VALUES(?,?,?,?,?)',('m3-a-place','m3-a','m3-a-asset','m3-a-room','room_gallery'))
    assert db.execute("SELECT target_table,target_id FROM media_placements WHERE id='m3-a-place'").fetchone()==('room_types','m3-a-room')
    bad('Cross-tenant typed placement','INSERT INTO media_placements(id,tenant_id,media_asset_id,room_type_id,placement_type) VALUES(?,?,?,?,?)',('bad-place','m3-a','m3-a-asset','m3-b-room','room_gallery'))
    bad('Placement cannot have multiple typed targets','INSERT INTO media_placements(id,tenant_id,media_asset_id,room_type_id,outlet_id,placement_type) VALUES(?,?,?,?,?,?)',('bad-place','m3-a','m3-a-asset','m3-a-room','m3-a-outlet','room_gallery'))
    bad('Placement requires a target','INSERT INTO media_placements(id,tenant_id,media_asset_id,placement_type) VALUES(?,?,?,?)',('bad-place','m3-a','m3-a-asset','room_gallery'))
    bad('Cross-asset current media version','UPDATE media_assets SET current_version_id=? WHERE id=?',('m3-b-v1','m3-a-asset'))
    bad('Cross-tenant media version','INSERT INTO media_versions(id,tenant_id,media_asset_id,version) VALUES(?,?,?,?)',('bad-version','m3-a','m3-b-asset',2))
    bad('Cross-asset file facts','INSERT INTO media_version_files(version_id,tenant_id,media_asset_id) VALUES(?,?,?)',('m3-b-v1','m3-a','m3-a-asset'))
    good('Verified same-asset version facts','INSERT INTO media_version_files(version_id,tenant_id,media_asset_id,sha256) VALUES(?,?,?,?)',('m3-a-v1','m3-a','m3-a-asset','a'*64))
    bad('Media master tenant immutable','UPDATE media_assets SET tenant_id=? WHERE id=?',('m3-b','m3-a-asset'))
    good('Valid same-asset hotspot','INSERT INTO photo_hotspot_mappings(id,tenant_id,media_asset_id,placement_id,amenity_id,source_x,source_y,source_version_id) VALUES(?,?,?,?,?,?,?,?)',('m3-hotspot','m3-a','m3-a-asset','m3-a-place','m3-a-amenity',.4,.6,'m3-a-v1'))
    bad('Cross-asset hotspot version','UPDATE photo_hotspot_mappings SET source_version_id=? WHERE id=?',('m3-b-v1','m3-hotspot'))
    bad('Cross-tenant hotspot amenity','UPDATE photo_hotspot_mappings SET amenity_id=? WHERE id=?',('m3-b-amenity','m3-hotspot'))
    bad('Hotspot draft asset must match mapping','INSERT INTO photo_hotspot_drafts(mapping_id,tenant_id,media_asset_id,snapshot_json) VALUES(?,?,?,?)',('m3-hotspot','m3-a','m3-b-asset','{}'))
    bad('Hotspot revision version must match asset','INSERT INTO photo_hotspot_mapping_revisions(id,tenant_id,mapping_id,media_asset_id,to_version_id,action,snapshot_json) VALUES(?,?,?,?,?,?,?)',('bad-hotspot-rev','m3-a','m3-hotspot','m3-a-asset','m3-b-v1','review','{}'))
    conflict=db.execute('SELECT tenant_id,media_asset_id,alias_type,alias_value FROM media_alias_conflicts LIMIT 1').fetchone()
    bad('Unresolved alias cannot become canonical','INSERT INTO media_aliases(id,tenant_id,media_asset_id,alias_type,alias_value) VALUES(?,?,?,?,?)',('bad-alias',)+conflict)
    good('Tenant-wide snapshot','INSERT INTO published_snapshots(tenant_id,location_id,collection,version,payload_json,item_count,checksum) VALUES(?,?,?,?,?,?,?)',('m3-a','','test','v1','[]',0,'test'))
    good('Pointer to same-scope snapshot','INSERT INTO snapshot_pointers(tenant_id,location_id,collection,current_version) VALUES(?,?,?,?)',('m3-a','','test','v1'))
    bad('Pointer cannot select missing version','UPDATE snapshot_pointers SET current_version=? WHERE tenant_id=? AND collection=?',('missing','m3-a','test'))
    bad('Cannot delete referenced snapshot','DELETE FROM published_snapshots WHERE tenant_id=? AND collection=?',('m3-a','test'))
    bad('Snapshot location must belong to tenant','INSERT INTO published_snapshots(tenant_id,location_id,collection,version,payload_json,item_count,checksum) VALUES(?,?,?,?,?,?,?)',('m3-a','m3-b-loc','test','v2','[]',0,'test'))
    policy='m3-policy'
    db.execute('INSERT INTO policies(id,tenant_id,type_id,name,slug,availability_scope) VALUES(?,?,?,?,?,?)',(policy,'m3-a','room_type','Test','test','location'))
    db.execute('INSERT INTO policy_availability_locations(tenant_id,policy_id,location_id) VALUES(?,?,?)',('m3-a',policy,'m3-a-loc'))
    good('Typed room policy in allowed property','INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,room_type_id) VALUES(?,?,?,?,?)',('m3-policy-link','m3-a',policy,'room_type','m3-a-room'))
    bad('Policy type cannot change through assignment','INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,location_id) VALUES(?,?,?,?,?)',('bad-policy-link','m3-a',policy,'property','m3-a-loc'))
    bad('Location-scoped policy cannot be global','INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,is_global) VALUES(?,?,?,?,?)',('bad-policy-link','m3-a',policy,'room_type',1))
    bad('Cross-tenant policy target','INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,room_type_id) VALUES(?,?,?,?,?)',('bad-policy-link','m3-a',policy,'room_type','m3-b-room'))
    db.execute("INSERT INTO locations(id,tenant_id,slug,name) VALUES('m3-a-loc2','m3-a','other','Other')")
    db.execute("INSERT INTO room_types(id,tenant_id,location_id,mews_room_category_id,name) VALUES('m3-a-room2','m3-a','m3-a-loc2','mews2','Other')")
    bad('Same-tenant policy outside assigned property','INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,room_type_id) VALUES(?,?,?,?,?)',('bad-policy-link','m3-a',policy,'room_type','m3-a-room2'))
    bad('Cannot disable assigned policy availability','UPDATE policy_availability_locations SET enabled=0 WHERE policy_id=?',(policy,))
    bad('Cannot delete assigned policy availability','DELETE FROM policy_availability_locations WHERE policy_id=?',(policy,))
    good('Onsite venue belongs to event property','INSERT INTO events(id,tenant_id,location_id,title,venue_type,venue_outlet_id,time_zone,starts_at,recurrence_type) VALUES(?,?,?,?,?,?,?,?,?)',('m3-event','m3-a','m3-a-loc','Test','onsite','m3-a-outlet','America/New_York','2026-12-01T13:00:00Z','one_time'))
    bad('Onsite venue cannot belong to another tenant','UPDATE events SET venue_outlet_id=? WHERE id=?',('m3-b-outlet','m3-event'))
    bad('Onsite venue cannot belong to another property','UPDATE events SET location_id=? WHERE id=?',('m3-a-loc2','m3-event'))
    bad('One-time event cannot acquire weekdays','INSERT INTO event_recurrence_weekdays(tenant_id,event_id,weekday) VALUES(?,?,?)',('m3-a','m3-event',2))
    bad('Invalid event recurrence end','UPDATE events SET recurrence_type=?,recurrence_end_at=? WHERE id=?',('weekly','2026-11-01T13:00:00Z','m3-event'))
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
finally:
    db.execute('ROLLBACK TO validation');db.execute('RELEASE validation')
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not db.execute('PRAGMA foreign_key_check').fetchall()
stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
tables=[r[0] for r in db.execute("SELECT name FROM sqlite_schema WHERE type='table'")]
stats['columns']=sum(len(db.execute('PRAGMA table_xinfo("'+t+'")').fetchall()) for t in tables)
stats['foreign_keys']=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list("'+t+'")')}) for t in tables)
report=dict(tests=len(results),passed=len(results),integrity_check='pass',foreign_key_check='pass',schema_replay='pass',catalog=stats,results=results)
args.report.write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k!='results'},indent=2))
