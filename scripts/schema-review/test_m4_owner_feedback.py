#!/usr/bin/env python3
"""Synthetic tests of owner feedback. No production data or application writes."""
import argparse, pathlib, sqlite3, json, collections
p=argparse.ArgumentParser();p.add_argument('schema',type=pathlib.Path);p.add_argument('report',type=pathlib.Path);a=p.parse_args()
c=sqlite3.connect(':memory:');c.executescript(a.schema.read_text());c.execute('PRAGMA foreign_keys=ON')
tests=[]
def run(s,v=()):return c.execute(s,v)
def good(label,s,v=()):
    run(s,v);tests.append(dict(test=label,result='pass'))
def bad(label,s,v=()):
    try:run(s,v)
    except sqlite3.IntegrityError as e:tests.append(dict(test=label,result='pass',rejection=str(e)))
    else:raise AssertionError(label)
def eq(label,s,v,expected):
    assert run(s,v).fetchall()==expected,(label,run(s,v).fetchall(),expected)
    tests.append(dict(test=label,result='pass'))
for t in ('a','b'):
    run('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
    for n in ('1','2'):
        l=t+n
        run('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(l,t,n,n,'America/New_York'))
        run('INSERT INTO room_types(id,tenant_id,location_id,mews_room_category_id,name) VALUES(?,?,?,?,?)',(l+'r',t,l,l+'m','Room'))
    run('INSERT INTO ref_review_sources(tenant_id,code,name,sort_order) VALUES(?,?,?,?)',(t,'direct','Direct',0))
    run('INSERT INTO ref_match_features(tenant_id,code,name,evaluation_mode) VALUES(?,?,?,?)',(t,'new_feature','New feature','curated'))
    run('INSERT INTO guest_sessions(id,tenant_id,location_id,anonymous_id,expires_at) VALUES(?,?,?,?,?)',(t+'session',t,t+'1','anon','2099-01-01'))
    run('INSERT INTO guest_sessions(id,tenant_id,location_id,anonymous_id,expires_at) VALUES(?,?,?,?,?)',(t+'session2',t,t+'1','anon2','2099-01-01'))
    run('INSERT INTO booking_carts(id,tenant_id,location_id,session_id,last_seen_at,expires_at) VALUES(?,?,?,?,?,?)',(t+'cart',t,t+'1',t+'session','2026-12-02','2099-01-01'))
for t in ('filled','outline'):run('INSERT INTO ref_button_styles(code,name) VALUES(?,?)',(t,t))
run("INSERT INTO ref_border_styles(code,name) VALUES('none','None')")
for pos in ('low','normal','high'):run('INSERT INTO ref_overlay_positions(code,name) VALUES(?,?)',(pos,pos.title()))
for t in ('a','b'):
    run('INSERT INTO rates(id,tenant_id,location_id,name) VALUES(?,?,?,?)',(t+'rate',t,t+'1','Rate'))
    run('INSERT INTO ref_fonts(tenant_id,code,name,css_family) VALUES(?,?,?,?)',(t,'font','Font','serif'))
    run('INSERT INTO ref_font_pairs(tenant_id,code,name,primary_font_code,secondary_font_code) VALUES(?,?,?,?,?)',(t,'pair','Pair','font','font'))
    run('INSERT INTO ref_themes(code,tenant_id,name,font_pair_code) VALUES(?,?,?,?)',(t+'theme',t,'Theme','pair'))
    if t=='a':run('INSERT INTO ref_themes(code,tenant_id,name,font_pair_code) VALUES(?,?,?,?)',('atheme2',t,'Alternate theme','pair'))
eq('Tenant-scoped theme composite primary key','SELECT name FROM pragma_table_xinfo(\'ref_themes\') WHERE pk>0 ORDER BY pk',(),[('tenant_id',),('code',)])
good('Theme shared by rate','UPDATE rates SET theme_id=? WHERE id=?',('atheme','arate'))
bad('Cross-tenant theme FK','UPDATE rates SET theme_id=? WHERE id=?',('btheme','arate'))
eq('Overlay and theme defaults on rate','SELECT desktop_overlay_position_code,mobile_overlay_position_code,is_default_theme FROM rates WHERE id=?',('arate',),[('normal','normal',0)])
good('Rate-level overlay choice','UPDATE rates SET desktop_overlay_position_code=?,mobile_overlay_position_code=?,is_default_theme=1 WHERE id=?',('high','low','arate'))
bad('Default theme must have a selected theme','UPDATE rates SET theme_id=NULL,is_default_theme=1 WHERE id=?',('arate',))
bad('Only one tenant default theme','INSERT INTO rates(id,tenant_id,location_id,name,theme_id,is_default_theme) VALUES(?,?,?,?,?,1)',('asecond-default','a','a1','Second default','atheme'))
good('Default card can omit an explicit theme','INSERT INTO rates(id,tenant_id,location_id,name,default_card) VALUES(?,?,?,?,1)',('adefault-card','a','a1','Default card'))
eq('Missing card theme inherits tenant default theme','SELECT COALESCE(card.theme_id,default_theme.theme_id) FROM rates AS card LEFT JOIN rates AS default_theme ON default_theme.tenant_id=card.tenant_id AND default_theme.is_default_theme=1 WHERE card.id=?',('adefault-card',),[('atheme',)])
good('Explicit card theme overrides tenant default','UPDATE rates SET theme_id=? WHERE id=?',('atheme2','adefault-card'))
eq('Explicit card theme takes precedence','SELECT COALESCE(card.theme_id,default_theme.theme_id) FROM rates AS card LEFT JOIN rates AS default_theme ON default_theme.tenant_id=card.tenant_id AND default_theme.is_default_theme=1 WHERE card.id=?',('adefault-card',),[('atheme2',)])
bad('Unknown overlay option','UPDATE rates SET desktop_overlay_position_code=? WHERE id=?',('middle','arate'))
bad('Default theme Boolean','UPDATE rates SET is_default_theme=3 WHERE id=?',('arate',))
eq('No publication provenance remains on locations','SELECT count(*) FROM pragma_table_xinfo(\'locations\') WHERE name IN (\'publication_state_source\',\'publication_source_snapshot_date\',\'publication_updated_at\')',(),[(0,)])
eq('No publication provenance remains on room_types','SELECT count(*) FROM pragma_table_xinfo(\'room_types\') WHERE name IN (\'publication_state_source\',\'publication_source_snapshot_date\',\'publication_updated_at\')',(),[(0,)])
eq('No legacy flat font fields or rate overlay fields on ref_themes','SELECT count(*) FROM pragma_table_xinfo(\'ref_themes\') WHERE name IN (\'font_family_name\',\'font_family_css_value\',\'upload_font_family\',\'fallback_font_names\',\'fallback_font_css_value\',\'upload_fallback_font\',\'desktop_overlay_position_code\',\'mobile_overlay_position_code\',\'is_default_theme\')',(),[(0,)])
good('Property review does not require room type','INSERT INTO reviews(id,tenant_id,location_id,review,review_source) VALUES(?,?,?,?,?)',('review','a','a1','Lovely','direct'))
good('Room-specific review optional association','UPDATE reviews SET room_type_id=? WHERE id=?',('a1r','review'))
bad('Review cannot reference another property room','UPDATE reviews SET room_type_id=? WHERE id=?',('a2r','review'))
bad('Review cannot reference another tenant room','UPDATE reviews SET room_type_id=? WHERE id=?',('b1r','review'))
good('Review can revert to general property review','UPDATE reviews SET room_type_id=NULL WHERE id=?',('review',))
eq('Review defaults draft','SELECT status FROM reviews WHERE id=?',('review',),[('draft',)])
bad('Review status required','UPDATE reviews SET status=NULL WHERE id=?',('review',))
good('Building default status','INSERT INTO buildings(id,tenant_id,location_id,name) VALUES(?,?,?,?)',('building','a','a1','Building'))
good('Outlet default status','INSERT INTO outlets(id,tenant_id,location_id,name) VALUES(?,?,?,?)',('outlet','a','a1','Outlet'))
eq('Building draft','SELECT status FROM buildings WHERE id=?',('building',),[('draft',)])
eq('Outlet draft','SELECT status FROM outlets WHERE id=?',('outlet',),[('draft',)])
bad('Building status required','UPDATE buildings SET status=NULL WHERE id=?',('building',))
bad('Outlet status required','UPDATE outlets SET status=NULL WHERE id=?',('outlet',))
# The existing profile fields are required by the schema; use the actual defaults where available.
profile_cols={r[1]:r for r in run('PRAGMA table_xinfo(room_match_profiles)')}
vals={'tenant_id':'a','room_type_id':'a1r','profile_key':'fixture','dog_policy':'unknown','age_policy':'none'}
for k,r in profile_cols.items():
    if r[3] and r[4] is None and k not in vals:vals[k]='fixture' if r[2]=='TEXT' else 0
run('INSERT INTO room_match_profiles('+','.join(vals)+') VALUES('+','.join('?' for _ in vals)+')',tuple(vals.values()))
good('New lookup feature accepted without DDL rebuild','INSERT INTO room_match_features(tenant_id,room_type_id,feature_key,verified) VALUES(?,?,?,?)',('a','a1r','new_feature',1))
bad('Feature must exist in reference table','INSERT INTO room_match_features(tenant_id,room_type_id,feature_key,verified) VALUES(?,?,?,?)',('a','a1r','missing',1))
good('New region accepted without DDL rebuild','INSERT INTO ref_geo_regions(code,name,sort_order) VALUES(?,?,?)',('oceania','Oceania',10))
good('Selected geography rule','INSERT INTO ref_geo_rules(tenant_id,rate_id,mode) VALUES(?,?,?)',('a','arate','international_selected'))
good('Selected region references master','INSERT INTO ref_geo_rule_regions(tenant_id,rate_id,region_id) VALUES(?,?,?)',('a','arate','oceania'))
bad('Unknown geography reference','INSERT INTO ref_geo_rule_regions(tenant_id,rate_id,region_id) VALUES(?,?,?)',('a','arate','missing'))
bad('Mode cannot conflict with selected regions','UPDATE ref_geo_rules SET mode=? WHERE rate_id=?',('international_all','arate'))
for t in ('a','b'):
    run('INSERT INTO analytics_events(id,tenant_id,location_id,session_id,cart_id,event_type,occurred_at,expires_at) VALUES(?,?,?,?,?,?,?,?)',(t+'event',t,t+'1',t+'session',t+'cart','step','2026-12-02','2099-01-01'))
bad('Same-property analytics cart must match session','INSERT INTO analytics_events(id,tenant_id,location_id,session_id,cart_id,event_type,occurred_at,expires_at) VALUES(?,?,?,?,?,?,?,?)',('bad','a','a1','asession2','acart','step','2026-12-02','2099-01-01'))
good('Cart retention deletion','DELETE FROM booking_carts WHERE id=?',('acart',))
eq('Cart event cascades','SELECT id FROM analytics_events WHERE id=?',('aevent',),[])
good('Session retention deletion','DELETE FROM guest_sessions WHERE id=?',('bsession',))
eq('Session cascades cart and analytics event','SELECT id FROM booking_carts WHERE id=? UNION ALL SELECT id FROM analytics_events WHERE id=?',('bcart','bevent'),[])
good('Global content slug','INSERT INTO content_items(id,tenant_id,kind,slug) VALUES(?,?,?,?)',('global','a','instagram','same'))
bad('Duplicate global content slug rejected','INSERT INTO content_items(id,tenant_id,kind,slug) VALUES(?,?,?,?)',('duplicate','a','instagram','same'))
good('Same slug in another tenant','INSERT INTO content_items(id,tenant_id,kind,slug) VALUES(?,?,?,?)',('other','b','instagram','same'))
good('Same slug in a property','INSERT INTO content_items(id,tenant_id,location_id,kind,slug) VALUES(?,?,?,?,?)',('local','a','a1','instagram','same'))
eq('Tenant-first amenity PK','SELECT name FROM pragma_table_xinfo(\'room_type_amenities\') WHERE pk>0 ORDER BY pk',(),[('tenant_id',),('room_type_id',),('amenity_id',)])
for t in ('media_placements','editorial_entity_links'):
    cols={r[1]:r for r in run('PRAGMA table_xinfo('+t+')')};groups=collections.defaultdict(list)
    for r in run('PRAGMA foreign_key_list('+t+')'):groups[r[0]].append(r)
    for g in groups.values():
        keys=[x[3] for x in sorted(g,key=lambda x:x[1])]
        if not any(not cols[k][3] for k in keys):continue
        matches=[]
        for ix in run('PRAGMA index_list('+t+')'):
            ik=[x[2] for x in run('PRAGMA index_xinfo("'+ix[1]+'")') if x[5]]
            if ik[:len(keys)]==keys:matches.append(ix)
        assert matches and all(ix[4] for ix in matches),(t,keys,matches)
    tests.append(dict(test=t+' nullable owner FK indexes are partial only',result='pass'))
for t, in run("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'ref_%' AND name NOT IN ('ref_geo_rules','ref_geo_rule_regions')"):
    assert any(r[1]=='code' and r[5] for r in run('PRAGMA table_xinfo('+t+')')),t
tests.append(dict(test='Every master reference vocabulary uses code',result='pass'))
master_refs=[t for t, in run("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'ref_%' AND name NOT IN ('ref_geo_rules','ref_geo_rule_regions')")]
for t in master_refs:
    flag={r[1]:r for r in run('PRAGMA table_xinfo('+t+')')}.get('is_system_owned')
    assert flag and flag[2].upper()=='INTEGER' and flag[3]==1 and str(flag[4]).strip("()'")== '0',t
    ddl=run('SELECT sql FROM sqlite_schema WHERE name=?',(t,)).fetchone()[0]
    assert 'CHECK (is_system_owned IN (0,1))' in ddl or 'CHECK (is_system_owned IN (0, 1))' in ddl,t
assert len(master_refs)==19,master_refs
assert not any('is_system_owned' in [r[1] for r in run('PRAGMA table_xinfo('+t+')')] for t in ('ref_geo_rules','ref_geo_rule_regions'))
tests.append(dict(test='All 19 master reference tables have constrained system ownership; assignment exceptions excluded',result='pass'))
eq('Required timestamp default','SELECT count(*) FROM pragma_table_xinfo(\'reviews\') WHERE name=\'updated_at\' AND "notnull"=1 AND dflt_value IS NOT NULL',(),[(1,)])
bad('Updated timestamp required','UPDATE reviews SET updated_at=NULL WHERE id=?',('review',))
assert run('PRAGMA integrity_check').fetchone()[0]=='ok'
assert not run('PRAGMA foreign_key_check').fetchall()
assert not run("SELECT 1 FROM sqlite_schema WHERE type='trigger'").fetchone()
report=dict(tests=len(tests),passed=len(tests),integrity_check='pass',foreign_key_check='pass',triggers=0,fixture_data='synthetic',results=tests)
a.report.write_text(json.dumps(report,indent=2)+'\n');print(len(tests),'owner feedback checks passed')
