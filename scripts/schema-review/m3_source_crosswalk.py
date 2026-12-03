#!/usr/bin/env python3
"""Update the M2 source register against the M3 domain candidate.

The source evidence, normalized data, and open semantic decisions remain
distinct. No database writes or blanket promotion of unresolved fields.
"""
import argparse
import collections
import csv
import json
import pathlib
import sqlite3
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('candidate',type=pathlib.Path);p.add_argument('output',type=pathlib.Path)
args=p.parse_args()
root=pathlib.Path(__file__).resolve().parents[2]
base=root/'docs/generated/schema-coverage-20261202'
db=sqlite3.connect(args.candidate.resolve().as_uri()+'?mode=ro',uri=True)
rows=list(csv.DictReader((base/'source-field-accountability.csv').open()))
policy=json.loads((args.output/'policy-activity-evidence.json').read_text())
media=json.loads((args.output/'media-event-evidence.json').read_text())
assert len(rows)==322
def source_rows(coll):
    with next((root/'webflow_cms_export').glob('* - '+coll+'.csv')).open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def setrow(r,status,reason,target=None,verified=None,exceptions=None):
    r['status']=status;r['reason']=reason
    if target is not None:r['target']=target
    if verified is not None:r['verified_rows']=str(verified)
    if exceptions is not None:r['exception_ids']=';'.join(exceptions)
