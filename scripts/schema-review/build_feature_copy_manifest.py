#!/usr/bin/env python3
"""Add typed feature copy defaults and refresh system metadata."""
import argparse,csv,json,pathlib,re
ROOT=pathlib.Path(__file__).resolve().parents[2]
def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    m=json.loads((ROOT/'seeds/reference-data-manifest-v3.json').read_text());m['version']=4
    entries={e['table']:e for e in m['reference_tables']}
    source=(ROOT/'src/journey/PhotoArrival.tsx').read_text().split('const FALLBACK_PILLARS:',1)[1].split('];',1)[0]
    cards=re.findall(r'title:\s*("(?:[^"\\]|\\.)*"),\s*text:\s*("(?:[^"\\]|\\.)*"),\s*icon:\s*("(?:[^"\\]|\\.)*"),',source)
    assert len(cards)==3,cards
    e=entries['sys_app_copy']
    for r in e['records']:r.update(value_type='text',default_icon_path=None)
    for i,card in enumerate(cards,1):
        headline,paragraph,icon=map(json.loads,card)
        assert (ROOT/'public'/icon.lstrip('/')).is_file(),icon
        for order,(kind,val) in enumerate((('headline',headline),('paragraph',paragraph),('icon',icon)),1):
            e['records'].append(dict(copy_key=f'feature_section.{kind}_{i}',group_name='Feature Section',portal_name=f'Feature {kind.title()} {i}',description=f'Date selection feature card {i}: customizable {kind}.',default_text='' if kind=='icon' else val,value_type='icon' if kind=='icon' else 'text',default_icon_path=val if kind=='icon' else None,is_global=0,sort_order=i*100+order*10))
    e['source_evidence']+='; src/journey/PhotoArrival.tsx FALLBACK_PILLARS for feature defaults and bundled icons.'
    e['review_note']='System-owned definitions; tenant or property text and icon overrides stored separately. Existing feature defaults are brand-specific application fallback content.'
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
        entries[name]['source_evidence']='Generated from v7 schema catalog.'
    a.output.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
    print('Copy definitions',len(e['records']),'system rows',sum(len(r['records']) for r in entries.values() if r['scope']=='global'))
if __name__=='__main__':main()
