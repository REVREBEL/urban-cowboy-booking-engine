#!/usr/bin/env python3
"""M3: reconstruct a tenant-safe schema and populated review copy from the M2 candidate.

No D1 connection, no changes to the input DB or migration ledger. The DDL is a
proposed clean schema for M4, not an in-place migration. Rebuild is deterministic
for the supplied snapshot. Data is copied before triggers are installed; all FK
constraints and integrity checks are verified before the output is published.
"""
import argparse
import collections
import csv
import json
import pathlib
import re
import sqlite3

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=pathlib.Path)
parser.add_argument('destination', type=pathlib.Path)
parser.add_argument('output', type=pathlib.Path)
args = parser.parse_args()
assert args.source.resolve() != args.destination.resolve()
assert not args.destination.exists(), 'Refusing to overwrite an existing candidate'
args.output.mkdir(parents=True, exist_ok=True)
src = sqlite3.connect(args.source.resolve().as_uri()+'?mode=ro',uri=True)
src.row_factory = sqlite3.Row
assert src.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not src.execute('PRAGMA foreign_key_check').fetchall()

def qi(s):
    return '"' + s.replace('"','""') + '"'

def pragma(db,kind,name):
    return db.execute(f'PRAGMA {kind}({qi(name)})').fetchall()

def fk_groups(db, table):
    groups=collections.defaultdict(list)
    for r in pragma(db,'foreign_key_list',table):groups[r['id']].append(r)
    return [(tuple(r['from'] for r in g),g[0]['table'],tuple(r['to'] for r in g),g[0]['on_update'],g[0]['on_delete']) for g in groups.values()]

# Token-aware split: commas and parentheses in checks, strings or comments
# are not column separators.
token=re.compile(r"""--[^\n]*|/\*[\s\S]*?\*/|'(?:''|[^'])*'|"(?:""|[^"])*"|\[(?:[^\]])*\]|`[^`]*`|[(),]|[^(),'"\[`/\-]+|.""")
def remove_comments(sql):
    return ''.join(' ' if m.group().startswith(('--','/*')) else m.group() for m in token.finditer(sql))
def parts(sql):
    sql=remove_comments(sql)
    start=sql.index('(');end=sql.rindex(')')
    body=sql[start+1:end];items=[];depth=0;offset=0
    for m in token.finditer(body):
        v=m.group()
        if v=='(':depth+=1
        elif v==')':depth-=1
        elif v==',' and depth==0:items.append(body[offset:m.start()].strip());offset=m.end()
    items.append(body[offset:].strip())
    return sql[:start],items,sql[end+1:]
def unquote(s):
    return s.strip().strip('"[]`')
def ident_pattern(s):
    return r'(?:"'+re.escape(s)+r'"|\['+re.escape(s)+r'\]|`'+re.escape(s)+r'`|'+re.escape(s)+r'\b)'
def strip_fk(items,child,parent,pcols):
    assert len(child)==1 and len(pcols)==1
    col=ident_pattern(child[0]);par=ident_pattern(parent);pc=ident_pattern(pcols[0])
    table_fk=re.compile(r'^FOREIGN\s+KEY\s*\(\s*'+col+r'\s*\)\s*REFERENCES\s+'+par+r'\s*\(\s*'+pc+r'\s*\)\s*$',re.I)
    inline_fk=re.compile(r'\s+REFERENCES\s+'+par+r'\s*\(\s*'+pc+r'\s*\)',re.I)
    out=[];count=0
    for item in items:
        if table_fk.fullmatch(item):count+=1;continue
        if re.match('^'+col+r'\s',item,re.I):
            item,n=inline_fk.subn('',item);count+=n
        out.append(item)
    assert count==1,(child,parent,pcols,items,count)
    return out

all_tables={r['name']:r['sql'] for r in src.execute("SELECT name,sql FROM sqlite_schema WHERE type='table' AND sql IS NOT NULL")}
infrastructure={'d1_migrations','sqlite_sequence','_cf_KV'}
retired={'photo_hotspots','rate_merchandising'}
tables={t:s for t,s in all_tables.items() if t not in infrastructure|retired}
cols={t:{r['name'] for r in pragma(src,'table_xinfo',t)} for t in tables}
fks={t:fk_groups(src,t) for t in tables}
for t in retired:
    assert not any(f[1]==t for ff in fks.values() for f in ff),('inbound FK',t)
    assert not src.execute("SELECT 1 FROM sqlite_schema WHERE tbl_name<>? AND sql LIKE ?",(t,'%'+t+'%')).fetchone(),('schema dependency',t)
