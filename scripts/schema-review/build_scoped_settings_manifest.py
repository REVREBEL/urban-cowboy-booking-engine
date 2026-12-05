#!/usr/bin/env python3
"""Seed the reviewed nine settings and refresh schema metadata."""
import argparse,csv,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
GLOBAL={'amenities_features.new_icon_global_default','booking.configurable_rate_cards','booking.enable_feature_section','booking.production_layout','booking.demo_layout'}
LOCATION={'booking.member_rates','booking.rate_geo_targeting','booking.enable_demo_engine','booking.enable_event_dates_quick_selection'}
REMOVED='booking.visual_rate_product_card'

def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    m=json.loads((ROOT/'seeds/reference-data-manifest-v4.json').read_text());m['version']=5
    entries={e['table']:e for e in m['reference_tables']}
    settings=entries['sys_app_settings']
    assert {r['setting_key'] for r in settings['records']}==GLOBAL|LOCATION|{REMOVED}
    settings['records']=[r for r in settings['records'] if r['setting_key']!=REMOVED]
    for r in settings['records']:
        r['is_global']=int(r['setting_key'] in GLOBAL)
        if r['setting_key']=='booking.member_rates':r['description']='Enable member rate products for the selected location.'
        if r['setting_key']=='booking.rate_geo_targeting':r['description']='Enable geographic targeting for rate products at the selected location.'
    settings['source_evidence']+='; owner scope review: five tenant-global and four location-capable settings; redundant visual rate card control retired.'
    tables=list(csv.DictReader((a.catalog/'tables.csv').open()));columns=list(csv.DictReader((a.catalog/'columns.csv').open()))
    for name,source_rows,key in [('sys_schema_tables',tables,lambda r:(r['table'],)),('sys_schema_fields',columns,lambda r:(r['table'],r['column']))]:
        existing={((r['table_name'],) if name=='sys_schema_tables' else (r['table_name'],r['field_name'])):r for r in entries[name]['records']}
        rows=[];orders={}
        for r in source_rows:
            t=r['table'];old=existing.get(key(r),{})
            if name=='sys_schema_tables':
                rows.append(dict(table_name=t,display_name=old.get('display_name',t.replace('_',' ').title()),description=r['purpose']))
            else:
                k=r['column'];orders[t]=orders.get(t,0)+10
                rows.append(dict(table_name=t,field_name=k,label=old.get('label',k.replace('_',' ').title()),description=r['definition'],tooltip=old.get('tooltip'),sort_order=orders[t]))
        entries[name]['records']=rows
        entries[name]['source_evidence']='Generated from v8 schema catalog.'
    a.output.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
    p=a.catalog/'source-field-dispositions.csv'
    rows=list(csv.DictReader(p.open()))
    for r in rows:
        if r['collection']=='Locations' and r['source_field'] in ('production-layout','demo-layout','enable-feature-section'):
            key={'production-layout':'booking.production_layout','demo-layout':'booking.demo_layout','enable-feature-section':'booking.enable_feature_section'}[r['source_field']]
            r['proposed_target']='app_settings.value:'+key
            r['proposed_disposition']='M5: reconcile historical location values to one tenant-global override; do not choose conflicting source values silently; preserve history'
    with p.open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n');w.writeheader();w.writerows(rows)
    print('Settings',len(settings['records']),'system rows',sum(len(e['records']) for e in entries.values() if e['scope']=='global'))
if __name__=='__main__':main()
