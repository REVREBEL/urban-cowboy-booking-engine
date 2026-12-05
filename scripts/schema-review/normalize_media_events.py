#!/usr/bin/env python3
"""M3 provider-neutral media and explicit event/placement relations.

This operates on a read-only input SQLite snapshot and creates a separate
candidate. Source aliases are identities, not verification of image geometry.
"""
import argparse
import collections
import csv
import hashlib
import json
import pathlib
import sqlite3
from datetime import datetime
from zoneinfo import ZoneInfo

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=pathlib.Path)
p.add_argument('destination',type=pathlib.Path)
p.add_argument('output',type=pathlib.Path)
args=p.parse_args()
assert args.source.resolve()!=args.destination.resolve()
assert not args.destination.exists(),'Refusing to overwrite existing candidate'
args.output.mkdir(parents=True,exist_ok=True)
root=pathlib.Path(__file__).resolve().parents[2]
source=sqlite3.connect(args.source.resolve().as_uri()+'?mode=ro',uri=True)
db=sqlite3.connect(':memory:');source.backup(db);db.row_factory=sqlite3.Row
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
db.execute('PRAGMA foreign_keys=OFF')
def read(table):
    return list(map(dict,db.execute('SELECT * FROM "'+table+'"')))
def insert(table,row):
    db.execute('INSERT INTO "'+table+'"('+','.join('"'+k+'"' for k in row)+') VALUES('+','.join('?' for _ in row)+')',tuple(row.values()))
def assert_row(table,row,key='id'):
    cols=','.join('"'+k+'"' for k in row)
    assert tuple(db.execute('SELECT '+cols+' FROM "'+table+'" WHERE "'+key+'"=?',(row[key],)).fetchone())==tuple(row.values()),(table,row[key])
def ensure_key(table,cols):
    for x in db.execute('PRAGMA index_list("'+table+'")'):
        if x['unique'] and not x['partial'] and tuple(r['name'] for r in db.execute('PRAGMA index_xinfo("'+x['name']+'")') if r['key'])==cols:return
    db.execute('CREATE UNIQUE INDEX "idx_'+table+'_'+'_'.join(cols)+'" ON "'+table+'"('+','.join('"'+k+'"' for k in cols)+')')
def schema_objects(t,kind):
    return [r['sql'] for r in db.execute('SELECT sql FROM sqlite_schema WHERE tbl_name=? AND type=? AND sql IS NOT NULL ORDER BY name',(t,kind))]

assets=read('media_assets');metadata={r['media_asset_id']:r for r in read('media_assets_metadata')};versions=read('media_versions');placements=read('media_placements');events=read('events')
assert {r['id'] for r in assets}==set(metadata)
assert not read('media_version_files') and not read('media_version_fingerprints'),'Uploaded file/fingerprint data requires explicit migration'
assert all(r['tenant_id']==metadata[r['id']]['tenant_id'] and r['created_at']==metadata[r['id']]['created_at'] and r['updated_at']==metadata[r['id']]['updated_at'] for r in assets)
version_by_id={r['id']:r for r in versions}
by_asset={r['id']:r for r in assets}
assert all(r['squarespace_asset_id'].startswith('webflow_file_id:') and r['squarespace_url'].startswith('https://cdn.prod.website-files.com/') for r in versions)
legacy_urls=[]
for a in assets:
    m=metadata[a['id']];v=version_by_id.get(m['current_version_id'])
    if v:
        assert a['squarespace_asset_id']==v['squarespace_asset_id']
        assert a['width']==v['width'] and a['height']==v['height']
        if a['squarespace_url'] and a['squarespace_url']!=v['squarespace_url']:
            legacy_urls.append((a['tenant_id'],a['id'],a['squarespace_url']))
    else:
        assert all(a[k] is None for k in ('squarespace_asset_id','squarespace_url','width','height'))
        refs=list(map(dict,db.execute("SELECT * FROM media_source_references WHERE candidate_media_asset_id=? AND source_collection='Add Ons' AND source_field='image'",(a['id'],))))
        assert len(refs)==1 and refs[0]['source_file_id'] and refs[0]['source_url'],a['id']
        ref=refs[0];vid='source-version:'+a['id'];m['current_version_id']=vid
        versions.append(dict(id=vid,media_asset_id=a['id'],version=1,squarespace_asset_id='webflow_file_id:'+ref['source_file_id'],squarespace_url=ref['source_url'],width=None,height=None,created_at=a['created_at']))

