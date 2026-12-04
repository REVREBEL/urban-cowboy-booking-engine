#!/usr/bin/env python3
"""Build the owner-directed rate/card split from the v3 review candidate."""
import argparse
import csv
import json
import pathlib
import re
import sqlite3

MOVED = (
    'eyebrow', 'headline', 'description', 'cta_label', 'theme_id',
    'desktop_overlay_position_code', 'mobile_overlay_position_code',
    'is_default_theme', 'default_card',
)
CARD_DDL = """
CREATE TABLE rate_cards (
 tenant_id TEXT NOT NULL,
 rate_id TEXT NOT NULL,
 eyebrow TEXT,
 headline TEXT,
 description TEXT,
 cta_label TEXT,
 full_card_path TEXT CHECK(full_card_path IS NULL OR length(trim(full_card_path))>0),
 compact_card_path TEXT CHECK(compact_card_path IS NULL OR length(trim(compact_card_path))>0),
 horizontal_card_path TEXT CHECK(horizontal_card_path IS NULL OR length(trim(horizontal_card_path))>0),
 theme_id TEXT,
 desktop_overlay_position_code TEXT NOT NULL DEFAULT 'normal',
 mobile_overlay_position_code TEXT NOT NULL DEFAULT 'normal',
 is_default_theme INTEGER NOT NULL DEFAULT 0 CHECK(is_default_theme IN (0,1)),
 default_card INTEGER CHECK(default_card IN (0,1)),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,rate_id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,theme_id) REFERENCES ref_themes(tenant_id,code),
 FOREIGN KEY(desktop_overlay_position_code) REFERENCES ref_overlay_positions(code),
 FOREIGN KEY(mobile_overlay_position_code) REFERENCES ref_overlay_positions(code),
 CHECK(is_default_theme=0 OR theme_id IS NOT NULL)
)
"""
GATE_DDL = """
CREATE VIEW configurable_rate_cards AS
 SELECT c.*, r.location_id,
        COALESCE(c.theme_id, fallback.theme_id) AS effective_theme_id
 FROM rate_cards c
 JOIN rates r ON r.tenant_id=c.tenant_id AND r.id=c.rate_id
 JOIN app_settings s ON s.tenant_id=c.tenant_id
    AND s.setting_key='booking.configurable_rate_cards'
    AND s.enabled=1 AND s.is_global=1 AND s.value_type='boolean'
    AND json_extract(COALESCE(s.value,s.default_value),'$')=1
 LEFT JOIN rate_cards fallback ON fallback.tenant_id=c.tenant_id AND fallback.is_default_theme=1
"""
def q(s):
    return '"' + s.replace('"','""') + '"'

def objects(db):
    return db.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END,name").fetchall()

