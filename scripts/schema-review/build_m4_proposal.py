#!/usr/bin/env python3
"""Build an EMPTY review-only target from the M3 schema. Never deploy or import.
Usage: build_m4_proposal.py M3.sqlite OUTPUT.sqlite OUTPUT_DIRECTORY
"""
import argparse, collections, csv, json, pathlib, re, sqlite3
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('output',type=pathlib.Path)
a=p.parse_args();assert not a.destination.exists();assert a.source.resolve()!=a.destination.resolve();a.output.mkdir(parents=True,exist_ok=True)
src=sqlite3.connect(a.source.resolve().as_uri()+'?mode=ro',uri=True)
src.row_factory=sqlite3.Row
db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row
def qi(s):return '"'+s.replace('"','""')+'"'
def objects(c):return list(c.execute("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name"))
def script(c):return '\n\n'.join(r['sql'].strip().rstrip(';')+';' for r in objects(c))+'\n'
db.executescript(script(src))
def sql(s):db.executescript(s)
def drop(t):db.execute('DROP TABLE '+qi(t))
def alter(t,s):db.execute('ALTER TABLE '+qi(t)+' '+s)
def trigger_drop(pred):
    for r in db.execute("SELECT name,tbl_name,sql FROM sqlite_schema WHERE type='trigger'").fetchall():
        if pred(r):db.execute('DROP TRIGGER '+qi(r['name']))