# Event recurrence is grounded in the approved DST-safe local-calendar contract.
defs=json.loads((root/'docs/generated/schema-coverage-20261202/webflow-live-field-definitions.json').read_text())
opts={f['slug']:{x['id']:x['name'] for x in f.get('options',[])} for g in defs if g['collection']=='Events' for f in g['fields']}
with next((root/'webflow_cms_export').glob('* - Events.csv')).open(encoding='utf-8-sig',newline='') as f:
    event_source={r['id']:r for r in csv.DictReader(f)}
assert {e['id'] for e in events}==set(event_source)
def instant(v):return datetime.fromisoformat(v.replace('Z','+00:00'))
days={'Sunday':0,'Monday':1,'Tueday':2,'Wednesday':3,'Thursday':4,'Friday':5,'Saturday':6}
event_rows=[];weekdays=[];event_proofs=[]
for e in events:
    s=event_source[e['id']];schedule=json.loads(e['recurrence_rule']);r=schedule['recurrenceRule'];tz=ZoneInfo(e['time_zone'])
    kind=opts['recurrence-type'].get(s['recurrence-type'],'One Time').lower().replace(' ','_')
    anchor=s['datetime'] or s['recurring-start'];until=s['recurring-end'] or None
    expected_days=([days[opts['repeat-on'][s['repeat-on']]]] if s['repeat-on'] and opts['repeat-on'][s['repeat-on']]!='Everyday' else list(range(7)) if s['repeat-on'] else [])
    assert e['starts_at']==anchor and e['ends_at']==(s['datetime-end'] or None)
    assert (r['type'],r['every'],r['weekdays'],r['timeZone'])==(kind,int(s['repeat-every'] or 1),expected_days,e['time_zone'])
    assert r['localStartDate']==instant(anchor).astimezone(tz).date().isoformat()
    assert r['localTime']==instant(anchor).astimezone(tz).strftime('%H:%M')
    assert r['untilLocalDate']==(instant(until).astimezone(tz).date().isoformat() if until else None)
    assert int(schedule['adultsOnly'])==e['adults_only_21']
    assert s['onsite']=='true' and s['offsite-event']=='false' and not s['onsite-custom-location'] and not s['offsite-event-location']
    assert schedule['venueType']=='onsite' and s['onsite-event-location']==e['venue']
    assert db.execute('SELECT 1 FROM outlets WHERE tenant_id=? AND location_id=? AND id=?',(e['tenant_id'],e['location_id'],e['venue'])).fetchone()
    assert (e['description'] or '').strip()==(e['short_description'] or '').strip()
    assert e['media_asset_id'] is None,'Direct event media needs explicit placement conversion'
    row={k:v for k,v in e.items() if k not in ('description','venue','recurrence_rule','media_asset_id')}
    row.update(venue_type='onsite',venue_outlet_id=e['venue'],recurrence_type=kind,repeat_every=int(s['repeat-every'] or 1),recurrence_end_at=until,status='archived' if s['isArchived']=='true' else 'draft' if s['isDraft']=='true' else 'published')
    event_rows.append(row)
    for day in expected_days:weekdays.append(dict(tenant_id=e['tenant_id'],event_id=e['id'],weekday=day))
    event_proofs.append(dict(id=e['id'],source_anchor=anchor,source_recurrence_end=until,local_start_date=r['localStartDate'],local_time=r['localTime'],until_local_date=r['untilLocalDate'],recurrence_type=kind,weekdays=expected_days,venue_outlet_id=e['venue']))

