#!/usr/bin/env python3
"""Validate the owner-directed optional rate card, presentation gate and media ownership."""
import argparse
import json
import pathlib
import sqlite3

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('schema',type=pathlib.Path)
p.add_argument('report',type=pathlib.Path)
a=p.parse_args()
db=sqlite3.connect(':memory:')
db.executescript(a.schema.read_text())
db.execute('PRAGMA foreign_keys=ON')
checks=[]
def run(sql,params=()):
    return db.execute(sql,params)
def eq(name,sql,expected,params=()):
    actual=run(sql,params).fetchall()
    assert actual==expected,(name,actual,expected)
    checks.append({'test':name,'result':'pass'})
def reject(name,sql,params=()):
    try:
        run(sql,params)
    except sqlite3.IntegrityError:
        checks.append({'test':name,'result':'pass'})
    else:
        raise AssertionError(name)

fields={'eyebrow','headline','description','cta_label','theme_id','desktop_overlay_position_code','mobile_overlay_position_code','is_default_theme','default_card'}
assert fields.isdisjoint({r[1] for r in run('PRAGMA table_xinfo(rates)')})
assert fields<={r[1] for r in run('PRAGMA table_xinfo(rate_cards)')}
checks.append({'test':'All nine presentation fields belong exclusively to rate_cards','result':'pass'})
for pos in ('low','normal','high'):
    run('INSERT INTO ref_overlay_positions(code,name) VALUES(?,?)',(pos,pos))
run("INSERT INTO ref_button_styles(code,name) VALUES('filled','Filled')")
run("INSERT INTO ref_border_styles(code,name) VALUES('none','None')")
for t in ('a','b'):
    run('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)',(t,t,t))
    run('INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)',(t+'loc',t,t,t,'America/New_York'))
    run('INSERT INTO ref_themes(tenant_id,code,name) VALUES(?,?,?)',(t,t+'theme','Theme'))
    run('INSERT INTO rates(id,tenant_id,location_id,name) VALUES(?,?,?,?)',(t+'rate',t,t+'loc','Rate'))
eq('Rates exist independently without cards','SELECT COUNT(*) FROM rates',[(2,)])
eq('No card required on rate insertion','SELECT COUNT(*) FROM rate_cards',[(0,)])
run("INSERT INTO rate_cards(tenant_id,rate_id,theme_id,is_default_theme,headline) VALUES('a','arate','atheme',1,'Card headline')")
eq('Overlay defaults and independent default-card flag','SELECT desktop_overlay_position_code,mobile_overlay_position_code,default_card FROM rate_cards',[('normal','normal',None)])
reject('Only one card per rate',"INSERT INTO rate_cards(tenant_id,rate_id) VALUES('a','arate')")
reject('Card cannot reference another tenant rate',"INSERT INTO rate_cards(tenant_id,rate_id) VALUES('a','brate')")
reject('Unknown rate rejected',"INSERT INTO rate_cards(tenant_id,rate_id) VALUES('a','missing')")
reject('Cross-tenant theme rejected',"UPDATE rate_cards SET theme_id='btheme' WHERE rate_id='arate'")
reject('Invalid overlay rejected',"UPDATE rate_cards SET desktop_overlay_position_code='unknown' WHERE rate_id='arate'")
reject('Invalid default-card Boolean rejected',"UPDATE rate_cards SET default_card=2 WHERE rate_id='arate'")
reject('Default theme requires an explicit theme',"UPDATE rate_cards SET theme_id=NULL WHERE rate_id='arate'")
run("INSERT INTO rates(id,tenant_id,location_id,name) VALUES('a2','a','aloc','Second')")
run("INSERT INTO rate_cards(tenant_id,rate_id,default_card) VALUES('a','a2',1)")
reject('One tenant-wide default theme',"UPDATE rate_cards SET theme_id='atheme',is_default_theme=1 WHERE rate_id='a2'")
run("INSERT INTO rate_cards(tenant_id,rate_id,theme_id,is_default_theme) VALUES('b','brate','btheme',1)")
eq('Missing setting gates all cards','SELECT COUNT(*) FROM configurable_rate_cards',[(0,)])
run("INSERT INTO app_settings(id,tenant_id,setting_key,portal_name,value_type,default_value) VALUES('setting','a','booking.configurable_rate_cards','Rate Cards','boolean','false')")
eq('False setting gates all cards','SELECT COUNT(*) FROM configurable_rate_cards',[(0,)])
run("UPDATE app_settings SET value='true' WHERE id='setting'")
eq('Enabled setting exposes only its tenant cards and resolves fallback','SELECT rate_id,effective_theme_id,location_id FROM configurable_rate_cards ORDER BY rate_id',[('a2','atheme','aloc'),('arate','atheme','aloc')])
run("INSERT INTO ref_themes(tenant_id,code,name) VALUES('a','alternate','Alternate')")
run("UPDATE rate_cards SET theme_id='alternate' WHERE rate_id='a2'")
eq('Explicit card theme overrides fallback','SELECT effective_theme_id FROM configurable_rate_cards WHERE rate_id=\'a2\'',[('alternate',)])
run("UPDATE app_settings SET enabled=0 WHERE id='setting'")
eq('Disabled registry entry gates cards even with true value','SELECT COUNT(*) FROM configurable_rate_cards',[(0,)])
eq('Disabling does not delete configured cards','SELECT COUNT(*) FROM rate_cards',[(3,)])
run("UPDATE app_settings SET enabled=1,value=NULL,default_value='true' WHERE id='setting'")
eq('True setting default is honored','SELECT COUNT(*) FROM configurable_rate_cards',[(2,)])
eq('Card artwork paths default to NULL','SELECT full_card_path,compact_card_path,horizontal_card_path FROM rate_cards WHERE rate_id=?',[(None,None,None)],('arate',))
run("UPDATE rate_cards SET full_card_path='rate-cards/a/arate/full/asset.webp',compact_card_path='rate-cards/a/arate/compact/asset.webp',horizontal_card_path='rate-cards/a/arate/horizontal/asset.webp' WHERE rate_id='arate'")
eq('All three artwork variants persist independently','SELECT full_card_path,compact_card_path,horizontal_card_path FROM configurable_rate_cards WHERE rate_id=?',[('rate-cards/a/arate/full/asset.webp','rate-cards/a/arate/compact/asset.webp','rate-cards/a/arate/horizontal/asset.webp')],('arate',))
reject('Empty artwork path rejected',"UPDATE rate_cards SET full_card_path=' ' WHERE rate_id='arate'")
run("INSERT INTO media_assets(id,tenant_id,kind) VALUES('asset','a','image')")
reject('Named card artwork cannot be duplicated as a media placement',"INSERT INTO media_placements(id,tenant_id,media_asset_id,rate_card_id,placement_type) VALUES('duplicate','a','asset','arate','full-card')")

