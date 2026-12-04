#!/usr/bin/env python3
"""Apply explicit owner review changes to the empty M4 proposal; no deployment."""
import argparse,collections,csv,json,pathlib,re,sqlite3
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
assert not a.destination.exists();a.output.mkdir(parents=True,exist_ok=True)
def qi(s):return '"'+s.replace('"','""')+'"'
def objects(c):return list(c.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name"))
def emit(xs):return '\n\n'.join('\n'.join(l.rstrip() for l in x.strip().rstrip(';').splitlines())+';' for x in xs)+'\n'
def inv(c):return {r['name']:{x['name']:x for x in c.execute('PRAGMA table_xinfo('+qi(r['name'])+')')} for r in c.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
def write(n,rows):
    with (a.output/n).open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n');w.writeheader();w.writerows(rows)
src=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True);src.row_factory=sqlite3.Row
db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row;db.executescript(emit(r['sql'] for r in objects(src)))
before=inv(src)
assert not src.execute("SELECT 1 FROM sqlite_schema WHERE type='trigger'").fetchone()
assert all(src.execute('SELECT count(*) FROM '+qi(t)).fetchone()[0]==0 for t in before)
renames={'rate_card_themes':'ref_themes','rate_geo_rules':'ref_geo_rules','rate_geo_rule_regions':'ref_geo_rule_regions','room_type_reviews':'reviews'}
for old,new in renames.items():db.execute('ALTER TABLE '+qi(old)+' RENAME TO '+qi(new))
# Normalize reference vocabulary PK names without changing existing code values.
# The two rate geography assignment tables are relationships, not vocabularies.
ref_keys={}
for t,cs in inv(db).items():
    if not t.startswith('ref_') or t in ('ref_geo_rules','ref_geo_rule_regions'):continue
    key='id' if 'id' in cs and cs['id']['pk'] else 'feature_key' if 'feature_key' in cs and cs['feature_key']['pk'] else 'code'
    assert key in cs and cs[key]['pk'],t
    if key!='code':
        db.execute('ALTER TABLE '+qi(t)+' RENAME COLUMN '+qi(key)+' TO code')
        ref_keys[t]=key
# Remove only indexes that refer to the fields being removed.
theme_removed={'desktop_overlay_position_code','mobile_overlay_position_code','is_default_theme','font_family_name','font_family_css_value','upload_font_family','fallback_font_names','fallback_font_css_value','upload_fallback_font'}
for r in db.execute("SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name='ref_themes' AND sql IS NOT NULL").fetchall():
    if any(re.search(r'\b'+k+r'\b',r['sql']) for k in theme_removed):db.execute('DROP INDEX '+qi(r['name']))
for k in sorted(theme_removed):db.execute('ALTER TABLE ref_themes DROP COLUMN '+qi(k))
# Preserve the global slug guard and apply the owner's approved removal of
# migration-only publication provenance from canonical property records.
publication_provenance={'publication_state_source','publication_source_snapshot_date','publication_updated_at'}
for table in ('locations','room_types'):
    for column in publication_provenance:
        db.execute('ALTER TABLE '+qi(table)+' DROP COLUMN '+qi(column))
def extend(s,columns=(),constraints=()):
    i=s.index('(')
    if columns:s=s[:i+1]+'\n '+',\n '.join(columns)+','+s[i+1:]
    if constraints:s=s.rstrip()[:-1]+',\n '+',\n '.join(constraints)+'\n)'
    return s
# Master reference vocabularies carry row-level ownership. The two ref_geo_*
# tables are rate-owned assignment records, not reference vocabularies.
reference_assignment_exceptions={'ref_geo_rules','ref_geo_rule_regions'}
master_reference_tables=sorted(t for t in inv(db) if t.startswith('ref_') and t not in reference_assignment_exceptions)
# Append-only evidence is intentionally exempt from mutable record timestamps.
immutable={'audit_logs','analytics_events','content_revisions','email_captures','guest_consent_events','media_revisions','photo_hotspot_mapping_revisions','photo_hotspot_deletions','published_snapshots','saved_match_interests','saved_match_results','saved_room_matches'}
# Content revisions have publication metadata set once during publish; do
# not add general-purpose modification semantics to an immutable revision.
updated=[]
canonical=[]
index_actions=[]
for r in objects(db):
    t,s=r['name'],r['sql']
    if r['type']=='table':
        if t in master_reference_tables:
            s=extend(s,("is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1))",))
        if t=='ref_themes':
            s,n=re.subn(r'\bcode TEXT PRIMARY KEY NOT NULL','code TEXT NOT NULL',s);assert n==1
            s,n=re.subn(r'UNIQUE\(tenant_id,code\)','PRIMARY KEY(tenant_id,code)',s);assert n==1
        if t=='analytics_events':
            s,n=re.subn(r',\s*FOREIGN KEY\(tenant_id,location_id,cart_id\) REFERENCES booking_carts\(tenant_id,location_id,id\) ON DELETE CASCADE','',s);assert n==1
            s,n=re.subn(r'(REFERENCES booking_carts\(tenant_id,location_id,session_id,id\))(?! ON DELETE)',r'\1 ON DELETE CASCADE',s);assert n==1
        if t=='room_match_features':
            s,n=re.subn(r"\s+CHECK\(feature_key IN \([^)]*\)\)",'',s);assert n==1
        if t=='ref_geo_regions':
            s,n=re.subn(r"\s+CHECK\(code IN \([^)]*\)\)",'',s);assert n==1
        if t=='rates':
            for k in ('desktop','mobile'):
                s,n=re.subn(k+r"_overlay_position_code TEXT REFERENCES ref_overlay_positions\(code\)",k+"_overlay_position_code TEXT NOT NULL DEFAULT 'normal' REFERENCES ref_overlay_positions(code)",s);assert n==1
            s=extend(s,('is_default_theme INTEGER NOT NULL DEFAULT 0 CHECK(is_default_theme IN (0,1))',),('CHECK(is_default_theme=0 OR theme_id IS NOT NULL)',))
        if t=='reviews':
            s,n=re.subn(r'\broom_type_id TEXT NOT NULL\b','room_type_id TEXT',s);assert n==1
            s,n=re.subn(r'FOREIGN KEY\(tenant_id,room_type_id\) REFERENCES "room_types"\(tenant_id,id\)','FOREIGN KEY(tenant_id,location_id,room_type_id) REFERENCES room_types(tenant_id,location_id,id)',s);assert n==1
            s=extend(s,('location_id TEXT NOT NULL',),('FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)',))
        if t in ('buildings','outlets','reviews'):
            s,n=re.subn(r'\bstatus TEXT(?! NOT NULL)',"status TEXT NOT NULL DEFAULT 'draft'",s);assert n==1
        if t=='room_type_amenities':
            s,n=re.subn(r'PRIMARY KEY \(room_type_id, amenity_id\)','PRIMARY KEY (tenant_id, room_type_id, amenity_id)',s);assert n==1
        if t not in immutable:
            if 'updated_at' not in inv(db)[t]:
                s=extend(s,("updated_at TEXT NOT NULL DEFAULT (datetime('now'))",));updated.append(dict(table=t,action='add'))
            else:
                s,n=re.subn(r"\bupdated_at\s+TEXT(?:\s+NOT NULL)?(?:\s+DEFAULT\s*\(\s*datetime\('now'\)\s*\))?","updated_at TEXT NOT NULL DEFAULT (datetime('now'))",s,count=1,flags=re.I);assert n==1,t
                updated.append(dict(table=t,action='standardize'))
    elif r['type']=='index':
        if t=='ix_fk_analytics_events_tenant_id_location_id_cart_id':
            index_actions.append(dict(index=t,action='remove',reason='obsolete three-column cart FK'));continue
        if t=='idx_room_type_amenities_tenant_id_room_type_id':
            index_actions.append(dict(index=t,action='remove',reason='new tenant-first PK covers path'));continue
        if r['tbl_name']=='reviews' and t=='idx_room_type_reviews_room':
            s='CREATE INDEX ix_reviews_property_room ON reviews(tenant_id,location_id,room_type_id)'
        if r['tbl_name'] in ('media_placements','editorial_entity_links') and ' WHERE ' not in s.upper():
            # Existing partial UNIQUE indexes already enforce editorial owner
            # uniqueness and cover the corresponding non-null FK probes.
            match=re.search(r'\(([^()]*)\)\s*$',s)
            keys=[k.strip().strip('"[]') for k in match[1].split(',')] if match else []
            cs=inv(db)[r['tbl_name']]
            if keys and keys[-1].endswith('_id') and keys[-1] in cs and not cs[keys[-1]]['notnull'] and keys[-1] not in ('content_item_id',) or (r['tbl_name']=='media_placements' and keys and keys[-1]=='content_item_id'):
                owner=keys[-1]
                if r['tbl_name']=='editorial_entity_links':
                    # Exact key match to existing partial UNIQUE.
                    exists=False
                    for ix in db.execute('PRAGMA index_list(editorial_entity_links)'):
                        ks=[x['name'] for x in db.execute('PRAGMA index_xinfo('+qi(ix['name'])+')') if x['key']]
                        if ix['unique'] and ix['partial'] and ks==keys:exists=True;break
                    if exists:
                        index_actions.append(dict(index=t,action='remove',reason='identical partial unique owner index'));continue
                s+=' WHERE '+qi(owner)+' IS NOT NULL'
                index_actions.append(dict(index=t,action='partial',reason='only index populated owner FK'))
        # Rename index identifiers that embed renamed tables. Do not rename
        # data columns or historical strings accidentally.
        for old,new in renames.items():
            if old in t:
                name=t.replace(old,new)
                s=re.sub(r'(?i)^(CREATE\s+(?:UNIQUE\s+)?INDEX\s+)(?:"[^"]+"|\[[^\]]+\]|\S+)',lambda m:m[1]+qi(name),s,count=1);break
    canonical.append(s)
target=sqlite3.connect(':memory:');target.row_factory=sqlite3.Row;target.executescript(emit(canonical))
# Property-level review index covers the nullable room relationship.
# Preserve lookup and FK validation regardless of index optimization.
target.execute('CREATE INDEX ix_reviews_property_status ON reviews(tenant_id,location_id,status)')
# A single tenant-wide default-theme source; the row's theme_id supplies the fallback.
target.execute('CREATE UNIQUE INDEX uq_rates_default_theme ON rates(tenant_id) WHERE is_default_theme=1')
target.commit();target.execute('PRAGMA foreign_keys=ON')
assert target.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not target.execute('PRAGMA foreign_key_check').fetchall()
assert not target.execute("SELECT 1 FROM sqlite_schema WHERE type='trigger'").fetchone()
after=inv(target)
for t,cs in after.items():
    target.execute('EXPLAIN INSERT INTO '+qi(t)+' DEFAULT VALUES')
    target.execute('EXPLAIN UPDATE '+qi(t)+' SET '+','.join(qi(k)+'='+qi(k) for k,x in cs.items() if not x['hidden'])+' WHERE 0')
    target.execute('EXPLAIN DELETE FROM '+qi(t)+' WHERE 0')
for v, in target.execute("SELECT name FROM sqlite_schema WHERE type='view'"):target.execute('SELECT * FROM '+qi(v)+' LIMIT 0')
# Assert every nullable owner FK has a corresponding partial index.
for t in ('media_placements','editorial_entity_links'):
    cs=after[t];g=collections.defaultdict(list)
    for r in target.execute('PRAGMA foreign_key_list('+qi(t)+')'):g[r['id']].append(r)
    for rs in g.values():
        keys=[r['from'] for r in sorted(rs,key=lambda x:x['seq'])]
        nullable=[k for k in keys if not cs[k]['notnull']]
        if not nullable:continue
        assert any(ix['partial'] and [x['name'] for x in target.execute('PRAGMA index_xinfo('+qi(ix['name'])+')') if x['key']][:len(keys)]==keys for ix in target.execute('PRAGMA index_list('+qi(t)+')')),(t,keys)
fontmap={'font_family_name':'name','font_family_css_value':'css_family','upload_font_family':'source_url','fallback_font_names':'name','fallback_font_css_value':'css_family','upload_fallback_font':'source_url'}
rows=[]
for t,cs in before.items():
    for k in cs:
        nt=renames.get(t,t);nk='code' if ref_keys.get(nt)==k else k
        dest=nt+'.'+nk;note=''
        if t in ('locations','room_types') and k in publication_provenance:
            rows.append(dict(previous_table=t,previous_column=k,proposed_destination='',disposition='removed by explicit owner approval',note='Migration/publication provenance removed from the canonical property record; current publication state remains in status and general record modification in updated_at.'))
            continue
        if t=='rate_card_themes' and k in theme_removed:
            if k in fontmap:dest='ref_fonts.'+fontmap[k];note='Resolve through ref_font_pairs; primary vs fallback role determined during M5; all historical flat values were NULL.'
            else:dest='rates.'+k;note='Rate-owned presentation/default selection; preserve explicit rate settings over former theme defaults.'
        dt,dk=dest.split('.');assert dk in after[dt],(t,k,dest)
        rows.append(dict(previous_table=t,previous_column=k,proposed_destination=dest,disposition='retain/strengthen' if dest==t+'.'+k else 'rename/normalize',note=note))
write('previous-column-dispositions.csv',rows);write('index-dispositions.csv',index_actions);write('timestamp-dispositions.csv',updated+[dict(table=t,action='immutable evidence exemption') for t in sorted(immutable)])
(a.output/'target-schema.sql').write_text('-- M4 owner-feedback schema; empty, review-only, zero triggers.\n'+emit(r['sql'] for r in objects(target)))
stats=dict(target.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'));stats.update(trigger=0,columns=sum(map(len,after.values())),foreign_keys=sum(len({x['id'] for x in target.execute('PRAGMA foreign_key_list('+qi(t)+')')}) for t in after),previous_columns=len(rows),reference_keys_renamed=ref_keys,index_actions=dict(collections.Counter(x['action'] for x in index_actions)),default_theme_unique_index='uq_rates_default_theme',master_reference_tables=master_reference_tables,system_owned_columns=len(master_reference_tables),reference_assignment_exceptions=sorted(reference_assignment_exceptions),mutable_tables=len(updated),immutable_exemptions=len(immutable))
(a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
dst=sqlite3.connect(a.destination);target.backup(dst);dst.close();print(json.dumps(stats,indent=2))
