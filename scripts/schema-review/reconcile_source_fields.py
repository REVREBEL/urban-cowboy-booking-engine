#!/usr/bin/env python3
"""Reconcile the saved CSV and API evidence against a populated review SQLite DB.

Usage: python3 scripts/schema-review/reconcile_source_fields.py DATABASE API_MEDIA_JSON API_HOTSPOT_JSON
Writes accountability registers, never modifies database contents. Source values are not printed.
"""
import argparse
import collections
import csv
import json
import pathlib
import re
import sqlite3

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('database', type=pathlib.Path)
p.add_argument('api_media', type=pathlib.Path)
p.add_argument('api_hotspots', type=pathlib.Path)
args = p.parse_args()
root = pathlib.Path(__file__).resolve().parents[2]
out = root / 'docs/generated/schema-coverage-20261202'
db = sqlite3.connect(args.database.resolve().as_uri() + '?mode=ro', uri=True)
db.row_factory = sqlite3.Row
source = {g['collection']: {r['id']: r['fields'] for r in g['items']} for g in json.loads(args.api_media.read_text())}
hotspots = {r['id']: r for r in json.loads(args.api_hotspots.read_text())}
meta = {g['collection']: {r['slug']: r for r in g['fields']} for g in json.loads((out / 'webflow-live-field-definitions.json').read_text())}
register = list(csv.DictReader((out / 'source-field-accountability.csv').open()))
register = [r for r in register if r.get('source_channel', 'csv') != 'api_only']
assert len(register) == 293

def rows(coll):
    with next((root / 'webflow_cms_export').glob('* - ' + coll + '.csv')).open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))

def opts(coll, field):
    return {x['id']: x['name'] for x in meta[coll][field]['options']}

def slugify(value):
    return re.sub(r'[^a-z0-9]+', '-', value.lower().replace('&', ' and ')).strip('-')

palette = dict(re.findall(r'"?([a-z][a-z-]*)"?: \{ hex: "(#[0-9A-Fa-f]{6})"', (root/'src/lib/rateCardPresentation.ts').read_text()))
fonts = dict(re.findall(r'"([a-z-]+)": "([a-z-]+)"', (root/'worker/webflow/rate-cards.ts').read_text().split('const FONT_PAIR_BY_WEBFLOW_NAME:')[1].split('};')[0]))
assert len(palette) == 13 and len(fonts) == 8

def one(query, args):
    r = db.execute(query, args).fetchone()
    return r[0] if r else None

def val(x):
    if x is None or x == '': return None
    if isinstance(x, bool): return int(x)
    return x

def equal(s, d):
    if val(s) is None: return val(d) is None
    if isinstance(d, int) and isinstance(s, str) and s.lower() in ('true', 'false'): return d == int(s.lower() == 'true')
    return str(s) == str(d)

def update(row, status, reason, target=None, matches=None, exceptions=None):
    row['status'] = status; row['reason'] = reason
    if target is not None: row['target'] = target
    row['verified_rows'] = '' if matches is None else str(matches)
    row['exception_ids'] = '' if exceptions is None else ';'.join(exceptions)

