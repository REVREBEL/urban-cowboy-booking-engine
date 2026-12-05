#!/usr/bin/env python3
"""Generate the updated catalog and explicit previous-proposal dispositions."""
import argparse,collections,csv,html,json,pathlib,re,sqlite3
p=argparse.ArgumentParser();p.add_argument('prior',type=pathlib.Path);p.add_argument('candidate',type=pathlib.Path);p.add_argument('prior_catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);p.add_argument('--dispositions',type=pathlib.Path);a=p.parse_args()
def connect(p):
    c=sqlite3.connect(p.resolve().as_uri()+'?mode=ro',uri=True);c.row_factory=sqlite3.Row;return c
old,db=connect(a.prior),connect(a.candidate)
def read(f):return list(csv.DictReader(f.open()))
def write(f,rows):
    with (a.output/f).open('w',newline='') as h:
        w=csv.DictWriter(h,fieldnames=list(rows[0]),lineterminator='\n');w.writeheader();w.writerows(rows)
def qi(s):return '"'+s.replace('"','""')+'"'
def inv(c):return {r['name']:{x['name']:x for x in c.execute('PRAGMA table_xinfo('+qi(r['name'])+')')} for r in c.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
before,after=inv(old),inv(db)
disposition_rows=read(a.dispositions) if a.dispositions else []
explicit={(r['previous_table'],r['previous_column']):r['proposed_destination'] for r in disposition_rows if r['proposed_destination']}
removed={(r['previous_table'],r['previous_column']) for r in disposition_rows if not r['proposed_destination']}
if a.dispositions:
    previous_keys={(t,k) for t,cs in before.items() for k in cs}
    assert previous_keys == set(explicit) | removed, ('incomplete previous-column dispositions', previous_keys - set(explicit) - removed, (set(explicit) | removed) - previous_keys)
renames={} if explicit else {r['previous_table']:r['proposed_table'] for r in read(a.output/'reference-dispositions.csv') if r['previous_table'] and '.' not in r['proposed_table']}
def valid(t,k):return k in {r['name'] for r in db.execute('PRAGMA table_xinfo('+qi(t)+')')}
direct={'room_type_group_memberships':'room_type_group_id','room_type_classes':'room_class_id','room_type_bed_configurations':'bed_configuration_id'}
style={'button_color':'button_color_code','text_color':'text_color_code','accent_color':'accent_color_code','rate_font':'font_pair_code','button_style':'button_style_code','border_options':'border_style_code','desktop_overlay_position':'desktop_overlay_position_code','mobile_overlay_position':'mobile_overlay_position_code'}
def path(t,k):
    if explicit:return explicit.get((t,k),t+'.'+k)
    if t in direct:
        if k in ('tenant_id','location_id'):return 'room_types.'+k
        if k=='room_type_id':return 'room_types.id'
        return 'room_types.'+direct[t]
    if t=='room_type_beds' and k=='bed_type_id':return 'room_type_bed_types.bed_type_code'
    if t in ('rate_card_themes','rate_card_configuration'):k=style.get(k,k)
    return renames.get(t,t)+'.'+k
changes=[]
for t,cs in before.items():
    for k in cs:
        if (t,k) in removed:continue
        dest=path(t,k);dt,dk=dest.split('.')
        assert valid(dt,dk),(t,k,dest)
        changes.append(dict(previous_table=t,previous_column=k,proposed_destination=dest,disposition='retain or strengthen constraint' if dest==t+'.'+k else 'merge direct FK' if t in direct else 'rename or map reference code',note='Named configuration values do not establish atomic bed counts; review mapping before M5.' if t=='room_type_beds' and k=='bed_type_id' else ''))
if not explicit:write('prior-m4-column-dispositions.csv',changes)
prior={r['table']:r for r in read(a.prior_catalog/'tables.csv')}
reverse={v:k for k,v in renames.items()}
if explicit:
    for (old_t,old_k),dest in explicit.items():
        new_t,new_k=dest.split('.')
        if old_t not in after and new_t in after and new_t not in before and old_k==new_k:
            reverse.setdefault(new_t,old_t)
new_defs={
'sys_urgency_triggers':('08 Editorial & settings','Global conversion-signal definitions, trusted metric/source contracts and safe default configuration; no live signal data.'),
'urgency_triggers':('08 Editorial & settings','Sparse tenant urgency configuration overrides, keyed to system trigger definitions.'),
'urgency_trigger_locations':('08 Editorial & settings','Sparse same-tenant property overrides of urgency configuration.'),
'instagram_posts':('08 Editorial & settings','Property-scoped curated Instagram posts and reels, captions, links, publication state and reusable preview media.'),
'sys_app_copy':('08 Editorial & settings','System-defined copy keys, labels, help text, default wording and customization scope.'),
'app_copy':('08 Editorial & settings','Sparse tenant copy overrides and tenant-specific icon or amenity associations; definition owned by sys_app_copy.'),
'app_copy_locations':('08 Editorial & settings','Property-level text or icon overrides of permitted same-tenant copy definitions.'),
'sys_app_settings':('08 Editorial & settings','System catalog of supported settings, their types, scope and defaults; no tenant overrides.'),
'sys_websafe_fonts':('04 Policies & merchandising','Global curated browser/system font fallback families; all records are system-owned.'),
'sys_schema_tables':('13 Schema governance','Global table labels and definitions generated from the canonical schema catalog.'),
'sys_schema_fields':('13 Schema governance','Global column labels, descriptions and help text generated from the canonical schema catalog.'),
'app_settings':('08 Editorial & settings','Sparse tenant overrides of system settings. Type and scope are constrained to the system definition.'),
'rate_cards':('04 Policies & merchandising','Optional one-to-one configurable presentation record for a rate; owns card copy, theme selection, overlay positions, defaults and card artwork.'),
'ref_themes':('04 Policies & merchandising','Reusable presentation theme: color, font pair, button and border references. No rate-specific overlay/default attributes.'),
'ref_geo_rules':('04 Policies & merchandising','Rate-scoped mutually exclusive geographic rule assignment, not a master lookup.'),
'ref_geo_rule_regions':('04 Policies & merchandising','Selected geographic region assignments for a rate-specific rule.'),
'reviews':('02 Accommodation & space','Property-level guest reviews with an optional same-property room type.'),
'ref_bed_types':('02 Accommodation & space','Reusable individual bed categories, independent of named sleeping configurations.'),
'ref_bed_configurations':('02 Accommodation & space','Reusable named sleeping configuration vocabulary; legacy compound descriptions preserved.'),
'room_type_bed_types':('02 Accommodation & space','Genuine room-type-to-bed-type junction; quantity counts atomic beds only.'),
'ref_colors':('04 Policies & merchandising','Tenant-owned reusable palette with validated hexadecimal values.'),
'ref_fonts':('04 Policies & merchandising','Reusable individual font definitions and CSS family references.'),
'ref_font_pairs':('04 Policies & merchandising','Reusable named typography pair linking individual fonts.'),
'ref_button_styles':('04 Policies & merchandising','Reusable button style vocabulary.'),
'ref_border_styles':('04 Policies & merchandising','Reusable border style vocabulary.'),
'ref_overlay_positions':('04 Policies & merchandising','Reusable price-overlay position vocabulary.')}
prior_cols={(r['table'],r['column']):r for r in read(a.prior_catalog/'columns.csv')}
dest_orig=collections.defaultdict(list)
for r in changes:dest_orig[r['proposed_destination']].append((r['previous_table'],r['previous_column']))
tables=[];columns=[];rels=[];indexes=[];views=[]
for t,cs in sorted(after.items()):
    domain,purpose=new_defs.get(t,(prior.get(reverse.get(t,t),{}).get('domain','Reference data'),prior.get(reverse.get(t,t),{}).get('purpose','Reusable vocabulary.')))
    groups=collections.defaultdict(list)
    ix=[]
    for r in db.execute('PRAGMA index_list('+qi(t)+')'):
        ks=tuple(x['name'] for x in db.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key']);ix.append((r,ks))
        indexes.append(dict(table=t,index=r['name'],unique=r['unique'],partial=r['partial'],key_columns=';'.join(k or '<expression>' for k in ks)))
    for r in db.execute('PRAGMA foreign_key_list('+qi(t)+')'):groups[r['id']].append(r)
    tr=[]
    for i,g in groups.items():
        g.sort(key=lambda x:x['seq']);cc=[r['from'] for r in g];pc=[r['to'] for r in g]
        optional=any(not cs[k]['notnull'] and not cs[k]['pk'] for k in cc)
        single=any(r['unique'] and not r['partial'] and None not in ks and set(ks)<=set(cc) for r,ks in ix)
        row=dict(child_table=t,fk_id=i,child_columns=';'.join(cc),parent_table=g[0]['table'],parent_columns=';'.join(pc),child_to_parent='0..1' if optional else '1',parent_to_child='0..1' if single else '0..N',on_update=g[0]['on_update'],on_delete=g[0]['on_delete'])
        rels.append(row);tr.append(row)
    tables.append(dict(table=t,domain=domain,purpose=purpose,columns=len(cs),foreign_keys=len(tr),primary_key=';'.join(x['name'] for x in sorted(cs.values(),key=lambda x:x['pk']) if x['pk']),ddl=db.execute('SELECT sql FROM sqlite_schema WHERE name=?',(t,)).fetchone()[0]))
    for k,x in cs.items():
        origins=dest_orig[t+'.'+k];prior_def=next((prior_cols[z]['definition'] for z in origins if z in prior_cols),'')
        refs=[r for r in tr if k in r['child_columns'].split(';')]
        definition=prior_def or ('Reference to '+', '.join(r['parent_table']+'('+r['parent_columns']+')' for r in refs) if refs else k.replace('_',' ').capitalize()+' for '+purpose)
        if explicit and k in ('status','working_revision_id','working_revision_updated_at','file_facts_created_at','target_scope_id','country_code'):
            definition={'status':'Lifecycle state as constrained in this table; independent of active/visibility flags.','working_revision_id':'Current draft revision belonging to this content item.','working_revision_updated_at':'Time the working revision pointer changed.','file_facts_created_at':'When optional file/delivery facts were recorded, distinct from version creation.','target_scope_id':'Generated property scope for property-scoped group placements; empty for globally unique owner IDs.','country_code':'Two-letter uppercase country code; unknown stays NULL.'}[k]
        if t.startswith(('ref_','sys_')) and k=='code':definition='Stable reusable reference code, independent of display label.'
        if k=='is_system_owned':definition='Row ownership marker: 1 identifies an application-managed seed record; 0 identifies a non-system-managed record whose authorized management follows the table scope. Only trusted seed/bootstrap operations may set or change this field.'
        if t in ('rates','rate_cards') and k=='default_card':definition='Whether this card is the default card for its rate property; independent of which theme it uses.'
        if t in ('rates','rate_cards') and k=='is_default_theme':definition='Marks this card row as the tenant-wide default-theme source; its theme_id is inherited by cards with no explicit theme.'
        if t in ('rates','rate_cards') and k=='theme_id':definition='Explicit theme for this rate card; when NULL, resolve to the tenant-wide default-theme source.'
        if t=='media_placements' and k=='rate_card_id':definition='Optional owner of additional card media; the three named artwork variants are stored directly on rate_cards.'
        if t=='ref_fonts' and k=='fallback_font_code':definition='Required approved system fallback font, default sans_serif. Resolve the display name and CSS stack from sys_websafe_fonts.'
        if t=='ref_colors' and k=='hex_value' and '[0-9A-F]'*6 in next(x['ddl'] for x in tables if x['table']==t):definition='Canonical uppercase six-digit RGB hex color with leading #. Reject lowercase, invalid digits, embedded NUL, binary data and alpha values. Normalize valid input before writing.'
        elif t=='ref_colors' and k=='hex_value':definition='Six-digit RGB hex color with leading #. Reject nonhex characters, embedded NUL and alpha values; normalize case in the write layer.'
        if t=='app_settings' and k in ('setting_key','value_type','is_global'):definition='System setting identity, value type and scope; composite FK ensures consistency with sys_app_settings.'
        if t in ('sys_app_copy','app_copy','app_copy_locations') and k=='value_type':definition='Copy field kind: text or icon. Composite foreign keys preserve the system definition type.'
        if t=='sys_app_copy' and k=='default_icon_path':definition='Bundled application fallback icon path for an icon definition; not a tenant icon ID.'
        if t=='app_copy_locations' and k=='icon_id':definition='Property-selected icon from the same tenant registry; resolve only active icons available to the property.'
        if t=='users' and k=='avatar_asset_id':definition='Optional same-tenant media asset for the user profile avatar; resolve its current version through the media registry. User avatars require private account-scoped delivery and image validation in the write layer.'
        if t=='ref_fonts' and k=='file_path':definition='Nullable stable managed upload object key: fonts/{tenant_id}/{file_id}.{ext}. The application resolves delivery and verifies tenant ownership.'
        if t=='ref_fonts' and k=='source_uri' and valid('ref_fonts','file_path'):definition='External HTTPS font URL or bundled font asset path; uploaded font object keys belong in file_path.'
        elif t=='ref_fonts' and k=='source_uri':definition='Nullable font locator: external HTTPS URL, bundled asset path or managed uploaded font object key; resolve at delivery.'
        if t=='rate_cards' and k in ('full_card_path','compact_card_path','horizontal_card_path'):definition='Canonical optional uploaded artwork object key for the '+k.removesuffix('_path').replace('_',' ')+' variant; resolve via the tenant-scoped upload storage.'
        if k.endswith('_code') and refs:definition='Stable reference code; resolve display value from '+', '.join(r['parent_table'] for r in refs)+'.'
        if t=='published_snapshots' and k=='property_scope_id':definition='Generated nullable property FK: empty legacy tenant-wide scope maps to NULL.'
        columns.append(dict(table=t,domain=domain,column=k,declared_type=x['type'],required=bool(x['notnull'] or x['pk']),default=x['dflt_value'] or '',pk_position=x['pk'],generated=bool(x['hidden']),definition=definition,references=' | '.join(r['parent_table']+'('+r['parent_columns']+')' for r in refs),previous_columns=';'.join('.'.join(z) for z in origins)))
for r in db.execute("SELECT name,sql FROM sqlite_schema WHERE type='view' ORDER BY name"):views.append(dict(view=r['name'],ddl=r['sql']))
write('tables.csv',tables);write('columns.csv',columns);write('relationships.csv',rels);write('indexes.csv',indexes);write('views.csv',views)
# Preserve complete source lineage with physical destination checks; no import.
source=read(a.prior_catalog/'source-field-dispositions.csv')
for r in source:
    dest=[]
    for target in r['proposed_target'].split(';'):
        physical,sep,suffix=target.partition(':')
        if physical:
            t,k=physical.split('.',1);new=path(t,k);dt,dk=new.split('.');assert valid(dt,dk),(target,new)
            dest.append(new+sep+suffix)
    if 'rate_cards' in after and r['collection']=='Offers' and r['source_field'] in ('full-card','compact-card','horizontal-card'):
        target='rate_cards.'+r['source_field'].replace('-','_')+'_path'
        t,k=target.split('.')
        if valid(t,k):
            dest=[target]
            r['proposed_disposition']='archive source asset; import verified file to canonical card upload path during M5'
    property_setting_keys={
        'enable-demo-engine':'enable_demo_engine',
        'production-layout':'production_layout',
        'demo-layout':'demo_layout',
        'enable-feature-section':'enable_feature_section',
        'enable-event-dates-quick-selection':'enable_event_dates_quick_selection',
    }
    if 'sys_app_settings' in after and r['collection']=='Locations' and r['source_field'] in property_setting_keys:
        key='booking.'+property_setting_keys[r['source_field']]
        if key in ('booking.production_layout','booking.demo_layout','booking.enable_feature_section') and "('booking.production_layout','booking.demo_layout') OR (is_global=1" in db.execute("SELECT sql FROM sqlite_schema WHERE name='sys_app_settings'").fetchone()[0]:
            dest=['app_settings.value:'+key]
            r['proposed_disposition']='M5: reconcile historical location values to one tenant-global override; preserve historical revisions and resolve conflicts before activation'
        else:
            dest=['app_settings_locations.value:'+key]
            r['archive_destination']=r['previous_target']
            r['proposed_disposition']='map property setting during M5; preserve historical site_settings revisions and reconcile source differences before activation'
    feature_match=re.fullmatch(r'feature-(headline|paragraph|icon)-([123])',r['source_field'])
    if 'sys_app_copy' in after and valid('sys_app_copy','value_type') and r['collection']=='Locations' and feature_match:
        kind,slot=feature_match.groups()
        key='feature_section.'+kind+'_'+slot
        dest=['app_copy_locations.'+('icon_id' if kind=='icon' else 'custom_text')+':'+key]
        if not r['archive_destination']:r['archive_destination']=r['previous_target']
        r['proposed_disposition']='M5: import verified property override; retain historical source evidence; resolve icon source into tenant icon registry' if kind=='icon' else 'M5: import verified property text override; preserve historical feature revision evidence'
    if 'instagram_posts' in after and r['collection']=='Instagrams':
        mapping={'id':'id','createdOn':'created_at','lastUpdated':'updated_at','lastPublished':'published_at','isArchived':'status','isDraft':'status','media-type':'media_type','caption':'caption','instagram-url':'instagram_url','image':'image_asset_id','image-url':'image_url','shortcode':'shortcode','instagram-username':'instagram_username','sort':'sort_order','caption-rich-text':'caption_rich_text','name':'name','slug':'slug'}
        if not r['archive_destination']:r['archive_destination']=r['previous_target']
        if r['source_field'] in mapping:
            k=mapping[r['source_field']];assert valid('instagram_posts',k)
            dest=['instagram_posts.'+k]
            r['proposed_disposition']='M5: import verified values into dedicated Instagram posts; retain historical revision/source evidence'
            if k=='image_asset_id':
                dest+=['media_assets.id','media_versions.source_url']
                r['proposed_disposition']='M5: resolve staged hosted image into reusable media asset; do not invent candidate identity'
        else:
            r['proposed_disposition']='Historical source metadata retained in source evidence; no duplicate canonical field'
    r['proposed_target']=';'.join(dest)
write('source-field-dispositions.csv',source)
# Offline browser with exact DDL and clickable inbound/outbound relationships.
h=lambda v:html.escape(str(v or ''))
def table(head,body):return '<table><thead><tr>'+''.join('<th>'+h(v)+'</th>' for v in head)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+v+'</td>' for v in row)+'</tr>' for row in body)+'</tbody></table>'
parts=[]
for t in tables:
    name=t['table'];cs=[x for x in columns if x['table']==name];rs=[r for r in rels if r['child_table']==name or r['parent_table']==name]
    parts.append('<article id="'+h(name)+'" data-search="'+h(' '.join([name,t['domain'],t['purpose']]+[x['column'] for x in cs]).lower())+'"><small>'+h(t['domain'])+'</small><h2>'+h(name)+'</h2><p>'+h(t['purpose'])+'</p>'+table(['Field','Type','Required','Meaning','Reference'],[[h(x['column']),h(x['declared_type']),h(x['required']),h(x['definition']),h(x['references'])] for x in cs])+'<h3>Relationships</h3>'+table(['Child','Columns','Parent','Columns','On delete'],[['<a href="#'+h(r['child_table'])+'">'+h(r['child_table'])+'</a>',h(r['child_columns']),'<a href="#'+h(r['parent_table'])+'">'+h(r['parent_table'])+'</a>',h(r['parent_columns']),h(r['on_delete'])] for r in rs])+'<details><summary>Exact SQL</summary><pre>'+h(t['ddl'])+'</pre></details></article>')
style='body{font:14px/1.5 system-ui;margin:0;background:#f5f6f8;color:#263236}header{background:#173438;color:white;padding:22px}main{max-width:1350px;margin:auto;padding:18px}input{padding:10px;width:min(90%,500px);font:inherit}article{background:white;border:1px solid #d8dfe2;border-radius:8px;margin:16px 0;padding:18px}table{border-collapse:collapse;width:100%;font-size:12px;overflow-wrap:anywhere}td,th{padding:7px;text-align:left;border-bottom:1px solid #dce1e5;vertical-align:top}th{background:#edf1f2}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#175e64}small{color:#596570}summary{cursor:pointer}.hidden{display:none}'
js="const s=document.querySelector('input');s.oninput=()=>document.querySelectorAll('article').forEach(x=>x.classList.toggle('hidden',!x.dataset.search.includes(s.value.toLowerCase())));document.addEventListener('click',e=>{if(e.target.closest('a[href^=\"#\"]')){s.value='';s.oninput()}})"
(a.output/'schema-review.html').write_text('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Urban Cowboy · Database schema review</title><style>'+style+'</style></head><body><header><h1>Urban Cowboy — database architecture review</h1><p>'+str(len(tables))+' tables · '+str(len(columns))+' columns · '+str(len(rels))+' foreign keys · zero triggers</p></header><main><p>Schema-only candidate; workflow hooks remain contractual. Search the catalog or follow foreign-key links.</p><input aria-label="Search tables and fields" placeholder="Search tables, fields, domains">'+''.join(parts)+'</main><script>'+js+'</script></body></html>')
print('Accounted for',len(changes),'previous columns;',len(source),'source fields;',len(tables),'tables;',len(columns),'columns;',len(rels),'foreign keys')

# Actual FK diagrams, including a full diagram and one per domain.
diagram_dir=a.output/'erd';diagram_dir.mkdir(exist_ok=True)
def diagram(name,members):
    lines=['erDiagram']
    for t in sorted(members):
        lines.append('  '+t+' {')
        for x in columns:
            if x['table']==t and (x['pk_position'] or x['references']):
                lines.append('    '+(x['declared_type'] or 'TEXT').replace(' ','_')+' '+x['column']+(' PK' if x['pk_position'] else ' FK'))
        lines.append('  }')
    for r in rels:
        if r['child_table'] in members and r['parent_table'] in members:
            lines.append('  '+r['parent_table']+' '+('||' if r['child_to_parent']=='1' else '|o')+'--'+('o|' if r['parent_to_child']=='0..1' else 'o{')+' '+r['child_table']+' : "'+r['child_columns'].replace(';',',')+'"')
    (diagram_dir/(name+'.mmd')).write_text('\n'.join(lines)+'\n')
diagram('00-all-tables',set(after))
for g in sorted({x['domain'] for x in tables}):
    members={x['table'] for x in tables if x['domain']==g}
    diagram(re.sub('[^a-z0-9]+','-',g.lower()).strip('-'),members|{r['parent_table'] for r in rels if r['child_table'] in members})