# Preserve all relevant pre-existing triggers (asset/version immutable identity,
# event Boolean domains), indexes that still make sense and source row counts.
asset_triggers=schema_objects('media_assets','trigger')
version_triggers=schema_objects('media_versions','trigger')
# Remove legacy metadata table and replaced storage structures. No other table
# may be dependent on metadata or fingerprints by FK.
for t in ('media_assets_metadata','media_version_fingerprints'):
    for other, in db.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
        if other==t:continue
        assert not any(f['table']==t for f in db.execute('PRAGMA foreign_key_list("'+other+'")')),(t,other)
db.executescript('DROP TABLE media_assets_metadata; DROP TABLE media_version_fingerprints; DROP TABLE media_version_files; DROP TABLE media_placements; DROP TABLE media_versions; DROP TABLE media_assets; DROP TABLE events;')
ensure_key('outlets',('tenant_id','id'));ensure_key('outlets',('tenant_id','location_id','id'))
ensure_key('buildings',('tenant_id','id'))
db.executescript("""
CREATE TABLE media_assets (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT,
 kind TEXT NOT NULL, original_filename TEXT, alt_text TEXT,
 description TEXT, caption TEXT, tags TEXT CHECK(tags IS NULL OR (json_valid(tags) AND json_type(tags)='array')),
 attribution TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
 current_version_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(id,current_version_id) REFERENCES media_versions(media_asset_id,id)
);
CREATE INDEX idx_media_assets_scope_kind ON media_assets(tenant_id,location_id,kind,id);
CREATE INDEX idx_media_assets_tenant_kind ON media_assets(tenant_id,kind,id);
CREATE INDEX idx_media_assets_tenant_status ON media_assets(tenant_id,status);
CREATE TABLE media_versions (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), source_system TEXT, source_external_id TEXT, source_url TEXT,
 width INTEGER CHECK(width>0), height INTEGER CHECK(height>0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(media_asset_id,version), UNIQUE(media_asset_id,id),
 UNIQUE(tenant_id,media_asset_id,id),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id)
);
-- One file-facts row per version. Delivery and fingerprints are optional;
-- source URL-only assets have no invented file hashes or geometry.
CREATE TABLE media_version_files (
 version_id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 delivery_provider TEXT, provider_file_id TEXT, provider_version TEXT,
 sha256 TEXT CHECK(sha256 IS NULL OR (length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-fA-F]*')),
 phash TEXT, exif_orientation INTEGER CHECK(exif_orientation BETWEEN 1 AND 8),
 byte_size INTEGER CHECK(byte_size>=0), mime_type TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,delivery_provider,provider_file_id,provider_version),
 UNIQUE(tenant_id,media_asset_id,version_id),
 FOREIGN KEY(tenant_id,media_asset_id,version_id) REFERENCES media_versions(tenant_id,media_asset_id,id),
 CHECK(provider_file_id IS NULL OR delivery_provider IS NOT NULL),
 CHECK(provider_version IS NULL OR provider_file_id IS NOT NULL)
);
CREATE TABLE events (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, title TEXT NOT NULL,
 slug TEXT, short_description TEXT, long_description TEXT, read_more_url TEXT,
 adults_only_21 INTEGER CHECK(adults_only_21 IN (0,1)),
 venue_type TEXT NOT NULL CHECK(venue_type IN ('onsite','offsite','custom','unknown')),
 venue_outlet_id TEXT, venue_building_id TEXT, venue_name TEXT,
 onsite_location_id TEXT GENERATED ALWAYS AS (CASE WHEN venue_type='onsite' THEN location_id END) VIRTUAL,
 time_zone TEXT NOT NULL, starts_at TEXT NOT NULL CHECK(julianday(starts_at) IS NOT NULL),
 ends_at TEXT CHECK(ends_at IS NULL OR (julianday(ends_at) IS NOT NULL AND julianday(ends_at)>=julianday(starts_at))),
 recurrence_type TEXT NOT NULL CHECK(recurrence_type IN ('one_time','daily','weekly','monthly')),
 repeat_every INTEGER NOT NULL DEFAULT 1 CHECK(repeat_every>0),
 recurrence_end_at TEXT CHECK(recurrence_end_at IS NULL OR (julianday(recurrence_end_at) IS NOT NULL AND julianday(recurrence_end_at)>=julianday(starts_at))),
 capacity INTEGER CHECK(capacity>=0),
 display_flag INTEGER NOT NULL DEFAULT 1 CHECK(display_flag IN (0,1)),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,venue_outlet_id) REFERENCES outlets(tenant_id,id),
 FOREIGN KEY(tenant_id,venue_building_id) REFERENCES buildings(tenant_id,id),
 FOREIGN KEY(tenant_id,onsite_location_id,venue_outlet_id) REFERENCES outlets(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,onsite_location_id,venue_building_id) REFERENCES buildings(tenant_id,location_id,id),
 CHECK((venue_type='onsite' AND (venue_outlet_id IS NOT NULL)+(venue_building_id IS NOT NULL)=1 AND venue_name IS NULL)
    OR (venue_type='offsite' AND venue_building_id IS NULL AND (venue_outlet_id IS NOT NULL)+(venue_name IS NOT NULL)=1)
    OR (venue_type='custom' AND venue_name IS NOT NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)
    OR (venue_type='unknown' AND venue_name IS NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)),
 CHECK(recurrence_type<>'one_time' OR (repeat_every=1 AND recurrence_end_at IS NULL))
);
CREATE INDEX idx_events_scope_status_starts ON events(tenant_id,location_id,status,display_flag,starts_at,id);
CREATE INDEX idx_events_venue_outlet ON events(tenant_id,venue_outlet_id);
CREATE INDEX idx_events_venue_building ON events(tenant_id,venue_building_id);
CREATE TABLE event_recurrence_weekdays (
 tenant_id TEXT NOT NULL, event_id TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 PRIMARY KEY(tenant_id,event_id,weekday),
 FOREIGN KEY(tenant_id,event_id) REFERENCES events(tenant_id,id) ON DELETE CASCADE
);
CREATE TRIGGER event_weekdays_one_time_insert BEFORE INSERT ON event_recurrence_weekdays
WHEN EXISTS(SELECT 1 FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id AND recurrence_type='one_time')
BEGIN SELECT RAISE(ABORT,'one_time_event_has_no_weekdays'); END;
CREATE TRIGGER event_weekdays_one_time_update BEFORE UPDATE ON event_recurrence_weekdays
WHEN EXISTS(SELECT 1 FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id AND recurrence_type='one_time')
BEGIN SELECT RAISE(ABORT,'one_time_event_has_no_weekdays'); END;
CREATE TRIGGER events_recurrence_one_time_update BEFORE UPDATE OF recurrence_type ON events
WHEN NEW.recurrence_type='one_time' AND EXISTS(SELECT 1 FROM event_recurrence_weekdays WHERE tenant_id=OLD.tenant_id AND event_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'remove_event_weekdays_first'); END;
""")
# Media placement target is an enforced typed relationship. The descriptive
# target table and ID are computed, never caller-controlled.
targets={'room_type_id':'room_types','extra_id':'extras','building_id':'buildings','location_id':'locations','rate_id':'rates','amenity_id':'amenities_features','outlet_id':'outlets','event_id':'events','policy_id':'policies','activity_id':'activities','content_item_id':'content_items','upgrade_id':'upgrades'}
for table in targets.values():ensure_key(table,('tenant_id','id'))
case='CASE '+ ' '.join("WHEN "+col+" IS NOT NULL THEN '"+table+"'" for col,table in targets.items())+' END'
typed_cols=',\n '.join(col+' TEXT' for col in targets)
target_fks=',\n '.join('FOREIGN KEY(tenant_id,'+col+') REFERENCES '+table+'(tenant_id,id)' for col,table in targets.items())
oneof='+'.join('('+col+' IS NOT NULL)' for col in targets)
db.executescript(f"""
CREATE TABLE media_placements (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 {typed_cols},
 target_table TEXT GENERATED ALWAYS AS ({case}) VIRTUAL,
 target_id TEXT GENERATED ALWAYS AS (COALESCE({','.join(targets)})) VIRTUAL,
 placement_type TEXT NOT NULL CHECK(length(trim(placement_type))>0),
 alt_text_override TEXT, caption_override TEXT, description_override TEXT,
 display_order INTEGER NOT NULL DEFAULT 0 CHECK(display_order>=0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,media_asset_id,id),
 UNIQUE(tenant_id,target_table,target_id,placement_type,media_asset_id),
 UNIQUE(tenant_id,target_table,target_id,placement_type,display_order),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id),
 {target_fks},
 CHECK({oneof}=1)
);
CREATE INDEX idx_media_placements_asset ON media_placements(tenant_id,media_asset_id);
""")
for col in targets:
    db.execute('CREATE INDEX idx_media_placements_'+col+' ON media_placements(tenant_id,'+col+')')