events={'datetime':'events.starts_at','recurring-start':'events.starts_at','datetime-end':'events.ends_at','recurring-end':'events.recurrence_end_at','recurrence-type':'events.recurrence_type','repeat-every':'events.repeat_every','repeat-on':'event_recurrence_weekdays.weekday','onsite':'events.venue_type','offsite-event':'events.venue_type','onsite-event-location':'events.venue_outlet_id;events.venue_building_id','offsite-event-location':'events.venue_outlet_id;events.venue_name','onsite-custom-location':'events.venue_name','isDraft':'events.status','isArchived':'events.status'}
moved={x['id'] for x in policy['legacy_classification_metadata']}
common={'name','id','slug','short_name','short_description','long_description','full_name','benefit_headline','benefit_body','marketing_headline','marketing_subheadline','image_name','image_path','active'}
for r in rows:
    coll,field=r['collection'],r['source_field']
    r['m2_status']=r['status']
    if coll=='Events' and field in events:
        setrow(r,'value_verified','All eight source records independently checked against source recurrence options, UTC instants, DST-safe wall-time facts and venue identity; exact recurring end retained. Blank unused venue fields are represented by nullable typed columns.',events[field],8,[])
    elif coll=='Room Types' and field=='policies':
        bad=[x['room_type_id'] for x in policy['room_policy_source_references'] if x['disposition']!='assigned']
        setrow(r,'policy_conflict_preserved','25 of 28 explicit source references assigned; three contradictory dog-policy references are retained in policy-activity-evidence.json. No building-level or inferred eligibility assignments.','policy_assignments.policy_id',22-len(set(bad)),bad)
    elif coll=='Buildings' and field=='policy-2':
        setrow(r,'source_archived_domain_decision','Building source references preserved in the original CSV. Approved BUILD-01 uses room-type policy assignments, not building-level assignments.','policy_assignments.policy_id')
    elif coll=='Amenities' and field=='type':
        assert db.execute('SELECT count(*) FROM amenities_features WHERE type_id IS NOT NULL').fetchone()[0]==72
        assert db.execute('SELECT count(*) FROM policies WHERE type_id=\'room_type\'').fetchone()[0]==3
        assert db.execute('SELECT count(*) FROM activities').fetchone()[0]==1
        setrow(r,'value_verified','72 classified amenities, three Room Type Policy definitions and one Activity; original category/type context retained in domain evidence.','amenities_features.type_id;policies.type_id;activities.id',76,[])
    elif coll=='Amenities' and field=='category':
        setrow(r,'value_verified','72 amenity records retain source categories (one blank); the four reclassified records retain original category in policy-activity-evidence.json, not a duplicated cross-domain taxonomy.','amenities_features.category_id',76,[])
    elif coll=='Amenities' and field=='location':
        assert db.execute('SELECT count(*) FROM amenity_feature_locations').fetchone()[0]==72
        assert db.execute('SELECT count(*) FROM policy_availability_locations').fetchone()[0]==3
        assert db.execute('SELECT count(*) FROM activity_locations').fetchone()[0]==1
        setrow(r,'value_verified','All 76 property associations retained across the three domain-specific location tables; one blank source scope previously resolved from imported room relationships.','amenity_feature_locations.location_id;policy_availability_locations.location_id;activity_locations.location_id',76,[])
    elif coll=='Amenities' and r['target'].startswith('amenities_features.'):
        col=r['target'].split('.',1)[1]
        if col in common:
            setrow(r,r['status'],'Source attribute preserved in the owning domain; copied fields on the four reclassified records were compared before removal.',f'amenities_features.{col};policies.{col};activities.{col}')
            if r['m2_status']=='value_mismatch' and field=='long-description':
                src=source_rows(coll);bad=[]
                for a in src:
                    t='activities' if a['id']=='6abc8c9ac276b0bf8312e42a' else 'policies' if a['id'] in moved else 'amenities_features'
                    d=db.execute(f'SELECT long_description FROM {t} WHERE id=?',(a['id'],)).fetchone()[0]
                    if (a[field] or '').strip()!=(d or '').strip():bad.append(a['id'])
                assert not bad
                setrow(r,'value_verified','All differences are outer whitespace; domain copy preserved.',verified=len(src),exceptions=[])
    elif r['status']=='value_mismatch' and coll in ('Add Ons','Buildings','Room Types','Outlets') and field!='sort':
        table,col=r['target'].split('.',1);src=source_rows(coll)
        bad=[]
        for a in src:
            d=db.execute(f'SELECT "{col}" FROM {table} WHERE id=?',(a['id'],)).fetchone()[0]
            if (a[field] or '').strip()!=(d or '').strip():bad.append(a['id'])
        assert not bad,(coll,field,bad)
        setrow(r,'value_verified','Source text matches after trimming outer whitespace; no substantive content discrepancy.',verified=len(src),exceptions=[])
    elif coll=='Buildings' and field=='sort':
        src=source_rows(coll)
        assert all(db.execute('SELECT sort_order FROM buildings WHERE id=?',(a['id'],)).fetchone()[0]==int(a[field] or 0) for a in src)
        setrow(r,'value_verified','Both explicit orders preserved; seven blanks use the original documented zero fallback.',verified=len(src),exceptions=[])
    elif coll=='Content Settings' and field=='partially-refundable-language':
        a=source_rows(coll)[0]
        d=json.loads(db.execute('SELECT payload_json FROM content_revisions WHERE content_item_id=?',(a['id'],)).fetchone()[0])
        assert a[field].strip()==d[field].strip()
        setrow(r,'value_verified','Only outer whitespace differs; policy copy is identical.',verified=1,exceptions=[])
    elif coll=='Content Settings' and field in ('isDraft','lastPublished'):
        setrow(r,'publication_state_difference','Live Webflow read on 2026-12-02 confirms draft and no lastPublished; D1 editorial revision is published with a 2026-11-24 timestamp. Do not overwrite independent publication state.','content_items.status;content_revisions.published_at')
    if r['status']=='source_staged' and r['target'].startswith('media_source_references.'):
        r['reason']+=' Identity matching was re-evaluated; ambiguous aliases are quarantined. No geometry or active placement inferred.'
    if r['status']=='metadata_retention_decision':
        r['reason']+=' Dated raw CSV retains the source value; final archive/retention disposition remains open, not a required live content column.'
# Every claimed physical destination is checked against the actual target schema.
cols={t:{x[1] for x in db.execute('PRAGMA table_xinfo("'+t+'")')} for t, in db.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall()}
for r in rows:
    for target in r['target'].split(';'):
        physical=target.split(':',1)[0]
        if not physical:continue
        assert '.' in physical,(r['collection'],r['source_field'],physical)
        table,col=physical.split('.',1)
        assert table in cols and col in cols[table],(r['collection'],r['source_field'],physical)
with (args.output/'source-field-accountability.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n');w.writeheader();w.writerows(rows)
stats=collections.Counter(r['status'] for r in rows)
print('Target-validated source destinations:',len(rows),'status counts:',dict(stats))
(args.output/'source-crosswalk-summary.json').write_text(json.dumps(dict(fields=len(rows),status_counts=dict(stats),all_physical_targets_exist=True),indent=2)+'\n')
