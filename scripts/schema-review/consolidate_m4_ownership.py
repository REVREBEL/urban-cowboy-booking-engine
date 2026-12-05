#!/usr/bin/env python3
"""Review-only DB-03/04 proposal: consolidate redundant current state.
Do not import, deploy or modify the input database.
"""
import argparse,collections,csv,json,pathlib,re,sqlite3
p=argparse.ArgumentParser();p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
assert not a.destination.exists();a.output.mkdir(parents=True,exist_ok=True)
src=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True);src.row_factory=sqlite3.Row
def qi(s):return '"'+s.replace('"','""')+'"'
def objs(c):return list(c.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name"))
def emit(xs):return '\n\n'.join('\n'.join(l.rstrip() for l in x.strip().rstrip(';').splitlines())+';' for x in xs)+'\n'
db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row;db.executescript(emit(x['sql'] for x in objs(src)))
def inv(c):return {r['name']:{x['name']:x for x in c.execute('PRAGMA table_xinfo('+qi(r['name'])+')')} for r in c.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
before=inv(src)
removed={'location_publications':'locations','room_type_publications':'room_types','content_item_pointers':'content_items','rate_card_configuration':'rates','media_version_files':'media_versions','room_type_group_buildings':'room_type_group_buildings'}
# Verify no inbound physical FK is lost. The group/building relation becomes a
# genuine read-only projection, not a writable compatibility copy.
for t in before:
    for r in src.execute('PRAGMA foreign_key_list('+qi(t)+')'):
        assert r['table'] not in removed,(t,r['table'])
for t in removed:db.execute('DROP TABLE '+qi(t))
# Consistent amenity identity in all consumers, with SQLite rewriting views/FKs.
for t,k in [('app_copy','amenities_features_id'),('app_settings','amenities_features_id'),('amenity_feature_locations','amenity_feature_id')]:
    db.execute('ALTER TABLE '+qi(t)+' RENAME COLUMN '+qi(k)+' TO amenity_id')
def extend(s,columns=(),constraints=()):
    i=s.index('(');s=s[:i+1]+'\n '+',\n '.join(columns)+','+s[i+1:] if columns else s
    return s.rstrip()[:-1]+',\n '+',\n '.join(constraints)+'\n)' if constraints else s
# Preserve every distinct historical publication attribute. General entity
# modification time is separate from state-change time, and unknowns stay NULL.
pubcols=("status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived'))","publication_state_source TEXT CHECK(publication_state_source IN ('backfill','import','editor'))","publication_source_snapshot_date TEXT","publication_updated_at TEXT")
canonical=[]
metadata_added=[]
editorial={'locations','room_types','buildings','room_type_groups','rooms','rate_card_themes','recovery_campaigns','tenants'}
for r in objs(db):
    t,s=r['name'],r['sql']
    if r['type']=='table':
        if t in ('locations','room_types'):s=extend(s,pubcols)
        if t=='locations':
            s=s.replace("time_zone TEXT NOT NULL DEFAULT 'America/New_York'","time_zone TEXT NOT NULL CHECK(length(trim(time_zone))>0)")
            s=extend(s,("country_code TEXT CHECK(country_code IS NULL OR (length(country_code)=2 AND country_code NOT GLOB '*[^A-Z]*'))",))
        if t=='content_items':s=extend(s,('working_revision_id TEXT','working_revision_updated_at TEXT'),('FOREIGN KEY(id,working_revision_id) REFERENCES content_revisions(content_item_id,id)',))
        if t=='rates':s=extend(s,('theme_id TEXT','default_card INTEGER CHECK(default_card IN (0,1))','desktop_overlay_position_code TEXT REFERENCES ref_overlay_positions(code)','mobile_overlay_position_code TEXT REFERENCES ref_overlay_positions(code)','miles_from_center REAL CHECK(miles_from_center>=0)','postal_code TEXT'),('FOREIGN KEY(tenant_id,theme_id) REFERENCES rate_card_themes(tenant_id,id)',))
        if t=='media_versions':
            s=extend(s,('delivery_provider TEXT','provider_file_id TEXT','provider_version TEXT',"sha256 TEXT CHECK(sha256 IS NULL OR (length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-fA-F]*'))",'phash TEXT','exif_orientation INTEGER CHECK(exif_orientation BETWEEN 1 AND 8)','byte_size INTEGER CHECK(byte_size>=0)','mime_type TEXT','file_facts_created_at TEXT'),
              ('UNIQUE(tenant_id,delivery_provider,provider_file_id,provider_version)','CHECK(provider_file_id IS NULL OR delivery_provider IS NOT NULL)','CHECK(provider_version IS NULL OR provider_file_id IS NOT NULL)'))
        if t=='room_type_groups':
            s=extend(s,('slug TEXT','subheadline TEXT','short_description TEXT','long_description TEXT',"status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived'))"),('UNIQUE(tenant_id,location_id,slug)',))
        if t in ('buildings','outlets','rates','extras','upgrades'):
            # Do not conflate editorial status with active, technical or recovery status.
            s=extend(s,(),("CHECK(status IN ('draft','published','archived'))",))
        if t=='extras':s=extend(s,(),('FOREIGN KEY(tenant_id,icon_media_asset_id) REFERENCES media_assets(tenant_id,id)','CHECK(quantity_cap IS NULL OR quantity_cap>=0)'))
        if t=='audit_logs':
            s=s.replace('tenant_id TEXT,','tenant_id TEXT NOT NULL,')
            s=extend(s,(),('FOREIGN KEY(tenant_id) REFERENCES tenants(id)','CHECK(metadata_json IS NULL OR (json_valid(metadata_json) AND json_type(metadata_json)=\'object\'))'))
        if t in editorial:
            existing=before[t]
            add=[]
            if 'created_at' not in existing:add.append("created_at TEXT NOT NULL DEFAULT(datetime('now'))");metadata_added.append(t+'.created_at')
            if 'updated_at' not in existing:add.append('updated_at TEXT');metadata_added.append(t+'.updated_at')
            if add:s=extend(s,add)
        if t=='media_placements':
            # Group IDs are property-scoped; use a generated scoped target key
            # rather than pretending the group ID alone is globally unique.
            s=extend(s,('room_type_group_id TEXT','group_location_id TEXT'),('FOREIGN KEY(tenant_id,group_location_id,room_type_group_id) REFERENCES room_type_groups(tenant_id,location_id,id)','CHECK((room_type_group_id IS NULL)=(group_location_id IS NULL))'))
            s=s.replace("CASE WHEN room_type_id IS NOT NULL THEN 'room_types'", "CASE WHEN room_type_group_id IS NOT NULL THEN 'room_type_groups' WHEN room_type_id IS NOT NULL THEN 'room_types'")
            # Preserve target_id as actual entity identity; uniqueness includes
            # scope for group targets without encoding a synthetic entity ID.
            s=s.replace('COALESCE(room_type_id,','COALESCE(room_type_group_id,room_type_id,')
            s=s.replace('UNIQUE(tenant_id,target_table,target_id,placement_type,','UNIQUE(tenant_id,target_table,target_scope_id,target_id,placement_type,')
            s=extend(s,("target_scope_id TEXT GENERATED ALWAYS AS (COALESCE(group_location_id,'')) VIRTUAL",))
            s=s.replace('CHECK((room_type_id IS NOT NULL)+','CHECK((room_type_group_id IS NOT NULL)+(room_type_id IS NOT NULL)+')
    canonical.append(s)
target=sqlite3.connect(':memory:');target.row_factory=sqlite3.Row;target.executescript(emit(canonical))
target.executescript("""
CREATE VIEW room_type_group_buildings AS
 SELECT DISTINCT tenant_id,location_id,room_type_group_id AS group_id,building_id FROM room_types
 WHERE room_type_group_id IS NOT NULL AND building_id IS NOT NULL;
CREATE INDEX ix_audit_logs_tenant_created_at ON audit_logs(tenant_id,created_at DESC);
CREATE INDEX ix_locations_tenant_status ON locations(tenant_id,status);
CREATE INDEX ix_room_types_tenant_location_status ON room_types(tenant_id,location_id,status);
""")
# Add FK indexes only when no existing nonpartial prefix covers them. A
# partial unique index is not blanket coverage. Remove redundant explicit
# nonunique indexes only if an identical-order/collation nonpartial prefix
# covers it; preserve all unique/partial/expression indexes.
for t in inv(target):
    covered=[tuple(x['name'] for x in target.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key']) for r in target.execute('PRAGMA index_list('+qi(t)+')') if not r['partial']]
    g=collections.defaultdict(list)
    for r in target.execute('PRAGMA foreign_key_list('+qi(t)+')'):g[r['id']].append(r)
    for v in g.values():
        key=tuple(x['from'] for x in sorted(v,key=lambda r:r['seq']))
        if any(x[:len(key)]==key for x in covered):continue
        target.execute('CREATE INDEX '+qi('ix_own_'+t+'_'+'_'.join(key))+' ON '+qi(t)+'('+','.join(map(qi,key))+')');covered.append(key)
def specs(t):
    out=[]
    for r in target.execute('PRAGMA index_list('+qi(t)+')'):
        if r['partial']:continue
        key=tuple((x['name'],x['desc'],x['coll']) for x in target.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key'])
        if key and all(x[0] is not None for x in key):out.append((r['name'],r['unique'],r['origin'],key))
    return out
pruned=[]
for t in inv(target):
    for name,uq,origin,key in specs(t):
        if uq or origin!='c':continue
        other=[x for x in specs(t) if x[0]!=name and x[3][:len(key)]==key]
        if other:
            cover=sorted(other,key=lambda x:(-x[1],len(x[3]),x[0]))[0]
            target.execute('DROP INDEX '+qi(name));pruned.append(dict(table=t,removed_index=name,covering_index=cover[0],reason='identical ordered/collated prefix; nonunique index only'))
after=inv(target)
target.commit();target.execute('PRAGMA foreign_keys=ON')
assert target.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not target.execute('PRAGMA foreign_key_check').fetchall()
assert target.execute("SELECT count(*) FROM sqlite_schema WHERE type='trigger'").fetchone()[0]==0
for t,cs in after.items():
    target.execute('EXPLAIN INSERT INTO '+qi(t)+' DEFAULT VALUES')
    target.execute('EXPLAIN UPDATE '+qi(t)+' SET '+','.join(qi(k)+'='+qi(k) for k,x in cs.items() if not x['hidden'])+' WHERE 0')
    target.execute('EXPLAIN DELETE FROM '+qi(t)+' WHERE 0')
for v, in target.execute("SELECT name FROM sqlite_schema WHERE type='view'"):target.execute('SELECT * FROM '+qi(v)+' LIMIT 0')
def path(t,k):
    if t in ('location_publications','room_type_publications'):
        dest=removed[t];return dest+'.'+{'location_id':'id','room_type_id':'id','state_source':'publication_state_source','source_snapshot_date':'publication_source_snapshot_date','updated_at':'publication_updated_at'}.get(k,k)
    if t=='content_item_pointers':return 'content_items.'+{'content_item_id':'id','updated_at':'working_revision_updated_at'}.get(k,k)
    if t=='rate_card_configuration':return 'rates.'+('id' if k=='rate_id' else k)
    if t=='media_version_files':return 'media_versions.'+{'version_id':'id','created_at':'file_facts_created_at'}.get(k,k)
    if t=='room_type_group_buildings':return t+'.'+k
    if t in ('app_copy','app_settings','amenity_feature_locations') and k in ('amenities_features_id','amenity_feature_id'):return t+'.amenity_id'
    return t+'.'+k
def valid(path):
    t,k=path.split('.');assert k in {x['name'] for x in target.execute('PRAGMA table_xinfo('+qi(t)+')')},path
rows=[]
for t,cs in before.items():
    for k in cs:
        dest=path(t,k);valid(dest)
        rows.append(dict(previous_table=t,previous_column=k,proposed_destination=dest,disposition='derive read-only' if t=='room_type_group_buildings' else 'consolidate' if t in removed else 'rename' if dest!=t+'.'+k else 'retain or strengthen'))
def write(n,rs):
    with (a.output/n).open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rs[0]) if rs else ['table','removed_index','covering_index','reason'],lineterminator='\n');w.writeheader();w.writerows(rs)
write('previous-column-dispositions.csv',rows);write('index-consolidation.csv',pruned)
(a.output/'target-schema.sql').write_text('-- M4 canonical ownership proposal; review only, empty, zero triggers.\n'+emit(x['sql'] for x in objs(target)))
stats=dict(target.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'));stats.update(trigger=0,columns=sum(map(len,after.values())),foreign_keys=sum(len({x['id'] for x in target.execute('PRAGMA foreign_key_list('+qi(t)+')')}) for t in after),prior_columns_accounted_for=len(rows),removed_tables=list(removed),new_metadata_fields=metadata_added,indexes_pruned=len(pruned))
(a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
dest=sqlite3.connect(a.destination);target.backup(dest);dest.close();print(json.dumps(stats,indent=2))