for a in assets:
    row={k:v for k,v in a.items() if k not in ('squarespace_asset_id','squarespace_url','width','height')}
    row.update({k:metadata[a['id']][k] for k in ('description','caption','tags','attribution','status','current_version_id')})
    insert('media_assets',row);assert_row('media_assets',row)
# Collect all claims before changing the canonical alias registry. A wrapper
# alias is not proof that two immutable masters are the same image.
claims=collections.defaultdict(list)
for a in read('media_aliases'):
    claims[(a['tenant_id'],a['alias_type'],a['alias_value'])].append((a['media_asset_id'],'existing_alias',a['id'],a['created_at']))
for v in versions:
    a=by_asset[v['media_asset_id']]
    for typ,value in [('webflow_file_id',v['squarespace_asset_id'].split(':',1)[1]),('source_url',v['squarespace_url'])]:
        claims[(a['tenant_id'],typ,value)].append((a['id'],'version_source',v['id'],v['created_at']))
for tenant,aid,url in legacy_urls:claims[(tenant,'source_url',url)].append((aid,'legacy_asset_url',aid,by_asset[aid]['created_at']))
conflicts={k:rows for k,rows in claims.items() if len({r[0] for r in rows})>1}
db.executescript("""
CREATE TABLE media_alias_conflicts (
 tenant_id TEXT NOT NULL, alias_type TEXT NOT NULL, alias_value TEXT NOT NULL,
 media_asset_id TEXT NOT NULL, claim_source TEXT NOT NULL CHECK(claim_source IN ('existing_alias','version_source','legacy_asset_url')),
 claim_id TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(tenant_id,alias_type,alias_value,media_asset_id,claim_source,claim_id),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id)
);
CREATE INDEX idx_media_alias_conflicts_asset ON media_alias_conflicts(tenant_id,media_asset_id);
CREATE TRIGGER media_aliases_conflict_insert BEFORE INSERT ON media_aliases
WHEN EXISTS(SELECT 1 FROM media_alias_conflicts c WHERE c.tenant_id=NEW.tenant_id AND c.alias_type=NEW.alias_type AND c.alias_value=NEW.alias_value)
BEGIN SELECT RAISE(ABORT,'unresolved_media_alias_conflict'); END;
CREATE TRIGGER media_aliases_conflict_update BEFORE UPDATE ON media_aliases
WHEN EXISTS(SELECT 1 FROM media_alias_conflicts c WHERE c.tenant_id=NEW.tenant_id AND c.alias_type=NEW.alias_type AND c.alias_value=NEW.alias_value)
BEGIN SELECT RAISE(ABORT,'unresolved_media_alias_conflict'); END;
""")
for (tenant,typ,value),rows in conflicts.items():
    for aid,origin,claim_id,created in rows:
        insert('media_alias_conflicts',dict(tenant_id=tenant,alias_type=typ,alias_value=value,media_asset_id=aid,claim_source=origin,claim_id=claim_id,created_at=created))
    db.execute('DELETE FROM media_aliases WHERE tenant_id=? AND alias_type=? AND alias_value=?',(tenant,typ,value))
