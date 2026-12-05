#!/usr/bin/env python3
"""Refresh system schema metadata for canonical uppercase colors."""
import argparse,csv,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    m=json.loads((ROOT/'seeds/reference-data-manifest-v5.json').read_text());m['version']=6
    entries={e['table']:e for e in m['reference_tables']}
    fields={(r['table'],r['column']):r for r in csv.DictReader((a.catalog/'columns.csv').open())}
    assert 'uppercase' in fields['ref_colors','hex_value']['definition']
    for r in entries['sys_schema_fields']['records']:
        if (r['table_name'],r['field_name'])==('ref_colors','hex_value'):
            r['description']=fields['ref_colors','hex_value']['definition']
    entries['sys_schema_fields']['source_evidence']='Generated from v9 schema catalog; uppercase color constraint reflected.'
    a.output.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
if __name__=='__main__':main()