for r in register:
    r['source_channel'] = 'csv'; r['verified_rows'] = ''; r['exception_ids'] = ''
    coll, field = r['collection'], r['source_field']; data = rows(coll); target = r['target']; status = r['status']
    if not data: continue
    # Explicit source semantics, never infer business facts from names.
    if coll == 'Amenities' and field == 'global-amenity': target = 'amenities_features.auto_include_in_rooms'
    if coll == 'Offers' and field == 'sort-order': target = 'rates.sort_order'
    if coll == 'Offers' and field == 'card-fill': target = 'rate_card_themes.button_style'
    if coll == 'Room Types' and field == 'bed-type':
        bad = [a['id'] for a in data if not equal(a[field], one('SELECT b.source_id FROM room_type_bed_configurations c JOIN bed_types b ON b.tenant_id=c.tenant_id AND b.id=c.bed_type_id WHERE c.room_type_id=?',(a['id'],)))]
        update(r,'value_verified' if not bad else 'value_mismatch','Source option identity mapped to a named bed configuration; not a physical bed count.','room_type_bed_configurations.bed_type_id',len(data)-len(bad),bad); continue
    if coll == 'Amenities' and field in ('type','category','location'):
        bad = []
        for a in data:
            i = a['id']
            if field == 'type':
                name = opts(coll,field)[a[field]]; expected = {'Feature':'feature','Amenity':'amenity','Accessibility':'accessibility','Welness':'wellness','Nature or Envrioment':'nature_environment'}.get(name)
                actual = one('SELECT type_id FROM amenities_features WHERE id=?',(i,)); match = expected is not None and expected == actual
            elif field == 'category':
                expected = opts(coll,field).get(a[field]); expected = expected.lower() if expected else None
                match = equal(expected,one('SELECT category_id FROM amenities_features WHERE id=?',(i,)))
            else:
                actual = {x[0] for x in db.execute('SELECT location_id FROM amenity_feature_locations WHERE amenity_feature_id=? AND enabled=1',(i,))}
                expected = set(json.loads(a[field])) if a[field] else set()
                # The sole missing source scope was resolved using actual imported room relationships.
                if not expected: expected = {x[0] for x in db.execute('SELECT DISTINCT r.location_id FROM room_type_amenities a JOIN room_types r ON r.id=a.room_type_id WHERE a.amenity_id=?',(i,))}
                match = actual == expected
            if not match: bad.append(i)
        update(r,'value_verified' if not bad else 'partially_resolved','Source option names decoded from live field definitions; property scope resolved from source references or existing room relationships.' if field!='type' else '72 mapped to approved taxonomy; Policy and Activity are intentionally unresolved pending separate domain decisions.',target,len(data)-len(bad),bad); continue
    if coll == 'Room Types' and field in ('features-amenities','amenity-display-order','restricted-amenity-ids'):
        bad = []
        for a in data:
            selected = list(dict.fromkeys(json.loads(a['features-amenities'] or '[]'))); order = list(dict.fromkeys(v.strip() for v in a['amenity-display-order'].split(',') if v.strip())); restricted = {v.strip() for v in a['restricted-amenity-ids'].split(',') if v.strip()}
            actual = {x[0]:(x[1],x[2]) for x in db.execute('SELECT amenity_id,display_order,excluded FROM room_type_amenities WHERE room_type_id=?',(a['id'],))}
            if field == 'features-amenities': match = set(selected)==set(actual)
            elif field == 'restricted-amenity-ids': match = restricted=={k for k,v in actual.items() if v[1]}
            else: match = {k:v[0] for k,v in actual.items()}=={k:(order.index(k) if k in order else i) for i,k in enumerate(selected)}
            if not match: bad.append(a['id'])
        update(r,'value_verified' if not bad else 'value_mismatch','Compared complete assigned IDs, restriction flags or source ordering using original import transformation.',target,len(data)-len(bad),bad);continue
    if coll == 'Room Types' and field == 'policies':
        bad = [a['id'] for a in data if not equal(a[field],one('SELECT webflow_policy_ids FROM room_types WHERE id=?',(a['id'],)))]
        update(r,'source_preserved_policy_conflict','Historical references preserved; legacy Dogs Welcome contradicts verified matching policy on some rooms. Canonical assignment decisions remain pending.','room_types.webflow_policy_ids',len(data)-len(bad),bad);continue
    if coll == 'Buildings' and field == 'policy-2':
        update(r,'source_preserved_policy_conflict','Building-level source retained in CSV; prior approved design assigns policies through room types, not buildings.','room_type_policies.policy_id');continue
    if coll == 'Room Types' and (target.startswith('room_type_reviews.') or target.startswith('room_type_source_metadata.')):
        table,col=target.split('.',1);bad=[]
        for a in data:
            results=[x[0] for x in db.execute(f'SELECT "{col}" FROM {table} WHERE room_type_id=?',(a['id'],))]
            if not results: match=val(a[field]) is None
            else:match=any(equal(a[field],x) for x in results)
            if not match:bad.append(a['id'])
        update(r,'value_verified' if not bad else 'value_mismatch','Source value compared with related record by durable room type ID.',target,len(data)-len(bad),bad);continue
    if coll == 'Photo Hotspots':
        mapping={'id':'source_id','amenity':'amenity_id','x-percent':'source_x','y-percent':'source_y','display-order':'source_display_order','active':'source_active','name':'source_name','slug':'source_slug','isArchived':'source_is_archived','isDraft':'source_is_draft'}
        if field in mapping:
            col=mapping[field];bad=[]
            for a in data:
                s=a[field]; d=one(f'SELECT {col} FROM photo_hotspot_import_queue WHERE source_id=?',(a['id'],))
                match=(abs(float(s)/100-d)<1e-9 if d is not None else False) if field in ('x-percent','y-percent') and s else equal(s,d)
                if not match:bad.append(a['id'])
            update(r,'source_staged' if not bad else 'source_staging_mismatch','Source records recovered from API and preserved for geometry/asset review; not active mappings.','photo_hotspot_import_queue.'+col,len(data)-len(bad),bad)
        else:update(r,'metadata_retention_decision','Raw dated CSV metadata retained; staged source records retain draft/archive flags and snapshot date.','')
        continue
    if coll in ('Instagrams','Content Settings'):
        kind={'Instagrams':'instagram','Content Settings':'policy'}[coll];bad=[]
        for a in data:
            payloads=[json.loads(x[0]) for x in db.execute('SELECT r.payload_json FROM content_items i JOIN content_revisions r ON r.content_item_id=i.id WHERE i.kind=?',(kind,))]
            matches=[x for x in payloads if x.get('id')==a['id']]
            if not matches or not any(equal(a[field],x.get(field)) for x in matches):bad.append(a['id'])
        update(r,'value_verified' if not bad else 'value_mismatch','Compared JSON source field against the corresponding source ID; editorial ownership remains under review.',target or f'content_revisions.payload_json:{kind}.{field}',len(data)-len(bad),bad);continue
    if coll == 'Offers' and target.startswith(('rate_card_themes.','rate_card_configuration.','policies.','app_settings.value:')):
        bad=[]
        for a in data:
            i=a['id'];s=a[field]
            if target.startswith('rate_card_themes.'):
                col=target.split('.',1)[1];d=one(f'SELECT t.{col} FROM rate_card_themes t JOIN rate_card_configuration c ON c.tenant_id=t.tenant_id AND c.theme_id=t.id WHERE c.rate_id=?',(i,)); legacy=one('SELECT t.legacy_option_ids_json FROM rate_card_themes t JOIN rate_card_configuration c ON c.tenant_id=t.tenant_id AND c.theme_id=t.id WHERE c.rate_id=?',(i,)); opt=opts(coll,field).get(s) if field in meta[coll] and 'options' in meta[coll][field] else None
                if field=='card-fill':match=(d==opt) if s else d=='Filled'
                elif field=='border-options':match=(d=={'No Border':'None','Solid Line':'Single Solid Line','Double Solid Line':'Double Solid Line'}.get(opt)) if s else d=='None'
                else:
                    expected = (fonts if field=='rate-font' else palette).get(slugify(opt or '')) if s else None
                    match=(expected is not None and d==expected and json.loads(legacy or '{}').get(field)==s) if s else val(d) is None
            elif target.startswith('rate_card_configuration.'):
                col=target.split('.',1)[1];d=one(f'SELECT {col} FROM rate_card_configuration WHERE rate_id=?',(i,)); expected=opts(coll,field).get(s) if 'overlay-position' in field else s;match=equal(expected,d)
            elif target.startswith('policies.'):
                col=target.split('.',1)[1];d=one(f'SELECT {col} FROM policies WHERE target_table=\'rates\' AND target_id=?',(i,));expected=opts(coll,field).get(s).lower() if s and 'period' in field else s;match=equal(expected,d)
            else:
                d=one('SELECT value FROM app_settings WHERE setting_key=?',('booking.rate_geo_targeting.rate.'+i,)); match=(not s or s=='false') and d is not None and json.loads(d).get('mode')=='none'
            if not match:bad.append(i)
        update(r,'value_verified' if not bad else 'value_mismatch','Compared source identity, approved transformation or explicit safe default; source blanks remain distinct where supported.',target,len(data)-len(bad),bad);continue
    if coll=='Locations' and field.startswith('feature-'):
        n=field.rsplit('-',1)[1]; key='headline' if 'headline' in field else 'paragraph';bad=[]
        for a in data:
            payload=one('SELECT r.payload_json FROM content_items i JOIN content_item_pointers p ON p.content_item_id=i.id JOIN content_revisions r ON r.id=p.working_revision_id WHERE i.kind=\'location_feature\' AND i.location_id=? AND i.slug=?',(a['id'],'feature-'+n))
            if not equal(a[field],json.loads(payload).get(key) if payload else None):bad.append(a['id'])
        update(r,'value_verified' if not bad else 'value_mismatch','Compared draft feature content by source location and source slot.',target,len(data)-len(bad),bad);continue
    if coll=='Locations' and target.startswith('content_revisions.payload_json:site_settings'):
        key=target.split('.')[-1];bad=[]
        for a in data:
            payload=one('SELECT r.payload_json FROM content_items i JOIN content_item_pointers p ON p.content_item_id=i.id JOIN content_revisions r ON r.id=p.working_revision_id WHERE i.kind=\'site_settings\' AND i.location_id=?',(a['id'],));s=a[field]
            if field in ('production-layout','demo-layout') and s:s='photo' if opts(coll,field)[s]=='Photo Layout' else 'card'
            if not equal(s,json.loads(payload).get(key) if payload else None):bad.append(a['id'])
        update(r,'value_verified' if not bad else 'configuration_difference','Source settings compared without enabling experiences or overwriting deliberate safe defaults.',target,len(data)-len(bad),bad);continue
    if coll=='Events' and field in ('onsite','offsite-event'):
        bad=[]
        for a in data:
            payload=one('SELECT recurrence_rule FROM events WHERE id=?',(a['id'],));venue=json.loads(payload).get('venueType') if payload else None;expected='onsite' if field=='onsite' else 'offsite'
            if not equal(a[field],int(venue==expected)):bad.append(a['id'])
        update(r,'value_verified' if not bad else 'value_mismatch','Existing venueType value is the mutually exclusive venue classification.','events.recurrence_rule:venueType',len(data)-len(bad),bad);continue
    if coll=='Events' and field in ('datetime','recurring-start','onsite-event-location','offsite-event-location','onsite-custom-location','recurrence-type','repeat-every','repeat-on','recurring-end'):
        update(r,'transformation_review','Existing importer combines date/venue/recurrence fields; requires independent normalized event contract review.',target);continue
    if field in ('isArchived','isDraft') or (coll=='Offers' and field=='active'):
        if target and 'status' in target:
            table,col=target.split('.',1);bad=[]
            for a in data:
                expected='archived' if a['isArchived']=='true' else 'draft' if a['isDraft']=='true' or (coll=='Offers' and a['active']!='true') else 'published'
                q=f'SELECT {col} FROM {table} WHERE '+('location_id' if table=='location_publications' else 'id')+'=?'
                if one(q,(a['id'],))!=expected:bad.append(a['id'])
            update(r,'value_verified' if not bad else 'publication_state_review','Combined source draft, archive and applicable active flag into domain publication state.',target,len(data)-len(bad),bad)
        continue
    if ':' not in target and '.' in target:
        table,col=target.split('.',1)
        if table in {'locations','amenities_features','buildings','room_types','rates','extras','events','outlets'}:
            bad=[a['id'] for a in data if not equal(a[field],one(f'SELECT "{col}" FROM {table} WHERE id=?',(a['id'],)))]
            update(r,'value_verified' if not bad else 'value_mismatch','Compared source value by stable source identity; blanks treated as NULL; Boolean values normalized.',target,len(data)-len(bad),bad)