def alias(tenant,aid,typ,value,created_at):
    if (tenant,typ,value) in conflicts:return
    match=db.execute('SELECT media_asset_id FROM media_aliases WHERE tenant_id=? AND alias_type=? AND alias_value=?',(tenant,typ,value)).fetchone()
    if match:assert match[0]==aid,(typ,value,aid);return
    key=hashlib.sha256((tenant+'\0'+typ+'\0'+value).encode()).hexdigest()[:32]
    insert('media_aliases',dict(id='normalized-alias:'+key,tenant_id=tenant,media_asset_id=aid,alias_type=typ,alias_value=value,created_at=created_at))
for v in versions:
    a=by_asset[v['media_asset_id']];row={k:x for k,x in v.items() if k not in ('squarespace_asset_id','squarespace_url')}
    row.update(tenant_id=a['tenant_id'],source_system='webflow_cms',source_external_id=v['squarespace_asset_id'].split(':',1)[1],source_url=v['squarespace_url'])
    insert('media_versions',row);assert_row('media_versions',row)
    alias(a['tenant_id'],a['id'],'webflow_file_id',row['source_external_id'],v['created_at'])
    alias(a['tenant_id'],a['id'],'source_url',row['source_url'],v['created_at'])
for tenant,aid,url in legacy_urls:alias(tenant,aid,'source_url',url,by_asset[aid]['created_at'])
# Re-evaluate candidates against the complete, unambiguous alias registry.
# Do not turn a conflict into a match merely because another URL is present.
source_before=db.execute('SELECT count(candidate_media_asset_id) FROM media_source_references').fetchone()[0]
hotspot_before=db.execute('SELECT count(candidate_media_asset_id) FROM photo_hotspot_import_queue').fetchone()[0]
def candidate_for(tenant,fid,url):
    if (tenant,'webflow_file_id',fid) in conflicts or (tenant,'source_url',url) in conflicts:return None
    rows=db.execute("SELECT DISTINCT media_asset_id FROM media_aliases WHERE tenant_id=? AND ((alias_type='webflow_file_id' AND alias_value=?) OR (alias_type='source_url' AND alias_value=?))",(tenant,fid,url)).fetchall()
    return rows[0][0] if len(rows)==1 else None
