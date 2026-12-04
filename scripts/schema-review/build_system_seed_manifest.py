#!/usr/bin/env python3
"""Generate the global system seed inventory from the approved vocabularies and catalog."""
import argparse,csv,json,pathlib,sqlite3
from apply_system_catalog import RENAMES
ROOT=pathlib.Path(__file__).resolve().parents[2]
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('catalog',type=pathlib.Path)
    p.add_argument('source',type=pathlib.Path,help='Historical M3 reference/setting evidence')
    p.add_argument('output',type=pathlib.Path)
    a=p.parse_args()
    old=json.loads((ROOT/'seeds/reference-data-manifest-v1.json').read_text())
    old['version']=2
    old['description']='Canonical system catalogs and tenant-owned reference seed sets.'
    entries=[]
    for e in old['reference_tables']:
        if e['table'] in RENAMES:
            e['table']=RENAMES[e['table']]
            e['scope']='global';e['initialization_stage']='after_database_schema_created';e['key_columns']=['code']
            e['review_note']='Global fixed vocabulary: system-only changes through version-controlled seeds.'
        entries.append(e)
    def system(table,keys,records,purpose,evidence,user_facing=False):
        entries.append(dict(table=table,scope='global',initialization_stage='after_database_schema_created',seed_requirement='required',seed_definition_status='complete',user_facing=user_facing,key_columns=keys,records=records,purpose=purpose,source_evidence=evidence,review_note='Entire table is system-owned.'))
    font_data=[
        ('arial','Arial','Arial, sans-serif'),('verdana','Verdana','Verdana, sans-serif'),
        ('tahoma','Tahoma','Tahoma, sans-serif'),('georgia','Georgia','Georgia, serif'),
        ('times_new_roman','Times New Roman',"'Times New Roman', serif"),
        ('trebuchet_ms','Trebuchet MS',"'Trebuchet MS', sans-serif"),
        ('courier_new','Courier New',"'Courier New', monospace"),
        ('system_ui','System UI','system-ui, sans-serif'),('sans_serif','Sans Serif','sans-serif'),
        ('serif','Serif','serif'),('monospace','Monospace','monospace')]
    system('sys_websafe_fonts',['code'],[dict(code=c,name=n,css_family=f,sort_order=(i+1)*10) for i,(c,n,f) in enumerate(font_data)],'Validated system font fallback choices.','Owner-approved fallback vocabulary.')
    db=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True);db.row_factory=sqlite3.Row
    settings=[dict(r) for r in db.execute("SELECT DISTINCT setting_key,group_name,portal_name,description,value_type,default_value,is_global FROM app_settings WHERE setting_key NOT LIKE 'booking.rate_geo_targeting.rate.%' ORDER BY setting_key")]
    assert len(settings)==5 and len({r['setting_key'] for r in settings})==5
    # Property settings already defined in src/types/site-settings.ts.
    # Preserve the safe application defaults, not the Catskills-specific values.
    property_settings=[
        ('enable_feature_section','Enable Feature Section','boolean','false',
         'Enables or disables the three feature highlight cards at the bottom of the date selection page. When enabled, personalize the main headline, description and icon for each card.'),
        ('production_layout','Production Layout','string','"card"',
         'Select Card Layout or Photo Layout for the production booking engine. Allowed values: card, photo.'),
        ('demo_layout','Demo Layout','string','"card"',
         'Select Card Layout or Photo Layout for the demo booking engine. Allowed values: card, photo.'),
        ('enable_demo_engine','Enable Demo Engine','boolean','false',
         'Enables the demo booking engine at /booking/studio.'),
        ('enable_event_dates_quick_selection','Enable Event Dates Quick Selection','boolean','false',
         'Provides one-click shortcut chips for curated seasonal events, marketing packages or popular date ranges, bypassing manual calendar navigation across months. Positioned inside the calendar picker modal or overlay, directly beneath the dual-month calendar view and above the primary search summary bar.'),
    ]
    settings.extend(dict(setting_key='booking.'+key,group_name='Booking Engine',portal_name=label,
                         description=description,value_type=kind,default_value=default,is_global=0)
                    for key,label,kind,default,description in property_settings)
    assert len(settings)==10 and len({r['setting_key'] for r in settings})==10
    system('sys_app_settings',['setting_key'],settings,'Supported application settings and defaults.','M3 verified setting definitions; owner-requested property settings and defaults from src/types/site-settings.ts. Per-rate geo rules are normalized separately.',True)
    with (a.catalog/'tables.csv').open() as f:tables=list(csv.DictReader(f))
    with (a.catalog/'columns.csv').open() as f:columns=list(csv.DictReader(f))
    dispositions={(r['previous_table'],r['previous_column']):r['proposed_destination'] for r in csv.DictReader((a.catalog/'previous-column-dispositions.csv').open())}
    # Preserve useful legacy editorial labels, but prefer current schema semantics for definitions.
    aliases={'bed_types':'ref_bed_configurations','room_type_beds':'room_type_bed_types'}
    historical_tables={aliases.get(r['table_name'],r['table_name']):dict(r) for r in db.execute('SELECT * FROM schema_tables')}
    historical_fields={(aliases.get(r['table_name'],r['table_name']),r['field_name']):dict(r) for r in db.execute('SELECT * FROM schema_fields')}
    trows=[]
    for r in tables:
        name=r['table']
        label=historical_tables.get(name,{}).get('display_name') or name.replace('_',' ').title()
        trows.append(dict(table_name=name,display_name=label,description=r['purpose']))
    frows=[];orders={}
    for r in columns:
        name,k=r['table'],r['column']
        orders[name]=orders.get(name,0)+10
        hist=historical_fields.get((name,k),{})
        # Do not carry obsolete migration advice about Mews mappings into current field tooltips.
        if (name,k)==('room_types','mews_room_category_id'):hist={}
        frows.append(dict(table_name=name,field_name=k,label=hist.get('label') or k.replace('_',' ').title(),description=r['definition'],tooltip=hist.get('tooltip'),sort_order=orders[name]))
    system('sys_schema_tables',['table_name'],trows,'Global table descriptions and labels.','Generated from v5 tables.csv; historical labels retained where relevant.')
    system('sys_schema_fields',['table_name','field_name'],frows,'Global field definitions and UI help.','Generated from v5 columns.csv; applicable historical labels/tooltips retained.')
    old['reference_tables']=entries
    old['ownership']['meaning']='sys_* tables are wholly system-owned without a flag; ref_* tenant rows use is_system_owned.'
    old['audit_contract']['checks']=['All sys_* and master ref_* tables registered','sys_* tables have no tenant_id or ownership flag; audit every row','Tenant reference tables have constrained is_system_owned default 0; audit flagged rows','Expected records, ownership, missing/extra keys and value drift','Incomplete definitions block strict acceptance']
    a.output.write_text(json.dumps(old,indent=2,ensure_ascii=False)+'\n')
    print('System tables:',sum(e['table'].startswith('sys_') for e in entries),'system rows:',sum(len(e['records']) for e in entries if e['table'].startswith('sys_')),'pending tenant sets:',sum(e['seed_definition_status']!='complete' for e in entries))
if __name__=='__main__':main()