def unique(t,keys):
    for r in db.execute('PRAGMA index_list('+qi(t)+')'):
        if r['unique'] and not r['partial'] and tuple(x['name'] for x in db.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key'])==keys:return
    db.execute('CREATE UNIQUE INDEX '+qi('uq_'+t+'_'+'_'.join(keys))+' ON '+qi(t)+'('+','.join(map(qi,keys))+')')
# This is a schema-only proposal. Source data, historical revisions and claims
# remain in the M3 review snapshot. M5 will reconcile approved destinations.
archival={'media_source_references','photo_hotspot_import_queue','media_alias_conflicts','room_type_source_metadata','parity_reports','content_provenance'}
trigger_drop(lambda r:'media_alias_conflicts' in r['sql'])
for t in archival:drop(t)
# Simplify the media placement / icon / source-specific duplication.
trigger_drop(lambda r:'icon_links' in r['sql'] or 'linked_ids' in r['sql'] or 'amenity_registry_revisions' in r['sql'] or 'amenity_registry_assertions' in r['sql'])
for t in ('icon_links','amenity_registry_assertions','amenity_registry_revisions','media_placement_flags'):drop(t)
alter('icons','DROP COLUMN linked_ids')
alter('media_placements','ADD COLUMN excluded INTEGER NOT NULL DEFAULT 0 CHECK(excluded IN (0,1))')
sql("""
CREATE TABLE amenity_registry_revisions (
 tenant_id TEXT PRIMARY KEY NOT NULL REFERENCES tenants(id),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0)
);
""")
for t in ('amenities_features','amenity_feature_locations','icons','icon_locations','room_type_amenities','room_types'):
    for op in ('INSERT','UPDATE','DELETE'):
        row='OLD' if op=='DELETE' else 'NEW'
        sql(f"""CREATE TRIGGER registry_revision_{t}_{op.lower()} AFTER {op} ON {t}
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES({row}.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;""")
# Drop old version FK duplicates and preserve owner-scoped FKs, including
# tenant scope through the globally unique immutable asset owner.
# All version-bearing records explicitly use tenant, asset and version.
# Scope and geometry: a pin is owned by a specific placement, not two
# independent target identifiers. Keep source geometry and review history.
trigger_drop(lambda r:r['tbl_name']=='photo_hotspot_mappings')
# legacy target columns are redundant with placement target.
for c in ('target_table','target_id'):alter('photo_hotspot_mappings','DROP COLUMN '+c)
# Typed settings: tenant defaults and location overrides; property site_settings
# remains versioned content because COPY-03 explicitly approved its linkage.
trigger_drop(lambda r:'app_settings' in r['sql'] or 'rate_geo_targets' in r['sql'])
drop('rate_geo_targets');drop('app_settings_locations');drop('app_settings');drop('app_copy')
sql("""
CREATE TABLE app_settings (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 setting_key TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT 'General', portal_name TEXT NOT NULL,
 description TEXT, value_type TEXT NOT NULL CHECK(value_type IN ('boolean','string','number','json')),
 default_value TEXT NOT NULL CHECK(json_valid(default_value)), value TEXT CHECK(value IS NULL OR json_valid(value)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
 amenities_features_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,setting_key), UNIQUE(tenant_id,id,value_type,is_global),
 FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(value_type='json' OR (value_type='boolean' AND json_type(default_value) IN ('true','false')) OR (value_type='string' AND json_type(default_value)='text') OR (value_type='number' AND json_type(default_value) IN ('integer','real'))),
 CHECK(value IS NULL OR value_type='json' OR (value_type='boolean' AND json_type(value) IN ('true','false')) OR (value_type='string' AND json_type(value)='text') OR (value_type='number' AND json_type(value) IN ('integer','real'))),
 CHECK(setting_key NOT LIKE 'booking.rate_geo_targeting.rate.%'),
 CHECK(setting_key NOT IN ('booking.configurable_rate_cards','booking.rate_geo_targeting','booking.member_rates','booking.visual_rate_product_card') OR (is_global=1 AND value_type='boolean'))
);
CREATE TABLE app_settings_locations (
 tenant_id TEXT NOT NULL, setting_id TEXT NOT NULL, location_id TEXT NOT NULL,
 value_type TEXT NOT NULL, global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
 value TEXT NOT NULL CHECK(json_valid(value)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,setting_id,location_id),
 FOREIGN KEY(tenant_id,setting_id,value_type,global_flag) REFERENCES app_settings(tenant_id,id,value_type,is_global) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 CHECK(value_type='json' OR (value_type='boolean' AND json_type(value) IN ('true','false')) OR (value_type='string' AND json_type(value)='text') OR (value_type='number' AND json_type(value) IN ('integer','real')))
);
CREATE TABLE app_copy (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 copy_key TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT 'General', portal_name TEXT NOT NULL,
 description TEXT, default_text TEXT NOT NULL DEFAULT '', custom_text TEXT,
 amenities_features_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,copy_key),
 FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id)
);
CREATE TABLE app_copy_locations (
 tenant_id TEXT NOT NULL, copy_id TEXT NOT NULL, location_id TEXT NOT NULL, custom_text TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,copy_id,location_id),
 FOREIGN KEY(tenant_id,copy_id) REFERENCES app_copy(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE TABLE rate_geo_regions (
 id TEXT PRIMARY KEY NOT NULL CHECK(id IN ('europe','asia','mexico','canada','united_states')),
 name TEXT NOT NULL, sort_order INTEGER NOT NULL
);
CREATE TABLE rate_geo_rules (
 tenant_id TEXT NOT NULL, rate_id TEXT NOT NULL,
 mode TEXT NOT NULL DEFAULT 'none' CHECK(mode IN ('none','exclude_us','exclude_north_america','international_all','international_selected')),
 PRIMARY KEY(tenant_id,rate_id), UNIQUE(tenant_id,rate_id,mode),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE rate_geo_rule_regions (
 tenant_id TEXT NOT NULL, rate_id TEXT NOT NULL, region_id TEXT NOT NULL REFERENCES rate_geo_regions(id),
 mode TEXT NOT NULL DEFAULT 'international_selected' CHECK(mode='international_selected'),
 PRIMARY KEY(tenant_id,rate_id,region_id),
 FOREIGN KEY(tenant_id,rate_id,mode) REFERENCES rate_geo_rules(tenant_id,rate_id,mode) ON DELETE CASCADE
);
""")
# Single ownership of presentation fields. Keep font family fallbacks and
# media-backed artwork placement; historical Webflow option IDs are archived.
for t,cs in {'rate_card_configuration':['desktop_overlay_source_option_id','mobile_overlay_source_option_id'],'rate_card_themes':['legacy_option_ids_json','card_fill'],'room_types':['bed_type_source_id']}.items():
    for c in cs:alter(t,'DROP COLUMN '+c)
# Mews: stable IDs on typed editorial records remain authoritative join keys;
# no generic untyped duplicate mapping or operational payload mirror.
drop('mews_mappings');drop('mews_data_collection');drop('mews_reference_sync')
sql("""
CREATE TABLE mews_reference_sync (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 reference_type TEXT NOT NULL CHECK(reference_type IN ('hotel','rate_group','rate','product','room_category','age_category','resource')),
 reference_id TEXT NOT NULL CHECK(length(trim(reference_id))>0),
 reference_name TEXT, source_updated_at TEXT, synced_at TEXT NOT NULL,
 reconciled_at TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
 PRIMARY KEY(tenant_id,location_id,reference_type,reference_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
""")
# Preserve the existing distinct physical/function space concept without
# treating space as a synonym for lodging or inventing rentable inventory.
sql("""
CREATE TABLE spaces (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, id TEXT NOT NULL,
 building_id TEXT, name TEXT NOT NULL, slug TEXT NOT NULL, description TEXT, space_type TEXT,
 mews_resource_id TEXT, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,location_id,id), UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,slug),
 UNIQUE(tenant_id,location_id,mews_resource_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id,building_id) REFERENCES buildings(tenant_id,location_id,id)
);
""")
# Rule flags remain recommendation configuration, not independent copies of
# policy marketing labels. Feature facts linked to actual amenity categories
# via mapping; retain explicit curated overrides for compound/non-amenity facts.
sql("""
CREATE TABLE match_feature_definitions (
 tenant_id TEXT NOT NULL REFERENCES tenants(id), feature_key TEXT NOT NULL,
 name TEXT NOT NULL, evaluation_mode TEXT NOT NULL CHECK(evaluation_mode IN ('amenity','curated','derived')),
 PRIMARY KEY(tenant_id,feature_key)
);
CREATE TABLE match_feature_amenities (
 tenant_id TEXT NOT NULL, feature_key TEXT NOT NULL, amenity_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_key,amenity_id),
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id)
);
""")
# Guest data proposal (logical private domain). No card data, guest notes,
# plaintext email, payment capability, raw tracking JSON, or live ARI.
for t in ('email_captures','saved_room_matches','cart_abandonments','analytics_events','analytics_daily','guest_sessions','recovery_campaigns'):drop(t)
sql("""
CREATE TABLE guest_contacts (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 email_ciphertext BLOB NOT NULL CHECK(length(email_ciphertext)>16),
 email_nonce BLOB NOT NULL CHECK(length(email_nonce)=12),
 encryption_key_version TEXT NOT NULL, email_hmac BLOB NOT NULL CHECK(length(email_hmac)=32),
 hmac_key_version TEXT NOT NULL, verified_at TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,hmac_key_version,email_hmac), UNIQUE(encryption_key_version,email_nonce),
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE guest_sessions (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 anonymous_id TEXT NOT NULL, contact_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id),
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE email_captures (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, session_id TEXT NOT NULL, contact_id TEXT NOT NULL,
 source TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 FOREIGN KEY(tenant_id,session_id) REFERENCES guest_sessions(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id)
);
CREATE TABLE guest_consent_events (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, contact_id TEXT NOT NULL, session_id TEXT,
 purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email','booking_recovery','marketing','analytics')),
 decision TEXT NOT NULL CHECK(decision IN ('granted','withdrawn','denied')),
 notice_version TEXT NOT NULL, source TEXT NOT NULL, occurred_at TEXT NOT NULL, expires_at TEXT,
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,session_id) REFERENCES guest_sessions(tenant_id,id) ON DELETE SET NULL
);
CREATE INDEX idx_guest_consent_latest ON guest_consent_events(tenant_id,contact_id,purpose,occurred_at DESC,id);
CREATE TABLE saved_room_matches (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, session_id TEXT NOT NULL,
 check_in TEXT NOT NULL CHECK(date(check_in) IS NOT NULL AND check_in=date(check_in)),
 check_out TEXT NOT NULL CHECK(date(check_out) IS NOT NULL AND check_out=date(check_out) AND check_out>check_in),
 adults INTEGER NOT NULL CHECK(adults>=1), children INTEGER NOT NULL DEFAULT 0 CHECK(children>=0),
 party_type TEXT NOT NULL CHECK(party_type IN ('partner','friends','family','solo')),
 dog INTEGER NOT NULL CHECK(dog IN (0,1)), algorithm_version TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,location_id,session_id) REFERENCES guest_sessions(tenant_id,location_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE saved_match_interests (
 tenant_id TEXT NOT NULL, match_id TEXT NOT NULL, interest_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 2),
 PRIMARY KEY(tenant_id,match_id,position), UNIQUE(tenant_id,match_id,interest_id),
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,interest_id) REFERENCES match_interests(tenant_id,id)
);
CREATE TABLE saved_match_results (
 tenant_id TEXT NOT NULL, match_id TEXT NOT NULL, rank INTEGER NOT NULL CHECK(rank BETWEEN 1 AND 3),
 mews_room_category_id TEXT NOT NULL, match_reason TEXT,
 PRIMARY KEY(tenant_id,match_id,rank), UNIQUE(tenant_id,match_id,mews_room_category_id),
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE saved_match_shares (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, match_id TEXT NOT NULL,
 token_hash BLOB NOT NULL UNIQUE CHECK(length(token_hash)=32),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL, revoked_at TEXT,
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE booking_carts (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, session_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','abandoned','recovered','completed','expired')),
 last_step TEXT, check_in TEXT, check_out TEXT, adults INTEGER CHECK(adults>=1), children INTEGER CHECK(children>=0),
 locale TEXT, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_term TEXT, utm_content TEXT,
 gclid TEXT, fbclid TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now')), last_seen_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,location_id,session_id) REFERENCES guest_sessions(tenant_id,location_id,id) ON DELETE CASCADE,
 CHECK(check_in IS NULL OR (date(check_in) IS NOT NULL AND check_in=date(check_in))),
 CHECK(check_out IS NULL OR (date(check_out) IS NOT NULL AND check_out=date(check_out) AND (check_in IS NULL OR check_out>check_in))),
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE booking_cart_rooms (
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position>=1),
 mews_room_category_id TEXT NOT NULL, mews_rate_id TEXT, adults INTEGER NOT NULL CHECK(adults>=1), children INTEGER NOT NULL DEFAULT 0 CHECK(children>=0),
 PRIMARY KEY(tenant_id,cart_id,position),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE booking_cart_extras (
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, mews_product_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
 PRIMARY KEY(tenant_id,cart_id,mews_product_id),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE booking_recovery_tokens (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL,
 token_hash BLOB NOT NULL UNIQUE CHECK(length(token_hash)=32),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL, used_at TEXT, revoked_at TEXT,
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE booking_reservation_links (
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, reservation_group_ciphertext BLOB NOT NULL CHECK(length(reservation_group_ciphertext)>16),
 nonce BLOB NOT NULL CHECK(length(nonce)=12), key_version TEXT NOT NULL,
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,cart_id), UNIQUE(key_version,nonce),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);
CREATE TABLE recovery_campaigns (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id), template_key TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email','booking_recovery','marketing')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), UNIQUE(tenant_id,id)
);
CREATE TABLE guest_email_deliveries (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, contact_id TEXT NOT NULL,
 campaign_id TEXT NOT NULL, match_id TEXT, cart_id TEXT,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','failed','cancelled')),
 idempotency_key TEXT NOT NULL, scheduled_at TEXT NOT NULL, sent_at TEXT,
 provider_message_id TEXT, attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0), expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,idempotency_key),
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id),
 FOREIGN KEY(tenant_id,campaign_id) REFERENCES recovery_campaigns(tenant_id,id),
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE,
 CHECK((match_id IS NOT NULL)+(cart_id IS NOT NULL)<=1)
);
CREATE TABLE analytics_events (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 session_id TEXT, cart_id TEXT, event_type TEXT NOT NULL, funnel_step TEXT,
 occurred_at TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL,
 mews_room_category_id TEXT, mews_rate_id TEXT, currency TEXT CHECK(currency IS NULL OR length(currency)=3),
 observed_amount_minor INTEGER, conversion_status TEXT,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id,session_id) REFERENCES guest_sessions(tenant_id,location_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id,cart_id) REFERENCES booking_carts(tenant_id,location_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(occurred_at))
);
CREATE TABLE analytics_daily (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, day TEXT NOT NULL CHECK(date(day) IS NOT NULL AND day=date(day)),
 metric TEXT NOT NULL, currency TEXT NOT NULL DEFAULT '' CHECK(currency='' OR length(currency)=3),
 value REAL NOT NULL, updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,location_id,day,metric,currency),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
""")
# Explicit ownership of draft/revision history for structured published
# entities; native content kinds own their own payloads. Typed columns use
# concrete FKs. No second independently editable published object.
owners={'location':'locations','building':'buildings','room_type':'room_types','room_type_group':'room_type_groups','amenity':'amenities_features','policy_definition':'policies','activity':'activities','rate':'rates','extra':'extras','outlet':'outlets','event':'events','upgrade':'upgrades','icon':'icons','rate_theme':'rate_card_themes','setting':'app_settings','copy':'app_copy'}
# Group IDs are location scoped: use separate triple.
for kind,t in owners.items():
    if kind!='room_type_group':unique(t,('tenant_id','id'))
unique('content_items',('tenant_id','id','kind'))
columns=',\n '.join(k+'_id TEXT' for k in owners)
fk=',\n '.join('FOREIGN KEY(tenant_id,'+k+'_id) REFERENCES '+t+'(tenant_id,id)' for k,t in owners.items() if k!='room_type_group')
one='+'.join('('+k+'_id IS NOT NULL)' for k in owners)
kindcheck=' OR '.join("(kind='"+k+"' AND "+k+"_id IS NOT NULL)" for k in owners)
sql(f"""
CREATE TABLE editorial_entity_links (
 tenant_id TEXT NOT NULL, content_item_id TEXT NOT NULL, kind TEXT NOT NULL, group_location_id TEXT,
 {columns},
 PRIMARY KEY(tenant_id,content_item_id),
 FOREIGN KEY(tenant_id,content_item_id,kind) REFERENCES content_items(tenant_id,id,kind) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,group_location_id,room_type_group_id) REFERENCES room_type_groups(tenant_id,location_id,id),
 {fk},
 CHECK({one}=1), CHECK({kindcheck}),
 CHECK((room_type_group_id IS NULL)=(group_location_id IS NULL))
);
""")
for k in owners:
    keys='tenant_id,group_location_id,room_type_group_id' if k=='room_type_group' else 'tenant_id,'+k+'_id'
    sql(f'CREATE UNIQUE INDEX uq_editorial_entity_{k} ON editorial_entity_links({keys}) WHERE {k}_id IS NOT NULL;')
# Admin RBAC remains external authentication; DB contains scoped authorization
# records only. No admin credentials or token storage.
# Final canonical schema DDL: tighten all singleton text PKs, strengthen media
# version paths, and encode final editorial content kinds. Rebuild only schema.
canonical=[]
for r in objects(db):
    t,s=r['name'],r['sql']
    if r['type']=='table':
        s=re.sub(r'\b(TEXT\s+PRIMARY\s+KEY)(?!\s+NOT\s+NULL)',r'\1 NOT NULL',s,flags=re.I)
        # Explicit tenant-aware media version ownership replaces global FKs.
        if t in ('media_assets','media_revisions','photo_hotspot_mapping_revisions','photo_hotspot_mappings'):
            for c in ('from_version_id','to_version_id','source_version_id'):
                s=re.sub(r',\s*FOREIGN KEY\s*\(\s*"?'+c+r'"?\s*\)\s*REFERENCES\s*"?media_versions"?\s*\(\s*"?id"?\s*\)', '', s,flags=re.I)
            s=re.sub(r'FOREIGN KEY\s*\(\s*"?((?:media_asset_id)|id)"?\s*,\s*"?(\w*version_id)"?\s*\)\s*REFERENCES\s*"?media_versions"?\s*\(\s*"?media_asset_id"?\s*,\s*"?id"?\s*\)',lambda m:'FOREIGN KEY (tenant_id,'+m[1]+','+m[2]+') REFERENCES media_versions(tenant_id,media_asset_id,id)',s,flags=re.I)
        if t=='photo_hotspot_mappings':
            s=re.sub(r'\bplacement_id TEXT\b','placement_id TEXT NOT NULL',s)
            s=s.rstrip()[:-1]+",\n CHECK(status<>'published' OR (review_state IN ('none','approved') AND source_width IS NOT NULL AND source_height IS NOT NULL AND source_width>0 AND source_height>0 AND exif_orientation BETWEEN 1 AND 8)),\n CHECK(exif_orientation BETWEEN 1 AND 8),\n CHECK((source_width IS NULL)=(source_height IS NULL)),\n CHECK(source_width IS NULL OR (source_width>0 AND source_height>0)),\n CHECK((crop_left IS NULL AND crop_top IS NULL AND crop_width IS NULL AND crop_height IS NULL) OR (crop_left IS NOT NULL AND crop_top IS NOT NULL AND crop_width IS NOT NULL AND crop_height IS NOT NULL AND crop_left>=0 AND crop_top>=0 AND crop_width>0 AND crop_height>0 AND source_width IS NOT NULL AND crop_left+crop_width<=source_width AND crop_top+crop_height<=source_height))\n)"
        if t=='content_items':
            kinds=tuple(owners)+('site_settings','location_feature','instagram','policy_language')
            s=s.rstrip()[:-1]+",\n CHECK(kind IN ("+','.join("'"+k+"'" for k in kinds)+")),\n CHECK(status IN ('draft','published','archived')),\n CHECK(status<>'published' OR current_revision_id IS NOT NULL),\n CHECK(kind NOT IN ('site_settings','location_feature') OR location_id IS NOT NULL)\n)"
        if t=='room_match_features':
            s=s.rstrip()[:-1]+",\n FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key)\n)"
        if t=='room_type_reviews':
            s=s.rstrip()[:-1]+",\n FOREIGN KEY(tenant_id,review_source) REFERENCES review_sources(tenant_id,id)\n)"
        if t=='guest_consent_events':
            # composite SET NULL would null tenant_id too; consent record is
            # intentionally retained until its own expiry, not tied to session deletion.
            s=s.replace('REFERENCES guest_sessions(tenant_id,id) ON DELETE SET NULL','REFERENCES guest_sessions(tenant_id,id)')
        if t in ('room_types','buildings'):
            s=re.sub(r'\blocation_id TEXT(?! NOT NULL)', 'location_id TEXT NOT NULL',s)
        if t=='room_types':
            s=s.rstrip()[:-1]+",\n UNIQUE(tenant_id,location_id,mews_room_category_id),\n CHECK(number_of_bedrooms IS NULL OR number_of_bedrooms>=0), CHECK(number_of_beds IS NULL OR number_of_beds>=0), CHECK(number_of_units IS NULL OR number_of_units>=0)\n)"
        if t=='booking_carts':
            s=s.rstrip()[:-1]+",\n UNIQUE(tenant_id,location_id,session_id,id)\n)"
        if t=='analytics_events':
            s=s.rstrip()[:-1]+",\n FOREIGN KEY(tenant_id,location_id,session_id,cart_id) REFERENCES booking_carts(tenant_id,location_id,session_id,id),\n CHECK(cart_id IS NULL OR session_id IS NOT NULL), CHECK(observed_amount_minor IS NULL OR currency IS NOT NULL)\n)"
        if t=='room_type_amenities':
            s=s.rstrip()[:-1]+",\n CHECK(excluded IN (0,1)), CHECK(display_order>=0)\n)"
    canonical.append(s.strip().rstrip(';')+';')
candidate=sqlite3.connect(':memory:');candidate.row_factory=sqlite3.Row
candidate.executescript('\n\n'.join(canonical))
# Read-only reverse icon lookup replaces the two redundant copies.
sql2="""
CREATE VIEW icon_links AS
 SELECT tenant_id,icon_id,'amenities_features' AS target_table,id AS target_id FROM amenities_features WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'policies',id FROM policies WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_copy',id FROM app_copy WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_settings',id FROM app_settings WHERE icon_id IS NOT NULL;
CREATE TRIGGER hotspot_room_amenity_insert BEFORE INSERT ON photo_hotspot_mappings
WHEN NEW.status='published' AND NOT EXISTS(
 SELECT 1 FROM media_placements p JOIN room_type_amenities r ON r.tenant_id=p.tenant_id AND r.room_type_id=p.room_type_id
 WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.placement_id AND p.media_asset_id=NEW.media_asset_id AND p.excluded=0 AND r.amenity_id=NEW.amenity_id AND r.excluded=0)
BEGIN SELECT RAISE(ABORT,'published_hotspot_requires_eligible_room_amenity'); END;
CREATE TRIGGER hotspot_room_amenity_update BEFORE UPDATE ON photo_hotspot_mappings
WHEN NEW.status='published' AND NOT EXISTS(
 SELECT 1 FROM media_placements p JOIN room_type_amenities r ON r.tenant_id=p.tenant_id AND r.room_type_id=p.room_type_id
 WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.placement_id AND p.media_asset_id=NEW.media_asset_id AND p.excluded=0 AND r.amenity_id=NEW.amenity_id AND r.excluded=0)
BEGIN SELECT RAISE(ABORT,'published_hotspot_requires_eligible_room_amenity'); END;
"""
candidate.executescript(sql2)
candidate.executescript("""
CREATE TRIGGER hotspot_eligible_room_amenity_delete BEFORE DELETE ON room_type_amenities
WHEN EXISTS(SELECT 1 FROM photo_hotspot_mappings h JOIN media_placements p ON p.tenant_id=h.tenant_id AND p.id=h.placement_id
 WHERE h.status='published' AND h.tenant_id=OLD.tenant_id AND h.amenity_id=OLD.amenity_id AND p.room_type_id=OLD.room_type_id)
BEGIN SELECT RAISE(ABORT,'unpublish_room_hotspot_first'); END;
CREATE TRIGGER hotspot_eligible_room_amenity_update BEFORE UPDATE OF excluded,tenant_id,room_type_id,amenity_id ON room_type_amenities
WHEN (NEW.excluded=1 OR NEW.tenant_id IS NOT OLD.tenant_id OR NEW.room_type_id IS NOT OLD.room_type_id OR NEW.amenity_id IS NOT OLD.amenity_id)
 AND EXISTS(SELECT 1 FROM photo_hotspot_mappings h JOIN media_placements p ON p.tenant_id=h.tenant_id AND p.id=h.placement_id
 WHERE h.status='published' AND h.tenant_id=OLD.tenant_id AND h.amenity_id=OLD.amenity_id AND p.room_type_id=OLD.room_type_id)
BEGIN SELECT RAISE(ABORT,'unpublish_room_hotspot_first'); END;
CREATE TRIGGER hotspot_placement_update BEFORE UPDATE OF room_type_id,excluded,media_asset_id ON media_placements
WHEN (NEW.excluded=1 OR NEW.room_type_id IS NOT OLD.room_type_id OR NEW.media_asset_id IS NOT OLD.media_asset_id)
 AND EXISTS(SELECT 1 FROM photo_hotspot_mappings h WHERE h.tenant_id=OLD.tenant_id AND h.placement_id=OLD.id AND h.status='published')
BEGIN SELECT RAISE(ABORT,'unpublish_room_hotspot_first'); END;
CREATE TRIGGER editorial_structured_publish BEFORE UPDATE OF status,current_revision_id ON content_items
WHEN NEW.status='published' AND NEW.kind IN ('location','building','room_type','room_type_group','amenity','policy_definition','activity','rate','extra','outlet','event','upgrade','icon','rate_theme','setting','copy')
 AND NOT EXISTS(SELECT 1 FROM editorial_entity_links l WHERE l.tenant_id=NEW.tenant_id AND l.content_item_id=NEW.id AND l.kind=NEW.kind)
BEGIN SELECT RAISE(ABORT,'structured_content_owner_required'); END;
CREATE TRIGGER editorial_structured_create BEFORE INSERT ON content_items
WHEN NEW.status='published' AND NEW.kind IN ('location','building','room_type','room_type_group','amenity','policy_definition','activity','rate','extra','outlet','event','upgrade','icon','rate_theme','setting','copy')
BEGIN SELECT RAISE(ABORT,'create_draft_and_link_owner_first'); END;
CREATE TRIGGER editorial_structured_owner_delete BEFORE DELETE ON editorial_entity_links
WHEN EXISTS(SELECT 1 FROM content_items i WHERE i.tenant_id=OLD.tenant_id AND i.id=OLD.content_item_id AND i.status='published')
BEGIN SELECT RAISE(ABORT,'archive_structured_content_first'); END;
CREATE TRIGGER editorial_structured_owner_update BEFORE UPDATE ON editorial_entity_links
BEGIN SELECT RAISE(ABORT,'replace_editorial_owner_link'); END;
""")
# A location-owned editor item is bound to the same location as its owner.
# Tenant-wide editable entities require a NULL location; their local overrides
# are part of their revision contract, not a second owner.
local_owners={'location':'NEW.location_id','room_type_group':'NEW.group_location_id'}
for k in ('building','room_type','rate','outlet','event','upgrade'):
    local_owners[k]='(SELECT location_id FROM '+owners[k]+' WHERE tenant_id=NEW.tenant_id AND id=NEW.'+k+'_id)'
expected='CASE NEW.kind '+' '.join("WHEN '"+k+"' THEN "+v for k,v in local_owners.items())+' ELSE NULL END'
candidate.executescript(f"""CREATE TRIGGER editorial_entity_scope_insert BEFORE INSERT ON editorial_entity_links
WHEN NOT EXISTS(SELECT 1 FROM content_items i WHERE i.tenant_id=NEW.tenant_id AND i.id=NEW.content_item_id AND i.location_id IS ({expected}))
BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_mismatch'); END;
CREATE TRIGGER content_items_owner_scope_update BEFORE UPDATE OF location_id ON content_items
WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links l WHERE l.tenant_id=OLD.tenant_id AND l.content_item_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;""")
for k in ('building','room_type','rate','outlet','event','upgrade'):
    t=owners[k]
    candidate.executescript(f"""CREATE TRIGGER editorial_{k}_owner_location_update BEFORE UPDATE OF location_id ON {t}
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND {k}_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;""")

# Build missing nonpartial FK indexes from actual paths; omit exact duplicate
# ordinary indexes (unique constraints are not removed).
for t, in candidate.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
    ix=list(candidate.execute('PRAGMA index_list('+qi(t)+')'))
    covered=[]
    for r in ix:
        key=tuple(x['name'] for x in candidate.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key'])
        if r['partial']:
            definition=candidate.execute('SELECT sql FROM sqlite_schema WHERE name=?',(r['name'],)).fetchone()[0] or ''
            # A nullable typed target FK probe can use its unique partial
            # index: every non-null FK equality implies the predicate.
            if not any(re.search(r'WHERE\s+"?'+re.escape(k)+r'"?\s+IS NOT NULL\s*$',definition,re.I) for k in key if k):continue
        covered.append(key)
    groups=collections.defaultdict(list)
    for r in candidate.execute('PRAGMA foreign_key_list('+qi(t)+')'):groups[r['id']].append(r)
    for g in groups.values():
        key=tuple(r['from'] for r in sorted(g,key=lambda r:r['seq']))
        if any(k[:len(key)]==key for k in covered):continue
        name='ix_fk_'+t+'_'+'_'.join(key)
        candidate.execute('CREATE INDEX '+qi(name)+' ON '+qi(t)+'('+','.join(map(qi,key))+')')
        covered.append(key)
index_removed=[]
for t, in candidate.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
    def specs():
        out=[]
        for r in candidate.execute('PRAGMA index_list('+qi(t)+')'):
            if r['partial']:continue
            keys=tuple((x['name'],x['desc'],x['coll']) for x in candidate.execute('PRAGMA index_xinfo('+qi(r['name'])+')') if x['key'])
            if not keys or any(x[0] is None for x in keys):continue
            out.append((r['name'],r['unique'],r['origin'],keys))
        return out
    for name,uq,origin,keys in specs():
        if uq or origin!='c':continue
        others=[x for x in specs() if x[0]!=name and x[3][:len(keys)]==keys]
        if others:
            cover=sorted(others,key=lambda x:(-x[1],len(x[3]),x[0]))[0]
            candidate.execute('DROP INDEX '+qi(name))
            index_removed.append(dict(table=t,removed=name,covering_index=cover[0],reason='same ordered key prefix; unique constraint retained'))
(a.output/'index-consolidation.json').write_text(json.dumps(index_removed,indent=2)+'\n')
candidate.commit();candidate.execute('PRAGMA foreign_keys=ON')
assert not candidate.execute('PRAGMA foreign_key_check').fetchall()
assert candidate.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
# Compile DML for every table to detect invalid triggers, views or FK parents.
for t, in candidate.execute("SELECT name FROM sqlite_schema WHERE type='table'").fetchall():
    fields=[r['name'] for r in candidate.execute('PRAGMA table_xinfo('+qi(t)+')') if not r['hidden']]
    candidate.execute('EXPLAIN INSERT INTO '+qi(t)+' DEFAULT VALUES')
    candidate.execute('EXPLAIN UPDATE '+qi(t)+' SET '+','.join(qi(k)+'='+qi(k) for k in fields)+' WHERE 0')
    candidate.execute('EXPLAIN DELETE FROM '+qi(t)+' WHERE 0')
for v, in candidate.execute("SELECT name FROM sqlite_schema WHERE type='view'"):candidate.execute('SELECT * FROM '+qi(v)+' LIMIT 0')
ddl='-- M4 proposed clean schema; review only; no seed records or deployment migration.\n'+script(candidate)
(a.output/'target-schema.sql').write_text('\n'.join(x.rstrip() for x in ddl.splitlines())+'\n')
dest=sqlite3.connect(a.destination);candidate.backup(dest);dest.close()
print('Schema catalog', [tuple(r) for r in candidate.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type')])
print('All table DML and views compiled; empty target integrity and FK checks pass.')
