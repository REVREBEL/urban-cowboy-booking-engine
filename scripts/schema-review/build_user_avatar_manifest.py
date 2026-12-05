#!/usr/bin/env python3
"""Refresh system schema metadata for the user avatar field."""
import argparse,csv,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    m=json.loads((ROOT/'seeds/reference-data-manifest-v7.json').read_text());m['version']=8
    entries={e['table']:e for e in m['reference_tables']}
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
        entries[name]['source_evidence']='Generated from v11 schema catalog.'
    a.output.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
    print('System rows',sum(len(e['records']) for e in entries.values() if e['scope']=='global'))
if __name__=='__main__':main()
