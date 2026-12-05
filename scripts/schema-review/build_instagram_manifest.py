#!/usr/bin/env python3
"""Refresh system schema metadata and record Instagram source field dispositions."""
import argparse,csv,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    m=json.loads((ROOT/'seeds/reference-data-manifest-v6.json').read_text());m['version']=7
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
        entries[name]['source_evidence']='Generated from v10 schema catalog.'
    a.output.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
    rows=[
      ('Name','instagram_posts.name'),('Slug','instagram_posts.slug'),
      ('Collection ID','Historical source evidence; exact value not present in supplied headers'),
      ('Locale ID','Historical source revision cmsLocaleId'),
      ('Item ID','instagram_posts.id; preserve historical item identity'),
      ('Archived','instagram_posts.status; archive flag takes precedence'),
      ('Draft','instagram_posts.status; draft flag otherwise determines draft'),
      ('Created On','instagram_posts.created_at'),('Updated On','instagram_posts.updated_at'),
      ('Published On','instagram_posts.published_at'),
      ('Media Type','instagram_posts.media_type; resolve post/reel from observed permalink route; preserve opaque option ID'),
      ('Caption','instagram_posts.caption'),('Instagram url','instagram_posts.instagram_url'),
      ('Image','instagram_posts.image_asset_id; media_assets.id; media_versions.source_url'),
      ('Image URL','instagram_posts.image_url'),('Shortcode','instagram_posts.shortcode'),
      ('Instagram Username','instagram_posts.instagram_username'),('Sort','instagram_posts.sort_order'),
      ('Caption RIch Text','instagram_posts.caption_rich_text')]
    with (a.catalog/'instagram-source-fields.csv').open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n');w.writerow(['source_header','canonical_destination']);w.writerows(rows)
    print('System rows',sum(len(e['records']) for e in entries.values() if e['scope']=='global'))
if __name__=='__main__':main()