run("INSERT INTO media_placements(id,tenant_id,media_asset_id,rate_card_id,placement_type) VALUES('art','a','asset','arate','desktop')")
eq('Additional artwork points to card, not rate','SELECT target_table,target_id FROM media_placements WHERE id=\'art\'',[('rate_cards','arate')])
reject('Cross-tenant card artwork rejected',"INSERT INTO media_placements(id,tenant_id,media_asset_id,rate_card_id,placement_type) VALUES('bad','a','asset','brate','desktop')")
reject('Card with artwork cannot be deleted without clearing its placement',"DELETE FROM rate_cards WHERE rate_id='arate'")
run("DELETE FROM media_placements WHERE id='art'")
run("DELETE FROM rate_cards WHERE rate_id='arate'")
eq('Deleting card does not delete parent rate','SELECT COUNT(*) FROM rates WHERE id=\'arate\'',[(1,)])
run("DELETE FROM rates WHERE id='a2'")
eq('Deleting unreferenced rate cascades to its card','SELECT COUNT(*) FROM rate_cards WHERE rate_id=\'a2\'',[(0,)])
eq('Font source field can retain URLs and storage paths','SELECT COUNT(*) FROM pragma_table_xinfo(\'ref_fonts\') WHERE name=\'source_uri\' AND type=\'TEXT\'',[(1,)])
run("INSERT INTO ref_fonts(tenant_id,code,name,css_family,source_uri) VALUES('a','uploaded','Uploaded','Custom','fonts/a/custom.woff2')")
run("INSERT INTO ref_fonts(tenant_id,code,name,css_family,source_uri) VALUES('a','remote','Remote','Remote','https://example.com/font.woff2')")
eq('Both source formats accepted','SELECT source_uri FROM ref_fonts ORDER BY code',[('https://example.com/font.woff2',),('fonts/a/custom.woff2',)])
eq('SQLite integrity','PRAGMA integrity_check',[('ok',)])
eq('Foreign-key integrity','PRAGMA foreign_key_check',[])
eq('Zero triggers',"SELECT COUNT(*) FROM sqlite_schema WHERE type='trigger'",[(0,)])
a.report.write_text(json.dumps({'tests':len(checks),'passed':len(checks),'results':checks},indent=2)+'\n')
print(len(checks),'rate-card split checks passed')
