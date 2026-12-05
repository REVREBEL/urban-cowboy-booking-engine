#!/usr/bin/env python3
"""Check the dedicated Instagram table and historical source field coverage."""
import argparse,csv,json,pathlib,sqlite3,collections
from urllib.parse import urlparse
from audit_reference_seeds import load_manifest,seed_connection,audit_connection
p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('historical',type=pathlib.Path);a=p.parse_args()
db=sqlite3.connect(':memory:');db.executescript((a.catalog/'target-schema.sql').read_text());db.execute('PRAGMA foreign_keys=ON')
m=load_manifest(pathlib.Path(__file__).resolve().parents[2]/"seeds/reference-data-manifest-v7.json");checks=[]
def eq(label,sql,expected,params=()):
    actual=[tuple(r) for r in db.execute(sql,params)]
    assert actual==expected,(label,actual,expected)
    checks.append(dict(test=label,result='pass'))
def reject(label,sql,params=()):
    try:db.execute(sql,params)
    except sqlite3.IntegrityError:checks.append(dict(test=label,result='pass'))
    else:raise AssertionError(label)
r=seed_connection(db,m,scope='global');assert r['inserted']==1213 and r['audit']['matched_seed_records']==1213
eq('Empty Instagram table before import','SELECT count(*) FROM instagram_posts',[(0,)])
for t in ('a','b'):
    db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
for t,l in [('a','a1'),('a','a2'),('b','b1')]:
    db.execute('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(l,t,l,l,'America/New_York'))
for t,id in [('a','image-a'),('b','image-b')]:
    db.execute("INSERT INTO media_assets(id,tenant_id,kind) VALUES(?,?,'image')",(id,t))
old=sqlite3.connect(a.historical.resolve().as_uri()+'?mode=ro',uri=True);old.row_factory=sqlite3.Row
source=old.execute("SELECT i.id,i.location_id,r.payload_json FROM content_items i JOIN content_revisions r ON r.id=i.current_revision_id WHERE i.kind='instagram'").fetchall()
assert len(source)==20 and len({x['location_id'] for x in source})==1
refs=collections.defaultdict(dict)
for r in old.execute("SELECT source_item_id,source_field,source_url FROM media_source_references WHERE source_collection='Instagrams'"):
    refs[r['source_item_id']][r['source_field']]=r['source_url']
assert len(refs)==20 and all(set(r)=={'image','image-url'} for r in refs.values())
checks.append(dict(test='Historical 20 posts have both staged image fields',result='pass'))
types=collections.defaultdict(set);counts=collections.Counter()
for item in source:
    x=json.loads(item['payload_json'])
    route=urlparse(x['instagram-url']).path.strip('/').split('/')[-2]
    assert route in ('p','reel')
    kind='post' if route=='p' else 'reel'
    types[x['media-type']].add(kind);counts[kind]+=1
    state='archived' if str(x['isArchived']).lower()=='true' else 'draft' if str(x['isDraft']).lower()=='true' else 'published'
    db.execute("""INSERT INTO instagram_posts(id,tenant_id,location_id,name,slug,media_type,caption,caption_rich_text,instagram_url,image_url,shortcode,instagram_username,sort_order,status,published_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",(item['id'],'a','a1',x['name'],x['slug'],kind,x['caption'],x['caption-rich-text'],x['instagram-url'],refs[item['id']]['image-url'],x['shortcode'],x['instagram-username'],int(x['sort']),state,x['lastPublished'],x['createdOn'],x['lastUpdated']))
    row=db.execute('SELECT caption,caption_rich_text,image_url,created_at,updated_at,published_at FROM instagram_posts WHERE id=?',(item['id'],)).fetchone()
    assert tuple(row)==(x['caption'],x['caption-rich-text'],refs[item['id']]['image-url'],x['createdOn'],x['lastUpdated'],x['lastPublished'])
assert len(types)==2 and all(len(v)==1 for v in types.values())
checks.append(dict(test='Historical opaque type IDs consistently match observed post/reel routes; all 20 rows fit without fabricated media IDs',result='pass'))
eq('Twenty test imports','SELECT count(*) FROM instagram_posts',[(20,)])
eq('Post/reel counts','SELECT media_type,count(*) FROM instagram_posts GROUP BY media_type ORDER BY media_type',sorted(counts.items()))
eq('No invented image asset mappings','SELECT count(*) FROM instagram_posts WHERE image_asset_id IS NOT NULL',[(0,)])
id=source[0]['id']
db.execute("UPDATE instagram_posts SET image_asset_id='image-a' WHERE id=?",(id,))
eq('Same-tenant image reference accepted','SELECT image_asset_id FROM instagram_posts WHERE id=?',[('image-a',)],(id,))
reject('Other tenant image rejected',"UPDATE instagram_posts SET image_asset_id='image-b' WHERE id=?",(id,))
reject('Other tenant property rejected',"UPDATE instagram_posts SET location_id='b1' WHERE id=?",(id,))
reject('Unrecognized media type rejected',"UPDATE instagram_posts SET media_type='invalid' WHERE id=?",(id,))
reject('Negative sort rejected',"UPDATE instagram_posts SET sort_order=-1 WHERE id=?",(id,))
reject('Published status requires timestamp',"UPDATE instagram_posts SET published_at=NULL WHERE id=?",(id,))
reject('Invalid publication date rejected',"UPDATE instagram_posts SET published_at='not a date' WHERE id=?",(id,))
reject('Duplicate scoped shortcode rejected',"UPDATE instagram_posts SET shortcode=(SELECT shortcode FROM instagram_posts WHERE id<>? LIMIT 1) WHERE id=?",(id,id))
reject('Duplicate scoped slug rejected',"UPDATE instagram_posts SET slug=(SELECT slug FROM instagram_posts WHERE id<>? LIMIT 1) WHERE id=?",(id,id))
reject('Empty permalink rejected',"UPDATE instagram_posts SET instagram_url='' WHERE id=?",(id,))
eq('System table catalog includes Instagram',"SELECT count(*) FROM sys_schema_tables WHERE table_name='instagram_posts'",[(1,)])
eq('System field catalog includes all 18 columns',"SELECT count(*) FROM sys_schema_fields WHERE table_name='instagram_posts'",[(18,)])
rows=list(csv.DictReader((a.catalog/'instagram-source-fields.csv').open()))
assert len(rows)==19
checks.append(dict(test='All 19 supplied headers accounted for',result='pass'))
rows=list(csv.DictReader((a.catalog/'source-field-dispositions.csv').open()))
assert len(rows)==322
assert len([x for x in rows if x['collection']=='Instagrams'])==18
assert all(x['proposed_target'].startswith('instagram_posts.') for x in rows if x['collection']=='Instagrams' and x['source_field']!='cmsLocaleId')
assert all(x['proposed_target'].startswith('app_settings.value:') for x in rows if x['collection']=='Locations' and x['source_field'] in ('production-layout','demo-layout','enable-feature-section'))
checks.append(dict(test='Original source coverage and corrected global setting mappings retained',result='pass'))
eq('Integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign keys','PRAGMA foreign_key_check',[])
eq('Zero triggers',"SELECT count(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
assert audit_connection(db,m)['matched_seed_records']==1213
(a.catalog/'validation.json').write_text(json.dumps(dict(tests=len(checks),passed=len(checks),historical_posts=len(source),observed_media_types=dict(counts),results=checks),indent=2)+'\n')
print(len(checks),'Instagram schema checks passed; historical type counts',dict(counts))
