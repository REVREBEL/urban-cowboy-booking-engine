#!/usr/bin/env python3
"""Seed the policy-language copy catalog from existing application fallback text."""
import argparse,csv,json,pathlib,re
ROOT=pathlib.Path(__file__).resolve().parents[2]
# Stable copy keys use the existing application and Webflow concepts, not CMS IDs.
FIELDS=[
 ('refundableLanguage','refundable_language','Milestone 1: Refundable Language','Refundable Language'),
 ('refundableLanguageSubTitle','refundable_language_subtitle','Milestone 1: Refundable Language Sub Title','Refundable Language Subtitle'),
 ('partiallyRefundableLanguage','partially_refundable_language','Milestone 2: Partially Refundable Language','Partially Refundable Language'),
 ('partiallyRefundableLanguageSubTitle','partially_refundable_language_subtitle','Milestone 2: Partially Refundable Language Sub Title','Partially Refundable Language Subtitle'),
 ('nonRefundableLanguage','non_refundable_language','Milestone 3: Non-Refundable Language','Non-Refundable Language'),
 ('nonRefundableLanguageSubTitle','non_refundable_language_subtitle','Milestone 3: Non-Refundable Language Sub Title','Non-Refundable Language Subtitle'),
 ('atTimeOfBooking','at_time_of_booking','Timeline Date 1: At Time of Booking','At Time of Booking'),
 ('atTimeOfBookingSubTitle','at_time_of_booking_subtitle','Timeline Date 1: At Time of Booking Sub Title','At Time of Booking Subtitle'),
 ('nextDueDate','next_due_date','Timeline Date 2: Next Due Date','Next Due Date'),
 ('nextDueDateSubTitle','next_due_date_subtitle','Timeline Date 2: Next Due Date Sub TItle','Next Due Date Subtitle'),
]
def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    manifest=json.loads((ROOT/'seeds/reference-data-manifest-v2.json').read_text())
    manifest['version']=3
    source=(ROOT/'src/types/policy-language.ts').read_text()
    block=source.split('export const DEFAULT_POLICY_LANGUAGE: PolicyLanguage = {',1)[1].split('};',1)[0]
    defaults={k:json.loads(v) for k,v in re.findall(r'^\s*(\w+):\s*("(?:[^"\\]|\\.)*"),',block,re.M)}
    assert set(defaults)=={r[0] for r in FIELDS}
    records=[dict(copy_key='policy_language.'+key,group_name='Policy Language',portal_name=label,
                  description='Customizable guest-facing '+label.lower()+' in the policy/payment timeline.',
                  default_text=defaults[app],is_global=0,sort_order=(i+1)*10)
             for i,(app,key,header,label) in enumerate(FIELDS)]
    entries={e['table']:e for e in manifest['reference_tables']}
    entries['sys_app_copy']=dict(table='sys_app_copy',scope='global',initialization_stage='after_database_schema_created',seed_requirement='required',seed_definition_status='complete',user_facing=True,key_columns=['copy_key'],records=records,purpose='System copy definitions and inherited default text.',source_evidence='src/types/policy-language.ts DEFAULT_POLICY_LANGUAGE and owner-provided Webflow headers.',review_note='System-owned definitions; property or tenant text overrides are stored separately.')
    tables=list(csv.DictReader((a.catalog/'tables.csv').open()))
    columns=list(csv.DictReader((a.catalog/'columns.csv').open()))
    old_tables={r['table_name']:r for r in entries['sys_schema_tables']['records']}
    old_fields={(r['table_name'],r['field_name']):r for r in entries['sys_schema_fields']['records']}
    for k in ('group_name','portal_name','description','default_text'):
        old_fields[('sys_app_copy',k)]=old_fields[('app_copy',k)]
    entries['sys_schema_tables']['records']=[dict(table_name=r['table'],display_name=old_tables.get(r['table'],{}).get('display_name',r['table'].replace('_',' ').title()),description=r['purpose']) for r in tables]
    orders={};rows=[]
    for r in columns:
        t,k=r['table'],r['column'];orders[t]=orders.get(t,0)+10;old=old_fields.get((t,k),{})
        rows.append(dict(table_name=t,field_name=k,label=old.get('label',k.replace('_',' ').title()),description=r['definition'],tooltip=old.get('tooltip'),sort_order=orders[t]))
    entries['sys_schema_fields']['records']=rows
    for name in ('sys_schema_tables','sys_schema_fields'):
        entries[name]['source_evidence']='Generated from v6 schema catalog; relevant existing labels/tooltips retained.'
    manifest['reference_tables']=list(entries.values())
    a.output.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
    with (a.catalog/'policy-language-source-fields.csv').open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n');w.writerow(['source_header','canonical_destination','disposition'])
        for app,key,header,label in FIELDS:w.writerow([header,'app_copy_locations.custom_text:policy_language.'+key,'Import verified property wording; retain existing application default if empty; tenant override only if source explicitly tenant-wide'])
        w.writerow(['Location','app_copy_locations.location_id','Resolve verified property identity; missing location is not automatically tenant-wide'])
        for header in ('Name','Slug','Collection ID','Locale ID','Item ID','Archived','Draft','Created On','Updated On','Published On'):
            w.writerow([header,'Historical source archive','Preserve source identity, locale, publication and history in import evidence; do not duplicate in system copy definitions'])
    print('Seeded copy definitions:',len(records),'total system records:',sum(len(e['records']) for e in entries.values() if e['scope']=='global'))
if __name__=='__main__':main()
