#!/usr/bin/env python3
"""Inventory a populated candidate database, without modifying it."""
import csv
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path

path = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
db.row_factory = sqlite3.Row

def load(name):
    with (out / name).open(newline='') as f:
        return list(csv.DictReader(f))

def write(name, rows):
    with (out / name).open('w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        w.writeheader(); w.writerows(rows)

def clean_sql(s):
    return '\n'.join(line.rstrip() for line in s.splitlines()) if s else s

def qi(s):
    return '"' + s.replace('"', '""') + '"'

prior = {r['table']: r for r in load('table-accountability.csv')}
new = {
    'room_type_groups': ('Accommodation', 'Guest-facing group identity; independent of physical buildings.'),
    'room_type_group_buildings': ('Accommodation', 'Group-to-building association verified from current room membership.'),
    'room_type_group_memberships': ('Accommodation', 'Room type membership verified against UUID-keyed registry.'),
    'room_classes': ('Accommodation', 'Class vocabulary; actual class assignments await verified evidence.'),
    'room_type_classes': ('Accommodation', 'Class assignment relationship; intentionally unpopulated.'),
    'rooms': ('Accommodation', 'Physical or component inventory; no invented inventory units.'),
    'room_components': ('Accommodation', 'Component composition with graph integrity constraints.'),
    'room_match_profiles': ('Accommodation matching', 'Profile and dog/age policy from existing registry.'),
    'room_match_party_scores': ('Accommodation matching', 'Party scores from existing registry.'),
    'match_interests': ('Accommodation matching', 'Eight interest choices and their scoring bases.'),
    'room_match_interest_scores': ('Accommodation matching', 'Explicit interest score, priority and reason.'),
    'room_match_features': ('Accommodation matching', 'Verified profile feature flags.'),
    'room_type_name_aliases': ('Accommodation matching', 'Source name aliases tied to stable UUIDs.'),
    'room_type_bed_configurations': ('Accommodation', 'Source bed configuration separated from physical bed counts.'),
    'review_sources': ('Reviews', 'Named source vocabulary recovered from Webflow options.'),
    'media_source_references': ('Media provenance', 'Ordered source media values and candidate exact alias matches; not active placements.'),
    'photo_hotspot_import_queue': ('Media provenance', 'Source hotspot evidence awaiting asset and geometry verification.'),
}
source = defaultdict(list)
for r in load('source-field-accountability.csv'):
    for target in r['target'].split(';'):
        if target: source[target.split(':')[0]].append(f"{r['collection']}.{r['source_field']} [{r['status']}]")

tables = []; columns = []; fks = []; indexes = []; triggers = []
objects = db.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").fetchall()
for obj in objects:
    if obj['type'] != 'table': continue
    t = obj['name']; ident = qi(t)
    n = db.execute(f'SELECT count(*) FROM {ident}').fetchone()[0]
    if t in new:
        domain, note = new[t]; disposition = 'source_staging' if t in ('media_source_references','photo_hotspot_import_queue') else 'added_candidate'
    else:
        old = prior.get(t, {}); domain = old.get('domain','Infrastructure' if t.startswith(('sqlite_','d1_')) else 'Unclassified'); note = old.get('review_note','Purpose requires review.'); disposition = old.get('disposition','semantic_review_pending')
    tables.append(dict(table=t, domain=domain, rows=n, disposition=disposition, review_note=note))
    colinfo = db.execute(f'PRAGMA table_xinfo({ident})').fetchall()
    fkinfo = db.execute(f'PRAGMA foreign_key_list({ident})').fetchall()
    groups = defaultdict(list)
    for fk in fkinfo: groups[fk['id']].append(fk)
    fkcols = {fk['from'] for fk in fkinfo}
    indexed = []
    for ix in db.execute(f'PRAGMA index_list({ident})'):
        ixname = ix['name']; keyrows = [x for x in db.execute(f'PRAGMA index_xinfo({qi(ixname)})') if x['key']]
        keys = [x['name'] for x in keyrows]; indexed.append((keys, bool(ix['partial'])))
        indexes.append(dict(table=t,index=ixname,unique=ix['unique'],origin=ix['origin'],partial=ix['partial'],key_columns=';'.join((x['name'] or '<expression>') + (' DESC' if x['desc'] else ' ASC') + ' COLLATE ' + (x['coll'] or '') for x in keyrows),sql=clean_sql(next((o['sql'] for o in objects if o['type']=='index' and o['name']==ixname),None)),disposition='review_pending'))
    childcols = {x['name'] for x in colinfo}
    for key, rows in groups.items():
        rows.sort(key=lambda r:r['seq']); parent=rows[0]['table']; cc=[r['from'] for r in rows]; pc=[r['to'] or '<primary key>' for r in rows]
        parentcols={x['name'] for x in db.execute(f'PRAGMA table_xinfo({qi(parent)})')}
        if 'tenant_id' in cc and 'tenant_id' in pc: scope='tenant_scoped'
        elif 'tenant_id' in childcols and 'tenant_id' in parentcols: scope='tenant_check_required'
        else: scope='owner_derived_or_global'
        coverage=any(not partial and cols[:len(cc)]==cc for cols,partial in indexed)
        fks.append(dict(table=t,fk_id=key,child_columns=';'.join(cc),parent_table=parent,parent_columns=';'.join(pc),on_update=rows[0]['on_update'],on_delete=rows[0]['on_delete'],scope_review=scope,leading_index=coverage))
    for col in colinfo:
        name=col['name']; mapped=source.get(t+'.'+name,[])
        role='source_mapped' if mapped else 'generated' if col['hidden'] else 'identity' if col['pk'] else 'foreign_key' if name in fkcols else 'tenant_scope' if name=='tenant_id' else 'lifecycle' if name in ('created_at','updated_at','deleted_at') else 'candidate_domain_field' if t in new else 'semantic_review_pending'
        columns.append(dict(table=t,column=name,declared_type=col['type'],not_null=col['notnull'],default=col['dflt_value'],pk_position=col['pk'],hidden=col['hidden'],rows=n,non_null_rows=db.execute(f'SELECT count({qi(name)}) FROM {ident}').fetchone()[0],disposition=role,source_lineage='; '.join(mapped)))
for obj in objects:
    if obj['type']=='trigger': triggers.append(dict(table=obj['tbl_name'],trigger=obj['name'],sql=clean_sql(obj['sql']),disposition='review_pending'))
for name, rows in [('table-accountability.csv',tables),('column-accountability.csv',columns),('foreign-key-accountability.csv',fks),('index-accountability.csv',indexes),('trigger-accountability.csv',triggers)]:
    write(name,rows); print(name,len(rows))
print('FK tenant scope candidates:', sum(r['scope_review']=='tenant_check_required' for r in fks))
print('Integrity:', db.execute('PRAGMA integrity_check').fetchone()[0], 'Foreign key violations:', len(db.execute('PRAGMA foreign_key_check').fetchall()))