assert src.execute('SELECT count(*) FROM photo_hotspots').fetchone()[0]==0
legacy_rates=src.execute('SELECT * FROM rate_merchandising ORDER BY id').fetchall()
rate_backfills={}
for r in legacy_rates:
    rate=src.execute('SELECT tenant_id,location_id,rate_product_id,sort_order FROM rates WHERE id=?',(r['id'],)).fetchone()
    assert rate and tuple(rate)[:3]==(r['tenant_id'],r['location_id'],r['rate_product_id'])
    assert all(r[k] is None for k in ('styling','geo_targeting','cancellation_rules'))
    assert rate['sort_order'] is None or rate['sort_order']==r['position']
    if rate['sort_order'] is None:rate_backfills[r['id']]=r['position']

unique_keys={t:{tuple(x['name'] for x in pragma(src,'index_xinfo',r['name']) if x['key']) for r in pragma(src,'index_list',t) if r['unique'] and not r['partial']} for t in tables}
new_indexes={}
decisions=[dict(table='rate_merchandising',old_child='location_id',parent='locations',disposition='redundant_table_retired',new_child='',new_parent='')]
def ensure_key(table,key):
    if key in unique_keys[table]:return
    name='idx_'+table+'_'+'_'.join(key)
    assert name not in new_indexes
    assert not src.execute('SELECT 1 FROM sqlite_schema WHERE name=?',(name,)).fetchone(),name
    new_indexes[name]=f'CREATE UNIQUE INDEX {qi(name)} ON {qi(table)} ('+', '.join(map(qi,key))+')'
    unique_keys[table].add(key)

def add_fk(t,items,child,parent,pcols):
    ensure_key(parent,pcols)
    stmt='FOREIGN KEY ('+', '.join(map(qi,child))+') REFERENCES '+qi(parent)+' ('+', '.join(map(qi,pcols))+')'
    items.append(stmt)
    return (child,parent,pcols,'NO ACTION','NO ACTION')

# Explicit stronger relationships for owners and media version identity.
special={
 ('room_types','building_id'): (('tenant_id','location_id','building_id'),('tenant_id','location_id','id')),
 ('policies','policy_id'): (('tenant_id','policy_id','type_id'),('tenant_id','id','type_id')),
 ('photo_hotspot_mapping_revisions','mapping_id'): (('tenant_id','media_asset_id','mapping_id'),('tenant_id','media_asset_id','id')),
}
extra={
 'content_items':[(('id','current_revision_id'),'content_revisions',('content_item_id','id'))],
 'content_item_pointers':[(('content_item_id','working_revision_id'),'content_revisions',('content_item_id','id'))],
 'photo_hotspot_mappings':[(('media_asset_id','source_version_id'),'media_versions',('media_asset_id','id')),(('tenant_id','duplicate_of'),'photo_hotspot_mappings',('tenant_id','id')),(('tenant_id','media_asset_id','placement_id'),'media_placements',('tenant_id','media_asset_id','id'))],
 'photo_hotspot_drafts':[(('tenant_id','media_asset_id','mapping_id'),'photo_hotspot_mappings',('tenant_id','media_asset_id','id'))],
 'photo_hotspot_deletions':[(('tenant_id','media_asset_id','mapping_id'),'photo_hotspot_mappings',('tenant_id','media_asset_id','id'))],
 'media_version_files':[(('media_asset_id','version_id'),'media_versions',('media_asset_id','id'))],
 'media_version_fingerprints':[(('tenant_id','media_asset_id','version_id'),'media_version_files',('tenant_id','media_asset_id','version_id'))],
 'snapshot_pointers':[(('tenant_id','location_id','collection','current_version'),'published_snapshots',('tenant_id','location_id','collection','version')),(('tenant_id','location_id','collection','previous_version'),'published_snapshots',('tenant_id','location_id','collection','version'))],
}
for t in ('media_revisions','photo_hotspot_mapping_revisions'):
    extra[t]=extra.get(t,[])+[(( 'media_asset_id',v),'media_versions',('media_asset_id','id')) for v in ('from_version_id','to_version_id')]
