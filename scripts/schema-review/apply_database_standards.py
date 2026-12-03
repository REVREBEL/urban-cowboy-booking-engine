#!/usr/bin/env python3
"""DB-01/02: build a trigger-free, empty standards-aligned M4 review schema.
Never modifies input, imports data, or deploys. Workflow hooks are contracts,
not implemented application behavior at this review gate.
"""
import argparse, collections, csv, json, pathlib, re, sqlite3
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path)
a=p.parse_args();assert not a.destination.exists();a.output.mkdir(parents=True,exist_ok=True)
src=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True);src.row_factory=sqlite3.Row
db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row
def qi(s):return '"'+s.replace('"','""')+'"'
def objects(c):return list(c.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name"))
def emit(xs):return '\n\n'.join('\n'.join(line.rstrip() for line in x.strip().rstrip(';').splitlines())+';' for x in xs)+'\n'
def write(name,rows):
    with (a.output/name).open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n');w.writeheader();w.writerows(rows)
def sql(s):db.executescript(s)
triggers=[r for r in objects(src) if r['type']=='trigger']
assert len(triggers)==88
db.executescript(emit(r['sql'] for r in objects(src) if r['type']!='trigger'))
# Each original trigger has an explicit replacement. Workflow rules are
# carried forward as mandatory app contracts, not purported DB constraints.
contracts={
 'registry_revision':('hook','registryRevision','Bump the tenant revision once per committed registry mutation, including dependent scope changes; same guarded atomic batch.'),
 'amenity_scope':('hook','scopeAssignments','Validate property availability for every room association, including both parent scope changes and child writes. Automatic inclusion and explicit exclusions remain distinct.'),
 'global_scope':('hook','scopeAssignments','On global transition remove location restrictions atomically; reject scoped child writes for global parent. Check all dependent records before changing scope.'),
 'editorial':('hook','editorialOwnership','Validate typed owner and same property, prevent reparenting while linked, require linked owner before publish; archive before unlink. Publish structured state and revision pointer atomically.'),
 'recurrence':('hook','eventRecurrence','Reject weekday assignments for one-time events; remove weekdays or reject before changing recurrence to one-time.'),
 'hotspot':('hook','hotspotEligibility','Validate published pin eligibility against same-scope effective room amenity and placement; reject or explicitly unpublish before parent changes, including scope and exclusions.'),
 'policy':('hook','policyScope','Validate typed policy availability for each assignment; reject availability changes or parent moves that strand assignments.'),
 'identity':('hook','immutableIdentity','Do not expose identity/owner columns as mutable fields; validate privileged maintenance operations and immutable version ownership.'),
 'components':('hook','roomComposition','Only virtual/component units may own components; reject self/cycles with recursive graph check and guard parent kind changes. Replace links explicitly.'),
 'seed':('hook','tenantProvisioning','Insert tenant and required reference vocabularies in one atomic provisioning batch; preserve existing option codes and descriptions.'),
}
def disposition(n):
    if n.startswith('registry_revision_'):return contracts['registry_revision']
    if n.startswith(('amenities_features_icon_validate','building_image_same_tenant','building_image_asset_tenant','room_type_reviews_source')):return ('constraint','compositeForeignKey','Existing tenant-aware composite FK protects child writes, parent key changes and deletes.')
    if n.startswith('bool_'):return ('constraint','booleanChecks','Boolean CHECK constraint on affected fields; NULL allowed only when original domain permits unknown.')
    if n.startswith('rate_card_theme_hex'):return ('constraint','referenceColors','Color choice is a tenant-scoped FK; hexadecimal format validated once on ref_colors.')
    if n.startswith(('locations_snapshot_','published_snapshots_location_')):return ('constraint','snapshotScope','Generated nullable property key maps empty tenant-wide sentinel to NULL; composite FK enforces property ownership and parent changes.')
    if n.startswith(('room_amenity_scope_')):return contracts['amenity_scope']
    if n.startswith(('amenity_feature_global_','amenity_feature_locations_guard','icon_global_','icon_locations_guard','user_locations_reject_global','users_global_')):return contracts['global_scope']
    if n.startswith(('editorial_','content_items_owner_scope_')):return contracts['editorial']
    if n.startswith(('event_weekdays_','events_recurrence_')):return contracts['recurrence']
    if n.startswith('hotspot_'):return contracts['hotspot']
    if n.startswith(('policies_','policy_assignments_scope','policy_availability_','rates_policy_scope','room_types_policy_scope')):return contracts['policy']
    if n.startswith(('media_assets_','media_versions_')):return contracts['identity']
    if n.startswith(('room_components_','rooms_component_kind')):return contracts['components']
    if n.startswith('trg_'):return contracts['seed']
    raise AssertionError(n)
rows=[]
for r in triggers:
    kind,owner,rule=disposition(r['name'])
    rows.append(dict(trigger=r['name'],previous_table=r['tbl_name'],disposition=kind,replacement=owner,contract=rule,previous_sql='\n'.join(x.rstrip() for x in r['sql'].splitlines())))
write('trigger-dispositions.csv',rows)
# Rename reusable concepts, keeping original identity scope.
rename={'bed_types':'ref_bed_configurations','room_classes':'ref_room_classes','review_sources':'ref_review_sources','outlet_types':'ref_outlet_types','policy_types':'ref_policy_types','policy_timeline':'ref_time_units','amenity_feature_types':'ref_amenity_feature_types','amenity_feature_categories':'ref_amenity_feature_categories','rate_geo_regions':'ref_geo_regions','match_interests':'ref_match_interests','match_feature_definitions':'ref_match_features','room_type_beds':'room_type_bed_types'}
# Old bed list contains composite named configurations, not atomic bed types.
# A separate master and genuine quantity junction are therefore required.
for old,new in rename.items():db.execute('ALTER TABLE '+qi(old)+' RENAME TO '+qi(new))
# Direct single-value FKs. Keep group/building M:N until owner resolves
# independent group merchandising; keep publication model for later review.
for t in ('room_type_group_memberships','room_type_classes','room_type_bed_configurations','room_type_bed_types'):db.execute('DROP TABLE '+qi(t))
sql("""
CREATE TABLE ref_bed_types (
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL, name TEXT NOT NULL,
 description TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,code), UNIQUE(tenant_id,name)
);
CREATE TABLE room_type_bed_types (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, bed_type_code TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0), sort_order INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,room_type_id,bed_type_code),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,bed_type_code) REFERENCES ref_bed_types(tenant_id,code)
);
CREATE TABLE ref_colors (
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL, name TEXT NOT NULL,
 hex_value TEXT NOT NULL CHECK(length(hex_value)=7 AND substr(hex_value,1,1)='#' AND substr(hex_value,2) NOT GLOB '*[^0-9A-Fa-f]*'),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,code), UNIQUE(tenant_id,name)
);
CREATE TABLE ref_fonts (
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL, name TEXT NOT NULL,
 css_family TEXT NOT NULL, source_url TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 PRIMARY KEY(tenant_id,code)
);
CREATE TABLE ref_font_pairs (
 tenant_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, primary_font_code TEXT NOT NULL, secondary_font_code TEXT NOT NULL,
 PRIMARY KEY(tenant_id,code), FOREIGN KEY(tenant_id,primary_font_code) REFERENCES ref_fonts(tenant_id,code),
 FOREIGN KEY(tenant_id,secondary_font_code) REFERENCES ref_fonts(tenant_id,code)
);
CREATE TABLE ref_button_styles (
 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE ref_border_styles (
 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE ref_overlay_positions (
 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0
);
""")
# Re-emit table DDL with new table-level FKs and native checks.
def append(s,*parts):
    columns=[x for x in parts if not x.startswith(('FOREIGN KEY','CHECK','UNIQUE','PRIMARY KEY'))]
    constraints=[x for x in parts if x not in columns]
    if columns:
        i=s.index('(');s=s[:i+1]+'\n '+',\n '.join(columns)+','+s[i+1:]
    return s.rstrip()[:-1]+',\n '+',\n '.join(constraints)+'\n)' if constraints else s
canonical=[]
for r in objects(db):
    s=r['sql'];t=r['name']
    if r['type']=='table':
        if t=='room_types':
            s=append(s,'room_type_group_id TEXT','room_class_id TEXT','bed_configuration_id TEXT',
              'FOREIGN KEY(tenant_id,location_id,room_type_group_id) REFERENCES room_type_groups(tenant_id,location_id,id)',
              'FOREIGN KEY(tenant_id,room_class_id) REFERENCES ref_room_classes(tenant_id,id)',
              'FOREIGN KEY(tenant_id,bed_configuration_id) REFERENCES ref_bed_configurations(tenant_id,id)',
              *['CHECK('+k+' IN (0,1))' for k in ('is_suite','is_room','component_room','active')])
        if t=='rooms':
            s=append(s,'bed_configuration_id TEXT','FOREIGN KEY(tenant_id,bed_configuration_id) REFERENCES ref_bed_configurations(tenant_id,id)')
        if t=='rates':s=append(s,'CHECK(member_only IN (0,1))')
        if t=='published_snapshots':
            s=append(s,"property_scope_id TEXT GENERATED ALWAYS AS (NULLIF(location_id,'')) VIRTUAL",'FOREIGN KEY(tenant_id,property_scope_id) REFERENCES locations(tenant_id,id)')
        if t=='rate_card_themes':
            # Existing text values map to stable codes during M5; do not
            # duplicate hex values or font family definitions on themes.
            s=re.sub(r'\b(button_color|text_color|accent_color|rate_font) TEXT\b',lambda m:({'rate_font':'font_pair_code'}.get(m[1],m[1]+'_code'))+' TEXT',s)
            s=re.sub(r"button_style TEXT NOT NULL DEFAULT 'Filled' CHECK \(button_style IN \('Filled','Outline'\)\)", "button_style_code TEXT NOT NULL DEFAULT 'filled' REFERENCES ref_button_styles(code)",s)
            s=re.sub(r"border_options TEXT NOT NULL DEFAULT 'None' CHECK \(border_options IN \('None','Single Solid Line','Double Solid Line'\)\)", "border_style_code TEXT NOT NULL DEFAULT 'none' REFERENCES ref_border_styles(code)",s)
            for k in ('desktop','mobile'):
                s=s.replace(k+"_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK ("+k+"_overlay_position IN ('Low','Normal','High'))",k+"_overlay_position_code TEXT NOT NULL DEFAULT 'normal' REFERENCES ref_overlay_positions(code)")
            # Custom font fields retained for review; their values are
            # distinct optional overrides, not the named font pair definition.
            s=append(s,*['FOREIGN KEY(tenant_id,'+k+'_color_code) REFERENCES ref_colors(tenant_id,code)' for k in ('button','text','accent')],'FOREIGN KEY(tenant_id,font_pair_code) REFERENCES ref_font_pairs(tenant_id,code)')
        if t=='rate_card_configuration':
            for k in ('desktop','mobile'):s=s.replace(k+'_overlay_position TEXT',k+'_overlay_position_code TEXT REFERENCES ref_overlay_positions(code)')
    if r['type']=='index' and r['tbl_name'] in ('rate_card_themes','rate_card_configuration'):
        replacements={'button_color':'button_color_code','text_color':'text_color_code','accent_color':'accent_color_code','rate_font':'font_pair_code','button_style':'button_style_code','border_options':'border_style_code','desktop_overlay_position':'desktop_overlay_position_code','mobile_overlay_position':'mobile_overlay_position_code'}
        for k,v in replacements.items():s=re.sub(r'\b'+k+r'\b',v,s)
    canonical.append(s)
# Rebuilding schema permits column/constraint ordering without ALTER limitations.
target=sqlite3.connect(':memory:');target.row_factory=sqlite3.Row
target.executescript(emit(canonical))
# Read-only invariant views give maintenance/import and future application
# hooks reusable audit predicates. Views do not automatically reject writes.
target.executescript("""
CREATE VIEW global_scope_violations AS
 SELECT l.tenant_id,'amenity' AS entity_type,l.amenity_feature_id AS entity_id,l.location_id FROM amenity_feature_locations l JOIN amenities_features a ON a.tenant_id=l.tenant_id AND a.id=l.amenity_feature_id WHERE a.is_global=1
 UNION ALL SELECT l.tenant_id,'icon',l.icon_id,l.location_id FROM icon_locations l JOIN icons i ON i.tenant_id=l.tenant_id AND i.id=l.icon_id WHERE i.is_global=1
 UNION ALL SELECT l.tenant_id,'user',l.user_id,l.location_id FROM user_locations l JOIN users u ON u.tenant_id=l.tenant_id AND u.id=l.user_id WHERE u.is_global=1;
CREATE VIEW room_amenity_scope_violations AS
 SELECT r.tenant_id,r.room_type_id,r.amenity_id FROM room_type_amenities r JOIN room_types t ON t.tenant_id=r.tenant_id AND t.id=r.room_type_id
 JOIN amenities_features a ON a.tenant_id=r.tenant_id AND a.id=r.amenity_id
 WHERE a.is_global=0 AND NOT EXISTS(SELECT 1 FROM amenity_feature_locations l WHERE l.tenant_id=r.tenant_id AND l.amenity_feature_id=r.amenity_id AND l.location_id=t.location_id AND l.enabled=1);
CREATE VIEW event_recurrence_violations AS
 SELECT w.tenant_id,w.event_id,w.weekday FROM event_recurrence_weekdays w JOIN events e ON e.tenant_id=w.tenant_id AND e.id=w.event_id WHERE e.recurrence_type='one_time';
CREATE VIEW published_hotspot_violations AS
 SELECT h.tenant_id,h.id FROM photo_hotspot_mappings h WHERE h.status='published' AND NOT EXISTS(
 SELECT 1 FROM media_placements p JOIN room_type_amenities r ON r.tenant_id=p.tenant_id AND r.room_type_id=p.room_type_id
 WHERE p.tenant_id=h.tenant_id AND p.id=h.placement_id AND p.media_asset_id=h.media_asset_id AND p.excluded=0 AND r.amenity_id=h.amenity_id AND r.excluded=0);
CREATE VIEW room_component_violations AS
 WITH RECURSIVE paths(tenant_id,location_id,root_id,child_id) AS (
 SELECT tenant_id,location_id,room_id,component_room_id FROM room_components
 UNION SELECT p.tenant_id,p.location_id,p.root_id,r.component_room_id FROM paths p JOIN room_components r ON r.tenant_id=p.tenant_id AND r.location_id=p.location_id AND r.room_id=p.child_id
 )
 SELECT tenant_id,location_id,root_id AS room_id,'cycle' AS reason FROM paths WHERE root_id=child_id
 UNION SELECT c.tenant_id,c.location_id,c.room_id,'physical_parent' FROM room_components c JOIN rooms r ON r.tenant_id=c.tenant_id AND r.location_id=c.location_id AND r.id=c.room_id WHERE r.inventory_kind<>'component-room';
CREATE VIEW policy_definition_scope_violations AS
 SELECT l.tenant_id,l.policy_id,l.location_id FROM policy_availability_locations l JOIN policies p ON p.tenant_id=l.tenant_id AND p.id=l.policy_id WHERE p.availability_scope<>'location';
CREATE VIEW editorial_owner_violations AS
 SELECT i.tenant_id,i.id AS content_item_id,'published_without_owner' AS reason FROM content_items i WHERE i.status='published' AND i.kind IN ('location','building','room_type','room_type_group','amenity','policy_definition','activity','rate','extra','outlet','event','upgrade','icon','rate_theme','setting','copy') AND NOT EXISTS(SELECT 1 FROM editorial_entity_links l WHERE l.tenant_id=i.tenant_id AND l.content_item_id=i.id AND l.kind=i.kind)
 UNION ALL SELECT i.tenant_id,i.id,'owner_scope_mismatch' FROM content_items i JOIN editorial_entity_links l ON l.tenant_id=i.tenant_id AND l.content_item_id=i.id
 WHERE i.location_id IS NOT (CASE l.kind WHEN 'location' THEN l.location_id WHEN 'room_type_group' THEN l.group_location_id
 WHEN 'building' THEN (SELECT location_id FROM buildings WHERE tenant_id=l.tenant_id AND id=l.building_id)
 WHEN 'room_type' THEN (SELECT location_id FROM room_types WHERE tenant_id=l.tenant_id AND id=l.room_type_id)
 WHEN 'rate' THEN (SELECT location_id FROM rates WHERE tenant_id=l.tenant_id AND id=l.rate_id)
 WHEN 'outlet' THEN (SELECT location_id FROM outlets WHERE tenant_id=l.tenant_id AND id=l.outlet_id)
 WHEN 'event' THEN (SELECT location_id FROM events WHERE tenant_id=l.tenant_id AND id=l.event_id)
 WHEN 'upgrade' THEN (SELECT location_id FROM upgrades WHERE tenant_id=l.tenant_id AND id=l.upgrade_id) ELSE NULL END);
""")
# New FK path indexes; old indexes continue to follow renamed tables.
for t, in target.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
    covered=[tuple(x['name'] for x in target.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key']) for r in target.execute('PRAGMA index_list('+qi(t)+')') if not r['partial']]
    g=collections.defaultdict(list)
    for r in target.execute('PRAGMA foreign_key_list('+qi(t)+')'):g[r['id']].append(r)
    for v in g.values():
        k=tuple(x['from'] for x in sorted(v,key=lambda r:r['seq']))
        if any(c[:len(k)]==k for c in covered):continue
        target.execute('CREATE INDEX '+qi('ix_std_'+t+'_'+'_'.join(k))+' ON '+qi(t)+'('+','.join(map(qi,k))+')');covered.append(k)
target.commit();target.execute('PRAGMA foreign_keys=ON')
assert not target.execute('PRAGMA foreign_key_check').fetchall()
assert target.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
assert target.execute("SELECT count(*) FROM sqlite_schema WHERE type='trigger'").fetchone()[0]==0
for t, in target.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
    cs=[r['name'] for r in target.execute('PRAGMA table_xinfo('+qi(t)+')') if not r['hidden']]
    target.execute('EXPLAIN INSERT INTO '+qi(t)+' DEFAULT VALUES')
    target.execute('EXPLAIN UPDATE '+qi(t)+' SET '+','.join(qi(k)+'='+qi(k) for k in cs)+' WHERE 0')
    target.execute('EXPLAIN DELETE FROM '+qi(t)+' WHERE 0')
for v, in target.execute("SELECT name FROM sqlite_schema WHERE type='view'"):target.execute('SELECT * FROM '+qi(v)+' LIMIT 0')
(a.output/'target-schema.sql').write_text('-- M4 DB-01/02 standards-aligned proposal; no operational triggers or data.\n'+emit(r['sql'] for r in objects(target)))
dst=sqlite3.connect(a.destination);target.backup(dst);dst.close()
dispositions=[dict(previous_table=k,proposed_table=v,decision='rename reusable vocabulary' if v.startswith('ref_') else 'rename true junction',note='Legacy named sleeping configurations are not individual bed categories.' if k=='bed_types' else 'Preserve scope and references.') for k,v in rename.items()]
for t,c in [('room_type_group_memberships','room_type_group_id'),('room_type_classes','room_class_id'),('room_type_bed_configurations','bed_configuration_id')]:
    dispositions.append(dict(previous_table=t,proposed_table='room_types.'+c,decision='direct FK',note='Single-valued relationship; retain nullable unknown until reviewed/imported.'))
for t in ('ref_bed_types','ref_colors','ref_fonts','ref_font_pairs','ref_button_styles','ref_border_styles','ref_overlay_positions'):
    dispositions.append(dict(previous_table='',proposed_table=t,decision='add reusable vocabulary',note='Seed values and ownership confirmed in M5; no invented source data.'))
write('reference-dispositions.csv',dispositions)
stats={r[0]:r[1] for r in target.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type')};stats['trigger']=0
stats['columns']=sum(len(target.execute('PRAGMA table_xinfo('+qi(t)+')').fetchall()) for t, in target.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall())
stats['foreign_keys']=sum(len({r['id'] for r in target.execute('PRAGMA foreign_key_list('+qi(t)+')')}) for t, in target.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall())
stats['trigger_dispositions']=dict(collections.Counter(r['disposition'] for r in rows));stats['hook_families']=sorted({r['replacement'] for r in rows if r['disposition']=='hook'})
(a.output/'summary.json').write_text(json.dumps(stats,indent=2)+'\n');print(json.dumps(stats,indent=2))