for r in read('media_source_references'):
    candidate=candidate_for(r['tenant_id'],r['source_file_id'],r['source_url'])
    db.execute('UPDATE media_source_references SET candidate_media_asset_id=? WHERE tenant_id=? AND source_system=? AND source_collection=? AND source_item_id=? AND source_field=? AND source_ordinal=?',(candidate,r['tenant_id'],r['source_system'],r['source_collection'],r['source_item_id'],r['source_field'],r['source_ordinal']))
for r in read('photo_hotspot_import_queue'):
    candidate=candidate_for(r['tenant_id'],r['source_file_id'],r['source_url'])
    db.execute('UPDATE photo_hotspot_import_queue SET candidate_media_asset_id=?,review_state=? WHERE tenant_id=? AND source_id=?',(candidate,'asset_identity_matched' if candidate else 'asset_identity_unresolved',r['tenant_id'],r['source_id']))
source_after=db.execute('SELECT count(candidate_media_asset_id) FROM media_source_references').fetchone()[0]
hotspot_after=db.execute('SELECT count(candidate_media_asset_id) FROM photo_hotspot_import_queue').fetchone()[0]
assert not db.execute('SELECT 1 FROM media_aliases a JOIN media_alias_conflicts c ON c.tenant_id=a.tenant_id AND c.alias_type=a.alias_type AND c.alias_value=a.alias_value').fetchone()
for row in event_rows:insert('events',row);assert_row('events',row)
for row in weekdays:insert('event_recurrence_weekdays',row)
inverse={v:k for k,v in targets.items()}
for r in placements:
    row={k:v for k,v in r.items() if k not in ('target_table','target_id')}
    row[inverse[r['target_table']]]=r['target_id']
    insert('media_placements',row);assert_row('media_placements',r)