checks={
 'room_types':['CHECK (building_id IS NULL OR location_id IS NOT NULL)','CHECK ((square_feet_min IS NULL) = (square_feet_max IS NULL))'],
 'content_revisions':['CHECK (json_valid(payload_json))','CHECK (revision > 0)'],
 'published_snapshots':['CHECK (json_valid(payload_json))','CHECK (item_count >= 0)'],
}
# SQLite NULL tenant-scope columns cannot bypass scoped FK checks here:
# original tenant_id columns are NOT NULL, and room-type building requires a location.
ddl={}
for t,sql in tables.items():
    head,items,tail=parts(sql);existing=fks[t]
    if t=='room_type_amenities':
        items.insert(0,'tenant_id TEXT NOT NULL')
        for child,parent,pcols,up,down in existing:
            assert (up,down)==('NO ACTION','NO ACTION')
            items=strip_fk(items,child,parent,pcols)
            new=add_fk(t,items,('tenant_id',)+child,parent,('tenant_id',)+pcols)
            decisions.append(dict(table=t,old_child=';'.join(child),parent=parent,disposition='derived_tenant_materialized',new_child=';'.join(new[0]),new_parent=';'.join(new[2])))
    else:
        for child,parent,pcols,up,down in existing:
            if len(child)!=1 or pcols!=('id',) or 'tenant_id' not in cols[t] or 'tenant_id' not in cols.get(parent,set()):continue
            assert (up,down)==('NO ACTION','NO ACTION'),(t,child,parent)
            already=next((f for f in existing if f[1]==parent and f[3:]==(up,down) and ('tenant_id','tenant_id') in set(zip(f[0],f[2])) and (child[0],'id') in set(zip(f[0],f[2]))),None)
            items=strip_fk(items,child,parent,pcols)
            if already:
                new=already;disposition='redundant_single_fk_removed'
            else:
                nc,np=special.get((t,child[0]),(('tenant_id',)+child,('tenant_id','id')))
                new=add_fk(t,items,nc,parent,np);disposition='tenant_fk_replaced'
            decisions.append(dict(table=t,old_child=';'.join(child),parent=parent,disposition=disposition,new_child=';'.join(new[0]),new_parent=';'.join(new[2])))
    for child,parent,pcols in extra.get(t,[]):
        add_fk(t,items,child,parent,pcols)
        decisions.append(dict(table=t,old_child='',parent=parent,disposition='owner_relationship_added',new_child=';'.join(child),new_parent=';'.join(pcols)))
    items+=checks.get(t,[])
    ddl[t]=head.strip()+' (\n  '+',\n  '.join(items)+'\n)'+tail
# Global content slug uniqueness: NULL location should not bypass uniqueness.
new_indexes['idx_content_items_global_slug']="CREATE UNIQUE INDEX idx_content_items_global_slug ON content_items(tenant_id,kind,slug) WHERE location_id IS NULL"

# Copy original explicit indexes/triggers, with known obsolete table indexes omitted.
# Trigger overlap remains individually listed for M4 consolidation.
index_sql=[r['sql'] for r in src.execute("SELECT tbl_name,sql FROM sqlite_schema WHERE type='index' AND sql IS NOT NULL ORDER BY name") if r['tbl_name'] in tables]
trigger_sql=[r['sql'] for r in src.execute("SELECT tbl_name,sql FROM sqlite_schema WHERE type='trigger' AND sql IS NOT NULL ORDER BY name") if r['tbl_name'] in tables]
view_sql=[r['sql'] for r in src.execute("SELECT sql FROM sqlite_schema WHERE type='view' AND sql IS NOT NULL ORDER BY name")]
# Actual FK indexes for newly strengthened child paths are generated only
# when existing indexes do not already cover that exact leading path.
probe=sqlite3.connect(':memory:');probe.row_factory=sqlite3.Row
probe.executescript(';\n'.join(list(ddl.values())+index_sql+list(new_indexes.values()))+';')
for t in tables:
    covered=[tuple(x['name'] for x in pragma(probe,'index_xinfo',r['name']) if x['key']) for r in pragma(probe,'index_list',t) if not r['partial']]
    for d in [d for d in decisions if d['table']==t and d['disposition']!='redundant_single_fk_removed']:
        key=tuple(d['new_child'].split(';'))
        if any(k[:len(key)]==key for k in covered):continue
        name='idx_'+t+'_'+'_'.join(key)
        if name in new_indexes:raise AssertionError(('index collision',name))
        new_indexes[name]=f'CREATE INDEX {qi(name)} ON {qi(t)} ('+', '.join(map(qi,key))+')'
        covered.append(key)
probe.close()

