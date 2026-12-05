#!/usr/bin/env python3
"""Account for every original D1 column and every recovered source-field definition.
Review mapping only: no source fetches, imports or claims of target data parity.
"""
import argparse,csv,pathlib,sqlite3,collections,json
p=argparse.ArgumentParser();p.add_argument('original_sql',type=pathlib.Path);p.add_argument('target',type=pathlib.Path);p.add_argument('m3',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
original=sqlite3.connect(':memory:');original.executescript(a.original_sql.read_text())
target=sqlite3.connect(a.target.resolve().as_uri()+'?mode=ro',uri=True)
def inv(c):
    return {t:{r[1] for r in c.execute('PRAGMA table_xinfo("'+t+'")')} for t, in c.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall()}
before,after=inv(original),inv(target)
m4={(r['previous_table'],r['previous_column']):r for r in csv.DictReader((a.output/'m3-column-dispositions.csv').open())}
tablemoves={'d1_migrations':('infrastructure','D1-managed migration ledger, not business DDL'),'sqlite_sequence':('infrastructure','SQLite-managed sequence, generated only where needed'),'location_policies':('merge','policy_assignments.location_id;policy_assignments.policy_id;policy_assignments.display_order'),'room_type_policies':('merge','policy_assignments.room_type_id;policy_assignments.policy_id;policy_assignments.display_order'),'rate_merchandising':('merge','rates;rate_card_configuration;rate_geo_rules;policy_assignments; original timestamps retained in archive'),'photo_hotspots':('retire','photo_hotspot_mappings;photo_hotspot_mapping_revisions; historical source pins retained in M3 archive'),'media_assets_metadata':('merge','media_assets; metadata now belongs to canonical asset'),'media_version_fingerprints':('merge','media_version_files; media_versions; version-level dimensions and file facts')}
moved={
 'events.description':('replace','events.short_description;events.long_description'),
 'events.media_asset_id':('replace','media_placements.event_id;media_placements.media_asset_id'),
 'events.recurrence_rule':('replace','events.recurrence_type;events.repeat_every;events.recurrence_end_at;event_recurrence_weekdays.weekday;events.venue_type;events.adults_only_21'),
 'events.venue':('replace','events.venue_outlet_id;events.venue_building_id;events.venue_name'),
 'media_assets.height':('replace','media_versions.height'),'media_assets.width':('replace','media_versions.width'),
 'media_assets.squarespace_asset_id':('replace','media_versions.source_external_id;media_aliases.alias_value'),
 'media_assets.squarespace_url':('replace','media_versions.source_url;media_aliases.alias_value'),
 'media_versions.squarespace_asset_id':('replace','media_versions.source_external_id'),
 'media_versions.squarespace_url':('replace','media_versions.source_url'),
 'media_version_files.cloudinary_public_id':('replace','media_version_files.provider_file_id'),
 'media_version_files.cloudinary_version':('replace','media_version_files.provider_version'),
 'policies.amenities_features_id':('retire','Policy has independent definition; historical link retained in M3 source evidence.'),
 'policies.amenities_features_name':('retire','Policy owns its name and editorial fields.'),
 'policies.cancellation_full_forfeit_period_source_id':('archive','policies.cancellation_full_forfeit_timeline_id; original provider option ID archived'),
 'policies.cancellation_penalty_period_source_id':('archive','policies.cancellation_penalty_timeline_id; original provider option ID archived'),
 'policies.policy_id':('replace','policy_assignments.policy_id; reusable definition identity'),
 'policies.policy_type':('replace','policies.type_id;policy_assignments.policy_type_id'),
 'policies.slug_name':('replace','policies.slug'),
 'policies.sort':('derive','policies.sort_order'),
 'policies.target_id':('replace','policy_assignments.location_id;policy_assignments.room_type_id;policy_assignments.rate_id'),
 'policies.target_table':('replace','policy_assignments.policy_type_id; typed assignment FKs'),
 'room_types.webflow_policy_ids':('replace','policy_assignments.policy_id; historical source references and three conflicts remain in archive.')}
for k in ('booking_end_date','booking_end_time','booking_start_date','booking_start_time','display_order','enabled','is_global','member_only','override_priority','stay_end_date','stay_end_time','stay_start_date','stay_start_time'):
    moved['policies.'+k]=('replace','policy_assignments.'+k)
rows=[]
for t in sorted(before):
    for k in sorted(before[t]):
        if (t,k) in m4:
            r=m4[(t,k)];d,v=r['disposition'],r['proposed_destination']
        elif t in tablemoves:d,v=tablemoves[t]
        elif t+'.'+k in moved:d,v=moved[t+'.'+k]
        else:raise AssertionError((t,k))
        rows.append(dict(original_table=t,original_column=k,disposition=d,proposed_destination=v))
assert len(rows)==sum(map(len,before.values()))
def write(name,rows):
    with (a.output/name).open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n');w.writeheader();w.writerows(rows)
write('original-d1-column-dispositions.csv',rows)
sources=[]
for r in csv.DictReader((a.m3/'source-field-accountability.csv').open()):
    old=r['target'];coll,k=r['collection'],r['source_field'];new=old;archive='';decision=r['status']
    if old.startswith('photo_hotspot_import_queue.'):
        archive=old; c=old.split('.',1)[1];pmap={'source_id':'id','amenity_id':'amenity_id','source_x':'source_x','source_y':'source_y','source_display_order':'display_order','source_active':'status','source_is_archived':'status','source_is_draft':'status'}
        new='photo_hotspot_mappings.'+pmap[c] if c in pmap else 'media_aliases.alias_value' if c in ('source_url','source_file_id') else ''
        decision='archive; M5 verified pin import only'
    elif old.startswith('room_type_source_metadata.'):
        archive=old;new='room_type_publications.status' if k in ('isDraft','isArchived') else ''
        decision='archive source metadata; preserve editorial publication state separately'
    elif old.startswith('media_source_references.'):
        archive=old;new='media_assets.id;media_versions.source_url;media_placements.media_asset_id'
        if k=='mews-image-ids':new='media_aliases.alias_value'
        elif k in ('icon-svg','svg-icon'):new='icons.svg_content;media_placements.media_asset_id'
        decision='archive; resolve verified identities/placement roles during M5'
    elif old.startswith('app_settings.value:booking.rate_geo_targeting.rate.'):
        new='rate_geo_rules.mode;rate_geo_rule_regions.region_id';decision='typed geography rules; no generic per-rate JSON'
    elif coll=='Content Settings' and old.startswith('content_revisions.payload_json:policy'):
        new=old.replace(':policy',':policy_language',1)
    elif 'metadata_retention_decision'==decision:
        archive='Dated source snapshot';decision='archive source-only metadata'
    elif decision in ('source_empty_scope_decision','empty_source_field'):
        archive='Dated source definitions';decision='review scope or unused field; no invented data'
    elif not new:
        archive='Dated source snapshot'
    for x in new.split(';'):
        x=x.split(':',1)[0]
        if x:
            t,c=x.split('.',1);assert t in after and c in after[t],(coll,k,x)
    sources.append(dict(collection=coll,source_field=k,previous_target=old,prior_verification_status=r['status'],proposed_target=new,archive_destination=archive,proposed_disposition=decision))
assert len(sources)==322
write('source-field-dispositions.csv',sources)
summary={'original_d1_columns_accounted_for':len(rows),'original_d1_tables':len(before),'source_fields_accounted_for':len(sources),'source_target_paths_validated':True,'target_value_parity':'not applicable: empty schema review, M5 pending'}
(a.output/'coverage-summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(summary)