# Existing asset/version immutability triggers are still authoritative.
for sql in asset_triggers+version_triggers:db.executescript(sql+';')
# Tenant and asset identity also remain stable when other owner fields change.
db.executescript("""
CREATE TRIGGER media_assets_tenant_immutable BEFORE UPDATE OF tenant_id ON media_assets
WHEN NEW.tenant_id IS NOT OLD.tenant_id BEGIN SELECT RAISE(ABORT,'media_tenant_immutable'); END;
CREATE TRIGGER media_versions_tenant_immutable BEFORE UPDATE OF tenant_id ON media_versions
WHEN NEW.tenant_id IS NOT OLD.tenant_id BEGIN SELECT RAISE(ABORT,'media_version_tenant_immutable'); END;
""")
db.commit();db.execute('PRAGMA foreign_keys=ON')
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('SELECT count(*) FROM media_assets WHERE current_version_id IS NULL').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM photo_hotspot_import_queue').fetchone()[0]==238
assert db.execute('SELECT count(*) FROM photo_hotspot_mappings').fetchone()[0]==0
assert db.execute('SELECT count(*) FROM media_placements').fetchone()[0]==len(placements)
# Snapshot source evidence remains historical; no active mapping is created.
ddl=[r['sql'] for r in db.execute("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name")]
schema='-- M3 domain/media/event candidate; schema only; not the final M4 baseline.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for s in ddl)+'\n'
probe=sqlite3.connect(':memory:');probe.executescript(schema);probe.execute('PRAGMA foreign_keys=ON');assert not probe.execute('PRAGMA foreign_key_check').fetchall();probe.close()
dest=sqlite3.connect(args.destination);db.backup(dest);dest.close()
(args.output/'target-schema-draft.sql').write_text(schema)
report=dict(alias_conflicts=len(conflicts),alias_conflict_claims=sum(map(len,conflicts.values())),source_identity_matches_before=source_before,source_identity_matches_after=source_after,hotspot_identity_matches_before=hotspot_before,hotspot_identity_matches_after=hotspot_after,media_assets=len(assets),media_versions=len(versions),extra_versions_added=len(versions)-len(version_by_id),alternate_asset_urls_preserved=len(legacy_urls),media_placements=len(placements),event_records=len(events),event_recurrence_weekdays=len(weekdays),event_source_proofs=event_proofs,retired_tables=['media_assets_metadata','media_version_fingerprints'],design_decisions=['Asset identity and editorial metadata are one record; source provider references belong to versions. Delivery and fingerprint facts are optional, one row per version; dimensions on version.','Media targets are typed FKs; target table and ID are derived. Source-only references and geometry remain staged.','Event recurrence is an anchored UTC instant with IANA timezone, normalized frequency/interval/day set, and exact recurrence end. The local wall-time contract remains DST-safe when derived by the application.','Event publication status and display visibility are distinct. Venue IDs refer to same-tenant entities and onsite venues to the same property.'],foreign_key_check='pass',integrity_check='pass')
(args.output/'media-event-evidence.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k!='event_source_proofs'},indent=2))