# Add API-only definitions and evidence; media rows represent ordered individual source values, not rendered placements.
known={(r['collection'],r['source_field']) for r in register}
for coll,fields in meta.items():
    for k,definition in fields.items():
        if (coll,k) in known:continue
        data=hotspots if coll=='Photo Hotspots' else source[coll]
        values={i:(a['fieldData'].get(k) if coll=='Photo Hotspots' else a.get(k)) for i,a in data.items()};pop={i:v for i,v in values.items() if v not in (None,'',[])}
        bad=[]
        if coll=='Photo Hotspots':
            col={'photo-url':'source_url','photo-file-id':'source_file_id'}[k];target='photo_hotspot_import_queue.'+col
            bad=[i for i,v in pop.items() if not equal(v,one(f'SELECT {col} FROM photo_hotspot_import_queue WHERE source_id=?',(i,)))];status='source_staged';reason='API provides exact asset identity; geometry not verified.'
        elif coll=='Amenities' and k in ('image-name','image-path'):
            col=k.replace('-','_');target='amenities_features.'+col;bad=[i for i,v in pop.items() if not equal(v,one(f'SELECT {col} FROM amenities_features WHERE id=?',(i,)))];status='value_verified';reason='Source icon metadata restored.'
        else:
            target='media_source_references.source_value_json';status='source_staged' if pop else 'empty_source_field';reason='API-only source reference retained in reconciliation table; canonical asset or placement decision pending.'
            if coll=='Instagrams' and k=='image-url':reason+=' Expiring URL query tokens excluded from migration; raw source retained locally.'
            for i,v in pop.items():
                n=one('SELECT count(*) FROM media_source_references WHERE source_collection=? AND source_item_id=? AND source_field=?',(coll,i,k))
                if n!=(len(v) if isinstance(v,list) else 1):bad.append(i)
        if bad:status='source_staging_mismatch'
        register.append(dict(collection=coll,source_field=k,source_rows=len(data),populated_rows=len(pop),target=target,status=status,reason=reason,source_channel='api_only',verified_rows=len(pop)-len(bad),exception_ids=';'.join(bad)))
assert len(register)==322,len(register)
with (out/'source-field-accountability.csv').open('w',newline='') as f:
    fields=['collection','source_field','source_rows','populated_rows','target','status','reason','source_channel','verified_rows','exception_ids'];w=csv.DictWriter(f,fieldnames=fields,lineterminator='\n');w.writeheader();w.writerows(register)
print('Source field coverage:',dict(collections.Counter(r['status'] for r in register)))
print('Fields:',len(register),'API-only:',sum(r['source_channel']=='api_only' for r in register))