def cols(db,t):
    return db.execute('PRAGMA table_xinfo('+q(t)+')').fetchall()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source',type=pathlib.Path)
    p.add_argument('destination',type=pathlib.Path)
    p.add_argument('output',type=pathlib.Path)
    a=p.parse_args()
    if a.destination.exists():
        raise ValueError('Destination already exists')
    src=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True)
    db=sqlite3.connect(':memory:')
    tables=[n for typ,n,_,_ in objects(src) if typ=='table']
    # Review-only: do not silently convert an already populated tenant database.
    assert all(src.execute('SELECT COUNT(*) FROM '+q(t)).fetchone()[0]==0
               for t in tables if t not in ('ref_border_styles','ref_button_styles','ref_geo_regions','ref_overlay_positions','ref_time_units'))
    statements=[]
    indexes=[]
    views=[]
    for typ,n,t,s in objects(src):
        if typ=='table':
            if n=='rates':
                for field in MOVED:
                    s,count=re.subn(r'^\s*'+field+r'\s+[^\n]+,\n','\n',s,flags=re.M)
                    assert count==1,(field,count)
                s,count=re.subn(r',\s*FOREIGN KEY\(tenant_id,theme_id\) REFERENCES "ref_themes"\(tenant_id,code\)','',s)
                assert count==1
                s,count=re.subn(r',\s*CHECK\(is_default_theme=0 OR theme_id IS NOT NULL\)','',s)
                assert count==1
            if n=='ref_fonts':
                s,count=re.subn(r'\bsource_url\b','source_uri',s);assert count==1
            if n=='media_placements':
                # The prior rate placement owner represents offer/card artwork.
                s=re.sub(r'\brate_id\b','rate_card_id',s)
                s=s.replace("WHEN rate_card_id IS NOT NULL THEN 'rates'","WHEN rate_card_id IS NOT NULL THEN 'rate_cards'")
                s=s.replace('FOREIGN KEY(tenant_id,rate_card_id) REFERENCES rates(tenant_id,id)',
                            'FOREIGN KEY(tenant_id,rate_card_id) REFERENCES rate_cards(tenant_id,rate_id)')
                # The three card variants have exactly one writable owner.
                # Other card-associated media may still use typed placements.
                s=s.rstrip()[:-1]+",\n CHECK(rate_card_id IS NULL OR lower(replace(trim(placement_type),'-','_')) NOT IN ('full_card','compact_card','horizontal_card'))\n)"

            statements.append(s)
        elif typ=='index':
            if t=='rates' and n in ('ix_own_rates_desktop_overlay_position_code','ix_own_rates_mobile_overlay_position_code','ix_own_rates_tenant_id_theme_id','uq_rates_default_theme'):
                s=s.replace(n,n.replace('rates','rate_cards')).replace('ON "rates"','ON "rate_cards"').replace('ON rates','ON rate_cards')
            elif t=='media_placements' and n=='idx_media_placements_rate_id':
                s=s.replace('rate_id','rate_card_id')
            indexes.append(s)
        elif typ=='view':
            views.append(s)
        else:
            raise AssertionError((typ,n))
    statements.append(CARD_DDL)
    for s in statements+indexes+views+[GATE_DDL]:
        db.execute(s)
    db.commit()
    db.execute('PRAGMA foreign_keys=ON')
    for t in tables:
        names=[c[1] for c in cols(src,t) if not c[6]]
        rows=src.execute('SELECT '+','.join(map(q,names))+' FROM '+q(t)).fetchall()
        if rows:
            db.executemany('INSERT INTO '+q(t)+' ('+','.join(map(q,names))+') VALUES ('+','.join('?' for _ in names)+')',rows)
    db.commit()
    assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
    for typ,n,t,s in objects(db):
        if typ=='table':
            names=[c[1] for c in cols(db,n) if not c[6]]
            db.execute('EXPLAIN INSERT INTO '+q(n)+' DEFAULT VALUES')
            db.execute('EXPLAIN UPDATE '+q(n)+' SET '+','.join(q(k)+'='+q(k) for k in names)+' WHERE 0')
            db.execute('EXPLAIN DELETE FROM '+q(n)+' WHERE 0')
        elif typ=='view':
            db.execute('SELECT * FROM '+q(n)+' LIMIT 0')
    a.output.mkdir(parents=True,exist_ok=True)
    with (a.output/'previous-column-dispositions.csv').open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(['previous_table','previous_column','proposed_destination','disposition','note'])
        for t in tables:
            for c in cols(src,t):
                k=c[1]
                dt,dk=('rate_cards',k) if t=='rates' and k in MOVED else ('media_placements','rate_card_id') if t=='media_placements' and k=='rate_id' else ('ref_fonts','source_uri') if t=='ref_fonts' and k=='source_url' else (t,k)
                assert dk in {x[1] for x in cols(db,dt)}
                w.writerow([t,k,dt+'.'+dk,'move to card presentation' if dt!=t or dk!=k else 'retain','Font source supports URL or managed object key' if t=='ref_fonts' and dk!=k else 'Additional card media references card, not rate' if dk!=k else ''])
    ddl='-- M4 owner-feedback v4; review-only, zero triggers.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n'
    (a.output/'target-schema.sql').write_text(ddl)
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),
                 foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'),
                 rate_card_fields_moved=list(MOVED),rate_card_artwork_fields=['full_card_path','compact_card_path','horizontal_card_path'],global_seed_records=15,tenant_records=0)
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:
        db.backup(out)
    print(json.dumps(stats,indent=2))

if __name__=='__main__':
    main()
