#!/usr/bin/env python3
"""Build the owner-approved system catalog from the v4 review database."""
import argparse,csv,json,pathlib,re,sqlite3
from split_rate_cards import objects,cols,q

RENAMES={t:'sys_'+t.removeprefix('ref_') for t in ('ref_border_styles','ref_button_styles','ref_geo_regions','ref_overlay_positions','ref_time_units','ref_policy_types')}
RENAMES.update(schema_tables='sys_schema_tables',schema_fields='sys_schema_fields')
DEFINITION_FIELDS={'group_name','portal_name','description','default_value'}
SYS_SETTINGS="""
CREATE TABLE sys_app_settings (
 setting_key TEXT PRIMARY KEY NOT NULL,
 group_name TEXT NOT NULL DEFAULT 'General',
 portal_name TEXT NOT NULL, description TEXT,
 value_type TEXT NOT NULL CHECK(value_type IN ('boolean','string','number','json')),
 default_value TEXT NOT NULL CHECK(json_valid(default_value)),
 is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(setting_key,value_type,is_global),
 CHECK(value_type='json' OR (value_type='boolean' AND json_type(default_value) IN ('true','false')) OR (value_type='string' AND json_type(default_value)='text') OR (value_type='number' AND json_type(default_value) IN ('integer','real'))),
 CHECK(setting_key NOT LIKE 'booking.rate_geo_targeting.rate.%'),
 CHECK(setting_key NOT IN ('booking.configurable_rate_cards','booking.rate_geo_targeting','booking.member_rates','booking.visual_rate_product_card') OR (is_global=1 AND value_type='boolean'))
)
"""
WEBSAFE="""
CREATE TABLE sys_websafe_fonts (
 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE,
 css_family TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)
"""
TENANT_SETTINGS="""
CREATE TABLE app_settings (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 setting_key TEXT NOT NULL, value_type TEXT NOT NULL,
 is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
 value TEXT CHECK(value IS NULL OR json_valid(value)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 amenity_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,setting_key), UNIQUE(tenant_id,id,value_type,is_global),
 FOREIGN KEY(setting_key,value_type,is_global) REFERENCES sys_app_settings(setting_key,value_type,is_global),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(value IS NULL OR value_type='json' OR (value_type='boolean' AND json_type(value) IN ('true','false')) OR (value_type='string' AND json_type(value)='text') OR (value_type='number' AND json_type(value) IN ('integer','real')))
)
"""
EFFECTIVE="""
CREATE VIEW effective_app_settings AS
 SELECT t.id AS tenant_id, s.setting_key, s.group_name,s.portal_name,s.description,
 s.value_type,s.default_value,s.is_global, a.id AS setting_id,
 COALESCE(a.value,s.default_value) AS value, COALESCE(a.enabled,1) AS enabled,
 a.amenity_id,a.icon_id
 FROM tenants t CROSS JOIN sys_app_settings s
 LEFT JOIN app_settings a ON a.tenant_id=t.id AND a.setting_key=s.setting_key
"""
LOC_EFFECTIVE="""
CREATE VIEW effective_app_settings_locations AS
 SELECT l.tenant_id,l.id AS location_id,s.setting_key,s.value_type,s.is_global,
 CASE WHEN o.enabled=1 THEN o.value ELSE s.value END AS value,
 s.enabled AS enabled
 FROM locations l JOIN effective_app_settings s ON s.tenant_id=l.tenant_id
 LEFT JOIN app_settings_locations o ON o.tenant_id=l.tenant_id AND o.location_id=l.id
 AND o.setting_id=s.setting_id AND s.is_global=0
"""
def rename(s):
    for a,b in RENAMES.items():s=re.sub(r'\b'+a+r'\b',b,s)
    return s

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path)
    a=p.parse_args()
    assert not a.destination.exists()
    old=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True)
    db=sqlite3.connect(':memory:')
    assert old.execute('select count(*) from tenants').fetchone()[0]==0
    tables=[n for typ,n,_,_ in objects(old) if typ=='table']
    assert all(old.execute('select count(*) from '+q(t)).fetchone()[0]==0 for t in tables if t not in RENAMES)
    for typ,n,t,s in objects(old):
        s=rename(s)
        if typ=='table':
            if n in RENAMES:
                s=re.sub(r'^\s*is_system_owned INTEGER[^\n]*,\n','\n',s,flags=re.M)
                if n in ('ref_policy_types','schema_tables','schema_fields'):
                    s=re.sub(r'^\s*tenant_id TEXT NOT NULL,\n','\n',s,flags=re.M)
                    s=re.sub(r',\s*FOREIGN KEY\s*\(tenant_id\) REFERENCES tenants\s*\(id\)','',s)
                    s=re.sub(r'PRIMARY KEY\s*\(tenant_id,\s*','PRIMARY KEY (',s)
                    s=s.replace('FOREIGN KEY (tenant_id, table_name)','FOREIGN KEY (table_name)').replace('REFERENCES sys_schema_tables (tenant_id, table_name)','REFERENCES sys_schema_tables (table_name)')
                if n=='ref_policy_types':
                    s=s.replace(" CHECK (code IN ('property','room_type','rate'))",'')
            if n=='policies':
                s=s.replace('FOREIGN KEY(tenant_id,type_id) REFERENCES "sys_policy_types"(tenant_id,code)','FOREIGN KEY(type_id) REFERENCES sys_policy_types(code)')
            if n=='ref_fonts':
                s=s.replace('source_uri TEXT,','source_uri TEXT, fallback_font_code TEXT NOT NULL DEFAULT \'sans_serif\' REFERENCES sys_websafe_fonts(code),')
            if n=='ref_colors':
                s,count=re.subn(r'hex_value TEXT NOT NULL CHECK\(length\(hex_value\)=7 AND substr\(hex_value,1,1\)=\'#\' AND substr\(hex_value,2\) NOT GLOB \'\*\[\^0-9A-Fa-f\]\*\'\)',"hex_value TEXT NOT NULL CHECK(typeof(hex_value)='text' AND length(hex_value)=7 AND instr(hex_value,char(0))=0 AND hex_value GLOB '#"+"[0-9A-Fa-f]"*6+"')",s)
                assert count==1
            if n=='app_settings':s=TENANT_SETTINGS
        elif typ=='index':
            if n=='idx_schema_fields_display_order':s=s.replace(n,'idx_sys_schema_fields_display_order').replace('(tenant_id, table_name,','(table_name,')
        elif typ=='view':
            if n=='configurable_rate_cards':
                s=s.replace('JOIN app_settings s','JOIN effective_app_settings s').replace('COALESCE(s.value,s.default_value)','s.value')
        db.execute(s)
    for s in (SYS_SETTINGS,WEBSAFE,EFFECTIVE,LOC_EFFECTIVE):
        db.execute(s)
    db.execute('CREATE INDEX ix_app_settings_definition ON app_settings(setting_key,value_type,is_global)')
    db.execute('CREATE INDEX ix_ref_fonts_fallback ON ref_fonts(fallback_font_code)')
    db.execute('CREATE INDEX ix_policies_type ON policies(type_id)')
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
                k=c[1];dt=RENAMES.get(t,t);dk=k;note=''
                if t in RENAMES and k in ('tenant_id','is_system_owned'):
                    w.writerow([t,k,'','remove redundant scope/ownership','Global immutable system catalog']);continue
                if t=='app_settings' and k in DEFINITION_FIELDS:dt='sys_app_settings'
                if t=='app_settings' and k in ('setting_key','value_type','is_global'):note='System definition canonical; tenant key/type/scope retained as constrained FK.'
                assert dk in {r[1] for r in cols(db,dt)},(t,k,dt)
                w.writerow([t,k,dt+'.'+dk,'retain' if dt==t else 'move to system catalog',note])
    (a.output/'target-schema.sql').write_text('-- M4 owner-feedback v5; review-only, zero triggers.\n'+'\n\n'.join(s.strip().rstrip(';')+';' for _,_,_,s in objects(db))+'\n')
    stats=dict(db.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    stats.update(trigger=0,columns=sum(len(cols(db,n)) for typ,n,_,_ in objects(db) if typ=='table'),foreign_keys=sum(len({r[0] for r in db.execute('PRAGMA foreign_key_list('+q(n)+')')}) for typ,n,_,_ in objects(db) if typ=='table'))
    (a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n')
    with sqlite3.connect(a.destination) as out:db.backup(out)
    print(stats)
if __name__=='__main__':main()
