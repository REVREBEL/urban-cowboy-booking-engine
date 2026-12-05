#!/usr/bin/env python3
"""Add a dedicated Instagram post table to the v9 review schema."""
import argparse,csv,json,pathlib,sqlite3
from split_rate_cards import objects,cols,q

def main():
    p=argparse.ArgumentParser();p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    assert not a.destination.exists()
    old=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True)
    db=sqlite3.connect(':memory:')
    tables=[n for typ,n,_,_ in objects(old) if typ=='table']
    assert all(old.execute('SELECT count(*) FROM '+q(t)).fetchone()[0]==0 for t in tables if not t.startswith('sys_'))
    for typ,n,t,s in objects(old):
        db.execute(s)
    db.execute("""CREATE TABLE instagram_posts (
 id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 name TEXT NOT NULL CHECK(length(trim(name))>0),
 slug TEXT NOT NULL CHECK(length(trim(slug))>0),
 media_type TEXT NOT NULL CHECK(media_type IN ('post','reel','unknown')),
 caption TEXT, caption_rich_text TEXT,
 instagram_url TEXT NOT NULL CHECK(length(trim(instagram_url))>0),
 image_asset_id TEXT,
 image_url TEXT,
 shortcode TEXT NOT NULL CHECK(length(trim(shortcode))>0),
 instagram_username TEXT NOT NULL CHECK(length(trim(instagram_username))>0),
 sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order>=0),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 published_at TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,location_id,slug),
 UNIQUE(tenant_id,location_id,shortcode),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,image_asset_id) REFERENCES media_assets(tenant_id,id),
 CHECK(published_at IS NULL OR julianday(published_at) IS NOT NULL),
 CHECK(status<>'published' OR published_at IS NOT NULL)
)""")
    db.execute('CREATE INDEX ix_instagram_posts_feed ON instagram_posts(tenant_id,location_id,status,sort_order)')
    db.execute('CREATE INDEX ix_instagram_posts_image ON instagram_posts(tenant_id,image_asset_id) WHERE image_asset_id IS NOT NULL')
    db.commit();db.execute('PRAGMA foreign_keys=ON')
    for typ,n,t,s in objects(db):
        if typ=='table':
            names=[r[1] for r in cols(db,n) if not r[6]]
            db.execute('EXPLAIN INSERT INTO '+q(n)+' DEFAULT VALUES')
            db.execute('EXPLAIN UPDATE '+q(n)+' SET '+','.join(q(k)+'='+q(k) for k in names)+' WHERE 0')
            db.execute('EXPLAIN DELETE FROM '+q(n)+' WHERE 0')
        elif typ=='view':db.execute('SELECT * FROM '+q(n)+' LIMIT 0')
    assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
    a.output.mkdir(parents=True,exist_ok=True)
    with (a.output/'previous-column-dispositions.csv').open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n');w.writerow(['previous_table','previous_column','proposed_destination','disposition','note'])
        for t in tables:
            for c in cols(old,t):
                k=c[1];assert k in {r[1] for r in cols(db,t)}
                w.writerow([t,k,t+'.'+k,'retain',''])
    (a.output/'target-schema.sql').write_text('-- M4 owner-feedback v10; review-only.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n')
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'))
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:db.backup(out)
    print(stats)
if __name__=='__main__':main()
