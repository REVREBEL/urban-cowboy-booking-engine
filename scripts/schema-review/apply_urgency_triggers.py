#!/usr/bin/env python3
"""Add system-defined urgency rules and sparse tenant/property configuration."""
import argparse,csv,json,pathlib,sqlite3
from split_rate_cards import objects,cols,q

# NULL overrides inherit, including text; empty text is an explicit customization.
CONFIG="""
 enabled INTEGER CHECK(enabled IN (0,1)),
 threshold_min REAL CHECK(threshold_min IS NULL OR (typeof(threshold_min) IN ('integer','real') AND threshold_min>=0 AND threshold_min<1e308)),
 threshold_max REAL CHECK(threshold_max IS NULL OR (typeof(threshold_max) IN ('integer','real') AND threshold_max>=0 AND threshold_max<1e308)),
 minimum_sample_count INTEGER CHECK(typeof(minimum_sample_count)='integer' AND minimum_sample_count>0 OR minimum_sample_count IS NULL),
 lookback_minutes INTEGER CHECK(typeof(lookback_minutes)='integer' AND lookback_minutes>0 OR lookback_minutes IS NULL),
 max_age_seconds INTEGER CHECK(typeof(max_age_seconds)='integer' AND max_age_seconds>0 OR max_age_seconds IS NULL),
 priority INTEGER CHECK(typeof(priority)='integer' AND priority>=0 OR priority IS NULL),
 title TEXT, description TEXT,
 CHECK(threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max)
"""
# Table-level constraints go after every column.
COLS, RANGE = CONFIG.rsplit(',\n CHECK(',1)
COLS=COLS.strip()
RANGE='CHECK('+RANGE.strip()
FIELDS=('enabled','threshold_min','threshold_max','minimum_sample_count','lookback_minutes','max_age_seconds','priority','title','description')
def build(db):
    db.execute("""CREATE TABLE sys_urgency_triggers (
 trigger_key TEXT PRIMARY KEY NOT NULL,
 portal_name TEXT NOT NULL, definition TEXT NOT NULL,
 component_name TEXT NOT NULL, metric TEXT NOT NULL,
 source_kind TEXT NOT NULL,
 unit TEXT NOT NULL CHECK(unit IN ('count','rating_5','percent','minor_currency','seconds')),
 requires_lookback INTEGER NOT NULL DEFAULT 0 CHECK(requires_lookback IN (0,1)),
 requires_min_samples INTEGER NOT NULL DEFAULT 0 CHECK(requires_min_samples IN (0,1)),
 requires_threshold INTEGER NOT NULL DEFAULT 1 CHECK(requires_threshold IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 """+COLS+""",
 CHECK(enabled IS NOT NULL AND priority IS NOT NULL),
 """+RANGE+")")
    db.execute("""CREATE TABLE urgency_triggers (
 tenant_id TEXT NOT NULL, trigger_key TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 """+COLS+""",
 PRIMARY KEY(tenant_id,trigger_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(trigger_key) REFERENCES sys_urgency_triggers(trigger_key),
 """+RANGE+")")
    db.execute("""CREATE TABLE urgency_trigger_locations (
 tenant_id TEXT NOT NULL, trigger_key TEXT NOT NULL, location_id TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 """+COLS+""",
 PRIMARY KEY(tenant_id,trigger_key,location_id),
 FOREIGN KEY(tenant_id,trigger_key) REFERENCES urgency_triggers(tenant_id,trigger_key) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 """+RANGE+")")
    db.execute('CREATE INDEX ix_urgency_trigger_locations_location ON urgency_trigger_locations(tenant_id,location_id)')
    metadata='s.trigger_key,s.portal_name,s.definition,s.component_name,s.metric,s.source_kind,s.unit,s.requires_lookback,s.requires_min_samples,s.requires_threshold'
    # Inherited values can create invalid combinations even when each individual row is valid.
    # Report configuration validity separately from requested activation; never claim a signal exists.
    valid="""(threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max)
 AND (requires_threshold=0 OR threshold_min IS NOT NULL OR threshold_max IS NOT NULL)
 AND (requires_lookback=0 OR lookback_minutes IS NOT NULL)
 AND (requires_min_samples=0 OR minimum_sample_count IS NOT NULL)
 AND (unit NOT IN ('rating_5','percent') OR (COALESCE(threshold_min,0)<=CASE unit WHEN 'rating_5' THEN 5 ELSE 100 END AND COALESCE(threshold_max,0)<=CASE unit WHEN 'rating_5' THEN 5 ELSE 100 END))
 AND (unit NOT IN ('count','minor_currency','seconds') OR ((threshold_min IS NULL OR threshold_min=CAST(threshold_min AS INTEGER)) AND (threshold_max IS NULL OR threshold_max=CAST(threshold_max AS INTEGER))))"""
    for name,scope,joins,aliases in [
      ('effective_urgency_triggers','t.id AS tenant_id','FROM tenants t CROSS JOIN sys_urgency_triggers s LEFT JOIN urgency_triggers a ON a.tenant_id=t.id AND a.trigger_key=s.trigger_key',('a','s')),
      ('effective_urgency_trigger_locations','l.tenant_id,l.id AS location_id','FROM locations l CROSS JOIN sys_urgency_triggers s LEFT JOIN urgency_triggers a ON a.tenant_id=l.tenant_id AND a.trigger_key=s.trigger_key LEFT JOIN urgency_trigger_locations o ON o.tenant_id=l.tenant_id AND o.trigger_key=s.trigger_key AND o.location_id=l.id',('o','a','s'))]:
        resolved=','.join('COALESCE('+','.join(alias+'.'+field for alias in aliases)+') AS '+('requested_enabled' if field=='enabled' else field) for field in FIELDS)
        db.execute('CREATE VIEW '+name+' AS WITH resolved AS (SELECT '+scope+','+metadata+','+resolved+' '+joins+'), checked AS (SELECT resolved.*, CASE WHEN '+valid+' THEN 1 ELSE 0 END AS configuration_valid FROM resolved) SELECT checked.*, CASE WHEN requested_enabled=1 AND configuration_valid=1 THEN 1 ELSE 0 END AS enabled FROM checked')
def main():
    p=argparse.ArgumentParser();p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    assert not a.destination.exists()
    old=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True);db=sqlite3.connect(':memory:')
    tables=[n for typ,n,_,_ in objects(old) if typ=='table']
    assert all(old.execute('SELECT count(*) FROM '+q(t)).fetchone()[0]==0 for t in tables if not t.startswith('sys_'))
    for typ,n,t,s in objects(old):db.execute(s)
    build(db)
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
            for c in cols(old,t):w.writerow([t,c[1],t+'.'+c[1],'retain',''])
    (a.output/'target-schema.sql').write_text('-- M4 owner-feedback v12; review-only.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n')
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'))
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:db.backup(out)
    print(stats)
if __name__=='__main__':main()