# Enforce concrete snapshot scope without changing the agreed empty-string sentinel.
trigger_sql += [
"""CREATE TRIGGER published_snapshots_location_insert BEFORE INSERT ON published_snapshots
WHEN NEW.location_id<>'' AND NOT EXISTS(SELECT 1 FROM locations WHERE tenant_id=NEW.tenant_id AND id=NEW.location_id)
BEGIN SELECT RAISE(ABORT,'invalid_snapshot_location'); END""",
"""CREATE TRIGGER published_snapshots_location_update BEFORE UPDATE OF tenant_id,location_id ON published_snapshots
WHEN NEW.location_id<>'' AND NOT EXISTS(SELECT 1 FROM locations WHERE tenant_id=NEW.tenant_id AND id=NEW.location_id)
BEGIN SELECT RAISE(ABORT,'invalid_snapshot_location'); END""",
"""CREATE TRIGGER locations_snapshot_delete BEFORE DELETE ON locations
WHEN EXISTS(SELECT 1 FROM published_snapshots WHERE tenant_id=OLD.tenant_id AND location_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'snapshot_location_in_use'); END""",
"""CREATE TRIGGER locations_snapshot_identity_update BEFORE UPDATE OF tenant_id,id ON locations
WHEN (NEW.tenant_id IS NOT OLD.tenant_id OR NEW.id IS NOT OLD.id) AND EXISTS(SELECT 1 FROM published_snapshots WHERE tenant_id=OLD.tenant_id AND location_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'snapshot_location_in_use'); END""",
]
def statements(sqls):return '\n\n'.join(x.strip().rstrip(';')+';' for x in sqls)+'\n'
schema=statements(list(ddl.values())+index_sql+list(new_indexes.values())+view_sql+trigger_sql)
candidate=sqlite3.connect(':memory:');candidate.row_factory=sqlite3.Row
candidate.executescript(statements(list(ddl.values())+index_sql+list(new_indexes.values())))
# Copies every original writable column, including source metadata. Compare
# row tuples directly, ignoring only the explicitly documented transforms.
copied={}
for t in tables:
    c=[r['name'] for r in pragma(src,'table_xinfo',t) if not r['hidden']]
    data=[tuple(r) for r in src.execute('SELECT '+','.join(map(qi,c))+' FROM '+qi(t))]
    if t=='room_type_amenities':
        data=[(src.execute('SELECT tenant_id FROM room_types WHERE id=?',(r[c.index('room_type_id')],)).fetchone()[0],)+r for r in data];c=['tenant_id']+c
    if t=='rates':
        for i,r in enumerate(data):
            rid=r[c.index('id')]
            if rid in rate_backfills:
                row=list(r);row[c.index('sort_order')]=rate_backfills[rid];data[i]=tuple(row)
    candidate.executemany('INSERT INTO '+qi(t)+'('+','.join(map(qi,c))+') VALUES('+','.join('?' for _ in c)+')',data)
    actual=[tuple(r) for r in candidate.execute('SELECT '+','.join(map(qi,c))+' FROM '+qi(t))]
    assert collections.Counter(actual)==collections.Counter(data),('copy mismatch',t)
    copied[t]=len(data)
candidate.executescript(statements(view_sql+trigger_sql))
candidate.commit()
candidate.execute('PRAGMA foreign_keys=ON')
assert not candidate.execute('PRAGMA foreign_key_check').fetchall()
assert candidate.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
# Validate schema itself independently, even without source content.
empty=sqlite3.connect(':memory:');empty.executescript(schema);empty.execute('PRAGMA foreign_keys=ON')
assert not empty.execute('PRAGMA foreign_key_check').fetchall();empty.close()
# Audit the exact catalog again; no remaining standalone scoped ID references.
for t in tables:
    for child,parent,pcols,up,down in fk_groups(candidate,t):
        assert not (len(child)==1 and pcols==('id',) and 'tenant_id' in cols[t] and 'tenant_id' in cols.get(parent,set())),(t,child,parent)
dest=sqlite3.connect(args.destination);candidate.backup(dest);dest.close()
(args.output/'target-schema-draft.sql').write_text('-- M3 normalized candidate, not the final M4 baseline. Schema only; no content or migration ledger.\n'+schema)
with (args.output/'relationship-dispositions.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(decisions[0]),lineterminator='\n');w.writeheader();w.writerows(decisions)
report={'source_tables':len(all_tables),'candidate_domain_tables':len(tables),'source_rows_verified':sum(copied.values()),'copied_table_rows':copied,'relationship_dispositions':dict(collections.Counter(d['disposition'] for d in decisions)),'new_indexes':len(new_indexes),'retired_tables':{'photo_hotspots':{'rows':0,'reason':'No data or schema dependencies; superseded by durable hotspot mappings.'},'rate_merchandising':{'rows':len(legacy_rates),'reason':'All rows map to rates by identical ID, scope and Mews identity; all obsolete JSON fields NULL. Explicit sort orders match; one missing sort order backfilled. Original timestamps remain in source archive.','backfilled_sort_order':rate_backfills}},'excluded_infrastructure':sorted(set(all_tables)&infrastructure),'foreign_key_check':'pass','integrity_check':'pass'}
(args.output/'normalization-evidence.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k!='copied_table_rows'},indent=2))
