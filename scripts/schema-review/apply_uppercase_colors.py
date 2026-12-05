#!/usr/bin/env python3
"""Enforce uppercase RGB hex colors in the v8 review schema."""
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
        if typ=='table' and n=='ref_colors':
            assert s.count('[0-9A-Fa-f]')==6
            s=s.replace('[0-9A-Fa-f]','[0-9A-F]')
        db.execute(s)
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
                w.writerow([t,k,t+'.'+k,'retain','Canonical uppercase RGB; normalize valid legacy colors before import' if t=='ref_colors' and k=='hex_value' else ''])
    (a.output/'target-schema.sql').write_text('-- M4 owner-feedback v9; review-only.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n')
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'))
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:db.backup(out)
    print(stats)
if __name__=='__main__':main()
