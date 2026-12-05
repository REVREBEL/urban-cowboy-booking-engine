-- M4 owner-feedback v12; review-only.
CREATE TABLE activities (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL,
 full_name TEXT, short_name TEXT, short_description TEXT, long_description TEXT,
 benefit_headline TEXT, benefit_body TEXT, marketing_headline TEXT, marketing_subheadline TEXT,
 image_name TEXT, image_path TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,slug), FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE activity_locations (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, activity_id TEXT NOT NULL, location_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json) AND json_type(overrides_json)='object'),
 PRIMARY KEY(tenant_id,activity_id,location_id),
 FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE "amenities_features" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_headline TEXT,
  benefit_body TEXT,
  slug TEXT,
  type_id TEXT,
  category_id TEXT,
  image_name TEXT,
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
  icon_id TEXT,
  full_name TEXT,
  marketing_headline TEXT,
  marketing_subheadline TEXT,
  auto_include_in_rooms INTEGER CHECK(auto_include_in_rooms IN (0,1)),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id,type_id) REFERENCES "ref_amenity_feature_types"(tenant_id,code),
  FOREIGN KEY (tenant_id,category_id) REFERENCES "ref_amenity_feature_categories"(tenant_id,code),
  UNIQUE (tenant_id,id),
  FOREIGN KEY ("tenant_id", "icon_id") REFERENCES "icons" ("tenant_id", "id")
);

CREATE TABLE amenity_feature_locations (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  "amenity_id" TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json)),
  PRIMARY KEY(tenant_id,"amenity_id",location_id),
  FOREIGN KEY(tenant_id,"amenity_id") REFERENCES "amenities_features"(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE amenity_registry_revisions (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT PRIMARY KEY NOT NULL REFERENCES tenants(id),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0)
);

CREATE TABLE analytics_daily (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, day TEXT NOT NULL CHECK(date(day) IS NOT NULL AND day=date(day)),
 metric TEXT NOT NULL, currency TEXT NOT NULL DEFAULT '' CHECK(currency='' OR length(currency)=3),
 value REAL NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,location_id,day,metric,currency),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE analytics_events (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 session_id TEXT, cart_id TEXT, event_type TEXT NOT NULL, funnel_step TEXT,
 occurred_at TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL,
 mews_room_category_id TEXT, mews_rate_id TEXT, currency TEXT CHECK(currency IS NULL OR length(currency)=3),
 observed_amount_minor INTEGER, conversion_status TEXT,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id,session_id) REFERENCES guest_sessions(tenant_id,location_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(occurred_at))
,
 FOREIGN KEY(tenant_id,location_id,session_id,cart_id) REFERENCES booking_carts(tenant_id,location_id,session_id,id) ON DELETE CASCADE,
 CHECK(cart_id IS NULL OR session_id IS NOT NULL), CHECK(observed_amount_minor IS NULL OR currency IS NOT NULL)
);

CREATE TABLE app_copy (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 copy_key TEXT NOT NULL, is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
 value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
 custom_text TEXT, amenity_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,copy_key), UNIQUE(tenant_id,id,is_global,value_type),
 FOREIGN KEY(copy_key,is_global,value_type) REFERENCES sys_app_copy(copy_key,is_global,value_type),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(value_type='text' OR custom_text IS NULL)
);

CREATE TABLE app_copy_locations (
 tenant_id TEXT NOT NULL, copy_id TEXT NOT NULL, location_id TEXT NOT NULL,
 global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
 value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
 custom_text TEXT, icon_id TEXT, updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,copy_id,location_id),
 FOREIGN KEY(tenant_id,copy_id,global_flag,value_type) REFERENCES app_copy(tenant_id,id,is_global,value_type) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK((value_type='text' AND custom_text IS NOT NULL AND icon_id IS NULL) OR (value_type='icon' AND custom_text IS NULL AND icon_id IS NOT NULL))
);

CREATE TABLE app_settings (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 setting_key TEXT NOT NULL, value_type TEXT NOT NULL,
 is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
 value TEXT CHECK(value IS NULL OR json_valid(value)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 amenity_id TEXT, icon_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,setting_key), UNIQUE(tenant_id,id,value_type,is_global),
 FOREIGN KEY(setting_key,value_type,is_global) REFERENCES sys_app_settings(setting_key,value_type,is_global),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(value IS NULL OR value_type='json' OR (value_type='boolean' AND json_type(value) IN ('true','false')) OR (value_type='string' AND json_type(value)='text') OR (value_type='number' AND json_type(value) IN ('integer','real')))
);

CREATE TABLE app_settings_locations (
 tenant_id TEXT NOT NULL, setting_id TEXT NOT NULL, location_id TEXT NOT NULL,
 value_type TEXT NOT NULL, global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
 value TEXT NOT NULL CHECK(json_valid(value)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,setting_id,location_id),
 FOREIGN KEY(tenant_id,setting_id,value_type,global_flag) REFERENCES app_settings(tenant_id,id,value_type,is_global) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 CHECK(value_type='json' OR (value_type='boolean' AND json_type(value) IN ('true','false')) OR (value_type='string' AND json_type(value)='text') OR (value_type='number' AND json_type(value) IN ('integer','real')))
);

CREATE TABLE "audit_logs" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  actor TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
,
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 CHECK(metadata_json IS NULL OR (json_valid(metadata_json) AND json_type(metadata_json)='object'))
);

CREATE TABLE booking_cart_extras (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, mews_product_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
 PRIMARY KEY(tenant_id,cart_id,mews_product_id),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE booking_cart_rooms (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position>=1),
 mews_room_category_id TEXT NOT NULL, mews_rate_id TEXT, adults INTEGER NOT NULL CHECK(adults>=1), children INTEGER NOT NULL DEFAULT 0 CHECK(children>=0),
 PRIMARY KEY(tenant_id,cart_id,position),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE booking_carts (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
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
,
 UNIQUE(tenant_id,location_id,session_id,id)
);

CREATE TABLE booking_recovery_tokens (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL,
 token_hash BLOB NOT NULL UNIQUE CHECK(length(token_hash)=32),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL, used_at TEXT, revoked_at TEXT,
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);

CREATE TABLE booking_reservation_links (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, reservation_group_ciphertext BLOB NOT NULL CHECK(length(reservation_group_ciphertext)>16),
 nonce BLOB NOT NULL CHECK(length(nonce)=12), key_version TEXT NOT NULL,
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,cart_id), UNIQUE(key_version,nonce),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);

CREATE TABLE "buildings" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  subheadline TEXT,
  short_description TEXT,
  long_description TEXT,
  feature_benefits TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  image_media_asset_id TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "image_media_asset_id") REFERENCES "media_assets" ("tenant_id", "id")
,
 CHECK(status IN ('draft','published','archived'))
);

CREATE TABLE content_items (
 working_revision_id TEXT,
 working_revision_updated_at TEXT,
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  kind TEXT NOT NULL,
  slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  current_revision_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  group_name TEXT,
  portal_name TEXT,
  UNIQUE (tenant_id, location_id, kind, slug),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id"),
  FOREIGN KEY ("id", "current_revision_id") REFERENCES "content_revisions" ("content_item_id", "id")
,
 CHECK(kind IN ('location','building','room_type','room_type_group','amenity','policy_definition','activity','rate','extra','outlet','event','upgrade','icon','rate_theme','setting','copy','site_settings','location_feature','instagram','policy_language')),
 CHECK(status IN ('draft','published','archived')),
 CHECK(status<>'published' OR current_revision_id IS NOT NULL),
 CHECK(kind NOT IN ('site_settings','location_feature') OR location_id IS NOT NULL)
,
 FOREIGN KEY(id,working_revision_id) REFERENCES content_revisions(content_item_id,id)
);

CREATE TABLE content_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  content_item_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  published_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (content_item_id, revision),
  FOREIGN KEY (content_item_id) REFERENCES content_items (id),
  CHECK (json_valid(payload_json)),
  CHECK (revision > 0)
);

CREATE TABLE "content_section_items" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  content_item_id TEXT NOT NULL,
  content_kind TEXT NOT NULL DEFAULT 'location_feature' CHECK(content_kind='location_feature'),
  PRIMARY KEY (tenant_id,location_id,section_id,content_item_id),
  FOREIGN KEY (tenant_id,location_id,section_id)
    REFERENCES content_sections(tenant_id,location_id,id),
  FOREIGN KEY (tenant_id,location_id,content_item_id,content_kind)
    REFERENCES content_items(tenant_id,location_id,id,kind)
);

CREATE TABLE content_sections (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  settings_content_id TEXT NOT NULL,
  setting_key TEXT NOT NULL,
  settings_kind TEXT NOT NULL DEFAULT 'site_settings' CHECK(settings_kind='site_settings'),
  PRIMARY KEY (tenant_id,location_id,id),
  UNIQUE (tenant_id,location_id,slug),
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY (tenant_id,location_id,settings_content_id,settings_kind)
    REFERENCES content_items(tenant_id,location_id,id,kind)
);

CREATE TABLE editorial_entity_links (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, content_item_id TEXT NOT NULL, kind TEXT NOT NULL, group_location_id TEXT,
 location_id TEXT,
 building_id TEXT,
 room_type_id TEXT,
 room_type_group_id TEXT,
 amenity_id TEXT,
 policy_definition_id TEXT,
 activity_id TEXT,
 rate_id TEXT,
 extra_id TEXT,
 outlet_id TEXT,
 event_id TEXT,
 upgrade_id TEXT,
 icon_id TEXT,
 rate_theme_id TEXT,
 setting_id TEXT,
 copy_id TEXT,
 PRIMARY KEY(tenant_id,content_item_id),
 FOREIGN KEY(tenant_id,content_item_id,kind) REFERENCES content_items(tenant_id,id,kind) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,group_location_id,room_type_group_id) REFERENCES room_type_groups(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,building_id) REFERENCES buildings(tenant_id,id),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,policy_definition_id) REFERENCES policies(tenant_id,id),
 FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id),
 FOREIGN KEY(tenant_id,extra_id) REFERENCES extras(tenant_id,id),
 FOREIGN KEY(tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
 FOREIGN KEY(tenant_id,event_id) REFERENCES events(tenant_id,id),
 FOREIGN KEY(tenant_id,upgrade_id) REFERENCES upgrades(tenant_id,id),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 FOREIGN KEY(tenant_id,rate_theme_id) REFERENCES "ref_themes"(tenant_id,code),
 FOREIGN KEY(tenant_id,setting_id) REFERENCES app_settings(tenant_id,id),
 FOREIGN KEY(tenant_id,copy_id) REFERENCES app_copy(tenant_id,id),
 CHECK((location_id IS NOT NULL)+(building_id IS NOT NULL)+(room_type_id IS NOT NULL)+(room_type_group_id IS NOT NULL)+(amenity_id IS NOT NULL)+(policy_definition_id IS NOT NULL)+(activity_id IS NOT NULL)+(rate_id IS NOT NULL)+(extra_id IS NOT NULL)+(outlet_id IS NOT NULL)+(event_id IS NOT NULL)+(upgrade_id IS NOT NULL)+(icon_id IS NOT NULL)+(rate_theme_id IS NOT NULL)+(setting_id IS NOT NULL)+(copy_id IS NOT NULL)=1), CHECK((kind='location' AND location_id IS NOT NULL) OR (kind='building' AND building_id IS NOT NULL) OR (kind='room_type' AND room_type_id IS NOT NULL) OR (kind='room_type_group' AND room_type_group_id IS NOT NULL) OR (kind='amenity' AND amenity_id IS NOT NULL) OR (kind='policy_definition' AND policy_definition_id IS NOT NULL) OR (kind='activity' AND activity_id IS NOT NULL) OR (kind='rate' AND rate_id IS NOT NULL) OR (kind='extra' AND extra_id IS NOT NULL) OR (kind='outlet' AND outlet_id IS NOT NULL) OR (kind='event' AND event_id IS NOT NULL) OR (kind='upgrade' AND upgrade_id IS NOT NULL) OR (kind='icon' AND icon_id IS NOT NULL) OR (kind='rate_theme' AND rate_theme_id IS NOT NULL) OR (kind='setting' AND setting_id IS NOT NULL) OR (kind='copy' AND copy_id IS NOT NULL)),
 CHECK((room_type_group_id IS NULL)=(group_location_id IS NULL))
);

CREATE TABLE email_captures (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, session_id TEXT NOT NULL, contact_id TEXT NOT NULL,
 source TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 FOREIGN KEY(tenant_id,session_id) REFERENCES guest_sessions(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id)
);

CREATE TABLE event_recurrence_weekdays (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, event_id TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 PRIMARY KEY(tenant_id,event_id,weekday),
 FOREIGN KEY(tenant_id,event_id) REFERENCES events(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE events (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, title TEXT NOT NULL,
 slug TEXT, short_description TEXT, long_description TEXT, read_more_url TEXT,
 adults_only_21 INTEGER CHECK(adults_only_21 IN (0,1)),
 venue_type TEXT NOT NULL CHECK(venue_type IN ('onsite','offsite','custom','unknown')),
 venue_outlet_id TEXT, venue_building_id TEXT, venue_name TEXT,
 onsite_location_id TEXT GENERATED ALWAYS AS (CASE WHEN venue_type='onsite' THEN location_id END) VIRTUAL,
 time_zone TEXT NOT NULL, starts_at TEXT NOT NULL CHECK(julianday(starts_at) IS NOT NULL),
 ends_at TEXT CHECK(ends_at IS NULL OR (julianday(ends_at) IS NOT NULL AND julianday(ends_at)>=julianday(starts_at))),
 recurrence_type TEXT NOT NULL CHECK(recurrence_type IN ('one_time','daily','weekly','monthly')),
 repeat_every INTEGER NOT NULL DEFAULT 1 CHECK(repeat_every>0),
 recurrence_end_at TEXT CHECK(recurrence_end_at IS NULL OR (julianday(recurrence_end_at) IS NOT NULL AND julianday(recurrence_end_at)>=julianday(starts_at))),
 capacity INTEGER CHECK(capacity>=0),
 display_flag INTEGER NOT NULL DEFAULT 1 CHECK(display_flag IN (0,1)),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,venue_outlet_id) REFERENCES outlets(tenant_id,id),
 FOREIGN KEY(tenant_id,venue_building_id) REFERENCES buildings(tenant_id,id),
 FOREIGN KEY(tenant_id,onsite_location_id,venue_outlet_id) REFERENCES outlets(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,onsite_location_id,venue_building_id) REFERENCES buildings(tenant_id,location_id,id),
 CHECK((venue_type='onsite' AND (venue_outlet_id IS NOT NULL)+(venue_building_id IS NOT NULL)=1 AND venue_name IS NULL)
    OR (venue_type='offsite' AND venue_building_id IS NULL AND (venue_outlet_id IS NOT NULL)+(venue_name IS NOT NULL)=1)
    OR (venue_type='custom' AND venue_name IS NOT NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)
    OR (venue_type='unknown' AND venue_name IS NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)),
 CHECK(recurrence_type<>'one_time' OR (repeat_every=1 AND recurrence_end_at IS NULL))
);

CREATE TABLE extras (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  long_description TEXT,
  mews_product_id TEXT,
  icon_media_asset_id TEXT,
  quantity_cap INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  item_name TEXT,
  short_description TEXT,
  slug TEXT,
  enable_quantity INTEGER CHECK (enable_quantity IN (0,1)),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
,
 CHECK(status IN ('draft','published','archived'))
,
 FOREIGN KEY(tenant_id,icon_media_asset_id) REFERENCES media_assets(tenant_id,id),
 CHECK(quantity_cap IS NULL OR quantity_cap>=0)
);

CREATE TABLE guest_consent_events (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, contact_id TEXT NOT NULL, session_id TEXT,
 purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email','booking_recovery','marketing','analytics')),
 decision TEXT NOT NULL CHECK(decision IN ('granted','withdrawn','denied')),
 notice_version TEXT NOT NULL, source TEXT NOT NULL, occurred_at TEXT NOT NULL, expires_at TEXT,
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,session_id) REFERENCES guest_sessions(tenant_id,id)
);

CREATE TABLE guest_contacts (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 email_ciphertext BLOB NOT NULL CHECK(length(email_ciphertext)>16),
 email_nonce BLOB NOT NULL CHECK(length(email_nonce)=12),
 encryption_key_version TEXT NOT NULL, email_hmac BLOB NOT NULL CHECK(length(email_hmac)=32),
 hmac_key_version TEXT NOT NULL, verified_at TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,hmac_key_version,email_hmac), UNIQUE(encryption_key_version,email_nonce),
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);

CREATE TABLE guest_email_deliveries (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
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

CREATE TABLE guest_sessions (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 anonymous_id TEXT NOT NULL, contact_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id),
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);

CREATE TABLE "icon_locations" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  icon_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,icon_id,location_id),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE icons (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  svg_content TEXT NOT NULL,
  svg_hash TEXT NOT NULL,
  normalized_svg_hash TEXT NOT NULL,
  view_box TEXT,
  is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id,id),
  UNIQUE(tenant_id,slug),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE instagram_posts (
 id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 name TEXT NOT NULL CHECK(length(trim(name))>0),
 slug TEXT NOT NULL CHECK(length(trim(slug))>0),
 media_type TEXT NOT NULL CHECK(media_type IN ('post','reel','unknown')),
 caption TEXT, caption_rich_text TEXT,
 instagram_url TEXT NOT NULL CHECK(length(trim(instagram_url))>0),
 image_asset_id TEXT,
 image_url TEXT,
 shortcode TEXT NOT NULL CHECK(length(trim(shortcode))>0),
 instagram_username TEXT NOT NULL CHECK(length(trim(instagram_username))>0),
 sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order>=0),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 published_at TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,location_id,slug),
 UNIQUE(tenant_id,location_id,shortcode),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,image_asset_id) REFERENCES media_assets(tenant_id,id),
 CHECK(published_at IS NULL OR julianday(published_at) IS NOT NULL),
 CHECK(status<>'published' OR published_at IS NOT NULL)
);

CREATE TABLE location_extras (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,location_id,extra_id),
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY (tenant_id,extra_id) REFERENCES extras(tenant_id,id)
);

CREATE TABLE locations (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 country_code TEXT CHECK(country_code IS NULL OR (length(country_code)=2 AND country_code NOT GLOB '*[^A-Z]*')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  time_zone TEXT NOT NULL CHECK(length(trim(time_zone))>0),
  mews_hotel_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  full_name TEXT,
  short_name TEXT,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  primary_phone TEXT,
  front_desk_operations_emails TEXT,
  reservations_email TEXT,
  sales_email TEXT,
  general_email TEXT,
  website TEXT,
  instagram TEXT,
  facebook TEXT,
  tripadvisor_url TEXT,
  short_description TEXT,
  long_description TEXT,
  location_details TEXT,
  google_maps_url TEXT,
  instagram_handle TEXT,
  privacy_policy TEXT,
  terms_conditions TEXT,
  accessibility TEXT,
  youtube TEXT,
  UNIQUE (tenant_id, slug),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE match_feature_amenities (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, feature_key TEXT NOT NULL, amenity_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_key,amenity_id),
 FOREIGN KEY(tenant_id,feature_key) REFERENCES "ref_match_features"(tenant_id,code),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id)
);

CREATE TABLE media_aliases (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  alias_type TEXT NOT NULL,
  alias_value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, alias_type, alias_value),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id)
);

CREATE TABLE media_assets (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, location_id TEXT,
 kind TEXT NOT NULL, original_filename TEXT, alt_text TEXT,
 description TEXT, caption TEXT, tags TEXT CHECK(tags IS NULL OR (json_valid(tags) AND json_type(tags)='array')),
 attribution TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
 current_version_id TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY (tenant_id,id,current_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id)
);

CREATE TABLE media_placements (
 target_scope_id TEXT GENERATED ALWAYS AS (COALESCE(group_location_id,'')) VIRTUAL,
 room_type_group_id TEXT,
 group_location_id TEXT,
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 room_type_id TEXT,
 extra_id TEXT,
 building_id TEXT,
 location_id TEXT,
 rate_card_id TEXT,
 amenity_id TEXT,
 outlet_id TEXT,
 event_id TEXT,
 policy_id TEXT,
 activity_id TEXT,
 content_item_id TEXT,
 upgrade_id TEXT,
 target_table TEXT GENERATED ALWAYS AS (CASE WHEN room_type_group_id IS NOT NULL THEN 'room_type_groups' WHEN room_type_id IS NOT NULL THEN 'room_types' WHEN extra_id IS NOT NULL THEN 'extras' WHEN building_id IS NOT NULL THEN 'buildings' WHEN location_id IS NOT NULL THEN 'locations' WHEN rate_card_id IS NOT NULL THEN 'rate_cards' WHEN amenity_id IS NOT NULL THEN 'amenities_features' WHEN outlet_id IS NOT NULL THEN 'outlets' WHEN event_id IS NOT NULL THEN 'events' WHEN policy_id IS NOT NULL THEN 'policies' WHEN activity_id IS NOT NULL THEN 'activities' WHEN content_item_id IS NOT NULL THEN 'content_items' WHEN upgrade_id IS NOT NULL THEN 'upgrades' END) VIRTUAL,
 target_id TEXT GENERATED ALWAYS AS (COALESCE(room_type_group_id,room_type_id,extra_id,building_id,location_id,rate_card_id,amenity_id,outlet_id,event_id,policy_id,activity_id,content_item_id,upgrade_id)) VIRTUAL,
 placement_type TEXT NOT NULL CHECK(length(trim(placement_type))>0),
 alt_text_override TEXT, caption_override TEXT, description_override TEXT,
 display_order INTEGER NOT NULL DEFAULT 0 CHECK(display_order>=0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), excluded INTEGER NOT NULL DEFAULT 0 CHECK(excluded IN (0,1)),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,media_asset_id,id),
 UNIQUE(tenant_id,target_table,target_scope_id,target_id,placement_type,media_asset_id),
 UNIQUE(tenant_id,target_table,target_scope_id,target_id,placement_type,display_order),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id),
 FOREIGN KEY(tenant_id,extra_id) REFERENCES extras(tenant_id,id),
 FOREIGN KEY(tenant_id,building_id) REFERENCES buildings(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,rate_card_id) REFERENCES rate_cards(tenant_id,rate_id),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
 FOREIGN KEY(tenant_id,event_id) REFERENCES events(tenant_id,id),
 FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id),
 FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id),
 FOREIGN KEY(tenant_id,content_item_id) REFERENCES content_items(tenant_id,id),
 FOREIGN KEY(tenant_id,upgrade_id) REFERENCES upgrades(tenant_id,id),
 CHECK((room_type_group_id IS NOT NULL)+(room_type_id IS NOT NULL)+(extra_id IS NOT NULL)+(building_id IS NOT NULL)+(location_id IS NOT NULL)+(rate_card_id IS NOT NULL)+(amenity_id IS NOT NULL)+(outlet_id IS NOT NULL)+(event_id IS NOT NULL)+(policy_id IS NOT NULL)+(activity_id IS NOT NULL)+(content_item_id IS NOT NULL)+(upgrade_id IS NOT NULL)=1)
,
 FOREIGN KEY(tenant_id,group_location_id,room_type_group_id) REFERENCES room_type_groups(tenant_id,location_id,id),
 CHECK((room_type_group_id IS NULL)=(group_location_id IS NULL))
,
 CHECK(rate_card_id IS NULL OR lower(replace(trim(placement_type),'-','_')) NOT IN ('full_card','compact_card','horizontal_card'))
);

CREATE TABLE media_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('create_new', 'link_existing', 'replace', 'retire', 'set_placement')
  ),
  from_version_id TEXT,
  to_version_id TEXT,
  target_table TEXT,
  target_id TEXT,
  actor TEXT,
  note TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY (tenant_id,media_asset_id,from_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id),
  FOREIGN KEY (tenant_id,media_asset_id,to_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id)
);

CREATE TABLE media_versions (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 delivery_provider TEXT,
 provider_file_id TEXT,
 provider_version TEXT,
 sha256 TEXT CHECK(sha256 IS NULL OR (length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-fA-F]*')),
 phash TEXT,
 exif_orientation INTEGER CHECK(exif_orientation BETWEEN 1 AND 8),
 byte_size INTEGER CHECK(byte_size>=0),
 mime_type TEXT,
 file_facts_created_at TEXT,
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), source_system TEXT, source_external_id TEXT, source_url TEXT,
 width INTEGER CHECK(width>0), height INTEGER CHECK(height>0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(media_asset_id,version), UNIQUE(media_asset_id,id),
 UNIQUE(tenant_id,media_asset_id,id),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id)
,
 UNIQUE(tenant_id,delivery_provider,provider_file_id,provider_version),
 CHECK(provider_file_id IS NULL OR delivery_provider IS NOT NULL),
 CHECK(provider_version IS NULL OR provider_file_id IS NOT NULL)
);

CREATE TABLE mews_reference_sync (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 reference_type TEXT NOT NULL CHECK(reference_type IN ('hotel','rate_group','rate','product','room_category','age_category','resource')),
 reference_id TEXT NOT NULL CHECK(length(trim(reference_id))>0),
 reference_name TEXT, source_updated_at TEXT, synced_at TEXT NOT NULL,
 reconciled_at TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
 PRIMARY KEY(tenant_id,location_id,reference_type,reference_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE outlets (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  outlet_name TEXT,
  short_name TEXT,
  slug TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  outlet_type_id TEXT,
  short_description TEXT,
  long_description TEXT,
  hours_of_operation TEXT,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  instagram TEXT,
  facebook TEXT,
  yelp TEXT,
  reservations_url TEXT,
  google_maps_url TEXT,
  image_media_asset_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY(tenant_id,outlet_type_id) REFERENCES "ref_outlet_types"(tenant_id,code),
  FOREIGN KEY(tenant_id,image_media_asset_id) REFERENCES media_assets(tenant_id,id)
,
 CHECK(status IN ('draft','published','archived'))
);

CREATE TABLE photo_hotspot_deletions (
  mapping_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, mapping_id) REFERENCES photo_hotspot_mappings (tenant_id, id),
  FOREIGN KEY ("tenant_id", "media_asset_id", "mapping_id") REFERENCES "photo_hotspot_mappings" ("tenant_id", "media_asset_id", "id")
);

CREATE TABLE photo_hotspot_drafts (
  mapping_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, mapping_id) REFERENCES photo_hotspot_mappings (tenant_id, id),
  FOREIGN KEY ("tenant_id", "media_asset_id", "mapping_id") REFERENCES "photo_hotspot_mappings" ("tenant_id", "media_asset_id", "id")
);

CREATE TABLE photo_hotspot_mapping_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  mapping_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  from_version_id TEXT,
  to_version_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('create', 'carry', 'remap', 'review', 'publish', 'rollback')
  ),
  snapshot_json TEXT NOT NULL,
  actor TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "media_asset_id") REFERENCES "media_assets" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "media_asset_id", "mapping_id") REFERENCES "photo_hotspot_mappings" ("tenant_id", "media_asset_id", "id"),
  FOREIGN KEY (tenant_id,media_asset_id,from_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id),
  FOREIGN KEY (tenant_id,media_asset_id,to_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id)
);

CREATE TABLE photo_hotspot_mappings (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  placement_id TEXT NOT NULL,
  amenity_id TEXT NOT NULL,
  source_x REAL NOT NULL CHECK (source_x >= 0 AND source_x <= 1),
  source_y REAL NOT NULL CHECK (source_y >= 0 AND source_y <= 1),
  source_version_id TEXT NOT NULL,
  source_width INTEGER,
  source_height INTEGER,
  exif_orientation INTEGER NOT NULL DEFAULT 1,
  crop_left REAL,
  crop_top REAL,
  crop_width REAL,
  crop_height REAL,
  display_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  review_state TEXT NOT NULL DEFAULT 'none' CHECK (review_state IN ('none', 'pending', 'approved')),
  review_reason TEXT,
  derived_from TEXT,
  duplicate_of TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY ("tenant_id", "derived_from") REFERENCES "photo_hotspot_mappings" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "amenity_id") REFERENCES "amenities_features" ("tenant_id", "id"),
  FOREIGN KEY (tenant_id,media_asset_id,source_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id),
  FOREIGN KEY ("tenant_id", "duplicate_of") REFERENCES "photo_hotspot_mappings" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "media_asset_id", "placement_id") REFERENCES "media_placements" ("tenant_id", "media_asset_id", "id")
,
 CHECK(status<>'published' OR (review_state IN ('none','approved') AND source_width IS NOT NULL AND source_height IS NOT NULL AND source_width>0 AND source_height>0 AND exif_orientation BETWEEN 1 AND 8)),
 CHECK(exif_orientation BETWEEN 1 AND 8),
 CHECK((source_width IS NULL)=(source_height IS NULL)),
 CHECK(source_width IS NULL OR (source_width>0 AND source_height>0)),
 CHECK((crop_left IS NULL AND crop_top IS NULL AND crop_width IS NULL AND crop_height IS NULL) OR (crop_left IS NOT NULL AND crop_top IS NOT NULL AND crop_width IS NOT NULL AND crop_height IS NOT NULL AND crop_left>=0 AND crop_top>=0 AND crop_width>0 AND crop_height>0 AND source_width IS NOT NULL AND crop_left+crop_width<=source_width AND crop_top+crop_height<=source_height))
);

CREATE TABLE policies (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, type_id TEXT NOT NULL,
 name TEXT NOT NULL, slug TEXT NOT NULL, full_name TEXT, short_name TEXT,
 short_description TEXT, long_description TEXT, benefit_headline TEXT, benefit_body TEXT,
 marketing_headline TEXT, marketing_subheadline TEXT,
 image_name TEXT, image_path TEXT, icon_id TEXT,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0,
 availability_scope TEXT NOT NULL DEFAULT 'unknown' CHECK(availability_scope IN ('unknown','tenant','location')),
 cancellation_penalty_window INTEGER CHECK(cancellation_penalty_window>=0),
 cancellation_penalty_timeline_id TEXT REFERENCES "sys_time_units"(code),
 cancellation_full_forfeit_window INTEGER CHECK(cancellation_full_forfeit_window>=0),
 cancellation_full_forfeit_timeline_id TEXT REFERENCES "sys_time_units"(code),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,id,type_id),
 FOREIGN KEY(type_id) REFERENCES sys_policy_types(code),
 FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
 CHECK(type_id='rate' OR (cancellation_penalty_window IS NULL AND cancellation_penalty_timeline_id IS NULL AND cancellation_full_forfeit_window IS NULL AND cancellation_full_forfeit_timeline_id IS NULL))
);

CREATE TABLE policy_assignments (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, policy_type_id TEXT NOT NULL,
 location_id TEXT, room_type_id TEXT, rate_id TEXT,
 is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 member_only INTEGER NOT NULL DEFAULT 0 CHECK(member_only IN (0,1)),
 display_order INTEGER NOT NULL DEFAULT 0, override_priority INTEGER NOT NULL DEFAULT 0,
 booking_start_date TEXT, booking_start_time TEXT, booking_end_date TEXT, booking_end_time TEXT,
 stay_start_date TEXT, stay_start_time TEXT, stay_end_date TEXT, stay_end_time TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 FOREIGN KEY(tenant_id,policy_id,policy_type_id) REFERENCES policies(tenant_id,id,type_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id),
 CHECK(
   (is_global=1 AND location_id IS NULL AND room_type_id IS NULL AND rate_id IS NULL)
   OR (is_global=0 AND (
     (policy_type_id='property' AND location_id IS NOT NULL AND room_type_id IS NULL AND rate_id IS NULL)
     OR (policy_type_id='room_type' AND room_type_id IS NOT NULL AND location_id IS NULL AND rate_id IS NULL)
     OR (policy_type_id='rate' AND rate_id IS NOT NULL AND location_id IS NULL AND room_type_id IS NULL)
   ))
 ),
 CHECK(booking_start_date IS NULL OR booking_end_date IS NULL OR booking_start_date<=booking_end_date),
 CHECK(stay_start_date IS NULL OR stay_end_date IS NULL OR stay_start_date<=stay_end_date)
);

CREATE TABLE policy_availability_locations (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, location_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 PRIMARY KEY(tenant_id,policy_id,location_id),
 FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE published_snapshots (
 property_scope_id TEXT GENERATED ALWAYS AS (NULLIF(location_id,'')) VIRTUAL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL DEFAULT '',
  collection TEXT NOT NULL,
  version TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, location_id, collection, version),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CHECK (json_valid(payload_json)),
  CHECK (item_count >= 0)
,
 FOREIGN KEY(tenant_id,property_scope_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE rate_cards (
 tenant_id TEXT NOT NULL,
 rate_id TEXT NOT NULL,
 eyebrow TEXT,
 headline TEXT,
 description TEXT,
 cta_label TEXT,
 full_card_path TEXT CHECK(full_card_path IS NULL OR length(trim(full_card_path))>0),
 compact_card_path TEXT CHECK(compact_card_path IS NULL OR length(trim(compact_card_path))>0),
 horizontal_card_path TEXT CHECK(horizontal_card_path IS NULL OR length(trim(horizontal_card_path))>0),
 theme_id TEXT,
 desktop_overlay_position_code TEXT NOT NULL DEFAULT 'normal',
 mobile_overlay_position_code TEXT NOT NULL DEFAULT 'normal',
 is_default_theme INTEGER NOT NULL DEFAULT 0 CHECK(is_default_theme IN (0,1)),
 default_card INTEGER CHECK(default_card IN (0,1)),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,rate_id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,theme_id) REFERENCES ref_themes(tenant_id,code),
 FOREIGN KEY(desktop_overlay_position_code) REFERENCES sys_overlay_positions(code),
 FOREIGN KEY(mobile_overlay_position_code) REFERENCES sys_overlay_positions(code),
 CHECK(is_default_theme=0 OR theme_id IS NOT NULL)
);

CREATE TABLE "rates" (


 miles_from_center REAL CHECK(miles_from_center>=0),
 postal_code TEXT,
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,

  rate_product_id TEXT,

  starts_at TEXT,
  ends_at TEXT,
  member_only INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),

  long_description TEXT,
  promo_code TEXT,
  rate_access_code TEXT,
  slug TEXT,
  sort_order INTEGER,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id")
,
 CHECK(member_only IN (0,1))

,
 CHECK(status IN ('draft','published','archived'))

);

CREATE TABLE recovery_campaigns (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id), template_key TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email','booking_recovery','marketing')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), UNIQUE(tenant_id,id)
);

CREATE TABLE "ref_amenity_feature_categories" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  PRIMARY KEY (tenant_id, code),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE "ref_amenity_feature_types" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  help_description TEXT,
  examples TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  PRIMARY KEY (tenant_id, code),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE "ref_bed_configurations" (
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  source_system TEXT,
  source_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, code),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  UNIQUE (tenant_id, source_system, source_id)
);

CREATE TABLE ref_bed_types (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL, name TEXT NOT NULL,
 description TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,code), UNIQUE(tenant_id,name)
);

CREATE TABLE ref_colors (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL, name TEXT NOT NULL,
 hex_value TEXT NOT NULL CHECK(typeof(hex_value)='text' AND length(hex_value)=7 AND instr(hex_value,char(0))=0 AND hex_value GLOB '#[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]'),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,code), UNIQUE(tenant_id,name)
);

CREATE TABLE ref_font_pairs (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
 tenant_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, primary_font_code TEXT NOT NULL, secondary_font_code TEXT NOT NULL,
 PRIMARY KEY(tenant_id,code), FOREIGN KEY(tenant_id,primary_font_code) REFERENCES ref_fonts(tenant_id,code),
 FOREIGN KEY(tenant_id,secondary_font_code) REFERENCES ref_fonts(tenant_id,code)
);

CREATE TABLE ref_fonts (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL, name TEXT NOT NULL,
 css_family TEXT NOT NULL, source_uri TEXT, file_path TEXT CHECK(file_path IS NULL OR (typeof(file_path)='text' AND length(trim(file_path))>0 AND instr(file_path,char(0))=0)), fallback_font_code TEXT NOT NULL DEFAULT 'sans_serif' REFERENCES sys_websafe_fonts(code), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 PRIMARY KEY(tenant_id,code)
);

CREATE TABLE "ref_geo_rule_regions" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, rate_id TEXT NOT NULL, region_id TEXT NOT NULL REFERENCES "sys_geo_regions"(code),
 mode TEXT NOT NULL DEFAULT 'international_selected' CHECK(mode='international_selected'),
 PRIMARY KEY(tenant_id,rate_id,region_id),
 FOREIGN KEY(tenant_id,rate_id,mode) REFERENCES "ref_geo_rules"(tenant_id,rate_id,mode) ON DELETE CASCADE
);

CREATE TABLE "ref_geo_rules" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, rate_id TEXT NOT NULL,
 mode TEXT NOT NULL DEFAULT 'none' CHECK(mode IN ('none','exclude_us','exclude_north_america','international_all','international_selected')),
 PRIMARY KEY(tenant_id,rate_id), UNIQUE(tenant_id,rate_id,mode),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE "ref_match_features" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
 tenant_id TEXT NOT NULL REFERENCES tenants(id), code TEXT NOT NULL,
 name TEXT NOT NULL, evaluation_mode TEXT NOT NULL CHECK(evaluation_mode IN ('amenity','curated','derived')),
 PRIMARY KEY(tenant_id,code)
);

CREATE TABLE "ref_match_interests" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  scoring_basis TEXT NOT NULL CHECK(scoring_basis IN ('configured','feature','group')),
  PRIMARY KEY(tenant_id,code),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE "ref_outlet_types" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT,
  help_description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  PRIMARY KEY(tenant_id,code)
);

CREATE TABLE "ref_review_sources" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE "ref_room_classes" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE "ref_themes" (
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  button_color_code TEXT,
  text_color_code TEXT,
  font_pair_code TEXT,
  accent_color_code TEXT,
  slug_name TEXT GENERATED ALWAYS AS (lower(replace(trim(name), ' ', '_'))) VIRTUAL,
  button_style_code TEXT NOT NULL DEFAULT 'filled' REFERENCES sys_button_styles(code),
  border_style_code TEXT NOT NULL DEFAULT 'none' REFERENCES sys_border_styles(code),
  PRIMARY KEY(tenant_id,code),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
,
 FOREIGN KEY(tenant_id,button_color_code) REFERENCES ref_colors(tenant_id,code),
 FOREIGN KEY(tenant_id,text_color_code) REFERENCES ref_colors(tenant_id,code),
 FOREIGN KEY(tenant_id,accent_color_code) REFERENCES ref_colors(tenant_id,code),
 FOREIGN KEY(tenant_id,font_pair_code) REFERENCES ref_font_pairs(tenant_id,code)
);

CREATE TABLE "reviews" (
 location_id TEXT NOT NULL,
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  room_type_id TEXT,
  review TEXT,
  review_source TEXT,
  review_url TEXT,
  review_date TEXT,
  reviewer_name_or_handle TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(tenant_id,location_id,room_type_id) REFERENCES room_types(tenant_id,location_id,id)
,
 FOREIGN KEY(tenant_id,review_source) REFERENCES "ref_review_sources"(tenant_id,code)
,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE room_components (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  component_room_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,location_id,room_id,component_room_id),
  CHECK(room_id<>component_room_id),
  FOREIGN KEY(tenant_id,location_id,room_id) REFERENCES rooms(tenant_id,location_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id,component_room_id) REFERENCES rooms(tenant_id,location_id,id)
);

CREATE TABLE room_match_features (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  verified INTEGER NOT NULL CHECK(verified IN (0,1)),
  PRIMARY KEY(tenant_id,room_type_id,feature_key),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE
,
 FOREIGN KEY(tenant_id,feature_key) REFERENCES "ref_match_features"(tenant_id,code)
);

CREATE TABLE room_match_interest_scores (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  interest_id TEXT NOT NULL,
  score INTEGER CHECK(score BETWEEN 0 AND 5),
  priority INTEGER CHECK(priority>=0),
  match_reason TEXT,
  PRIMARY KEY(tenant_id,room_type_id,interest_id),
  CHECK(score IS NOT NULL OR priority IS NOT NULL OR match_reason IS NOT NULL),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,interest_id) REFERENCES "ref_match_interests"(tenant_id,code)
);

CREATE TABLE room_match_party_scores (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  party_type TEXT NOT NULL CHECK(party_type IN ('partner','friends','family','solo')),
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 5),
  PRIMARY KEY(tenant_id,room_type_id,party_type),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE
);

CREATE TABLE room_match_profiles (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  profile_key TEXT NOT NULL,
  card_tagline TEXT,
  card_description TEXT,
  dog_policy TEXT NOT NULL CHECK(dog_policy IN ('allowed','notAllowed','unknown')),
  age_policy TEXT NOT NULL CHECK(age_policy IN ('adultsOnly21','adult21Required','none')),
  PRIMARY KEY(tenant_id,room_type_id),
  UNIQUE(tenant_id,profile_key),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE room_type_amenities (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  amenity_id TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  excluded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, room_type_id, amenity_id),
  FOREIGN KEY ("tenant_id", "amenity_id") REFERENCES "amenities_features" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "room_type_id") REFERENCES "room_types" ("tenant_id", "id")
,
 CHECK(excluded IN (0,1)), CHECK(display_order>=0)
);

CREATE TABLE room_type_bed_types (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, bed_type_code TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0), sort_order INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,room_type_id,bed_type_code),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,bed_type_code) REFERENCES ref_bed_types(tenant_id,code)
);

CREATE TABLE room_type_groups (
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 slug TEXT,
 subheadline TEXT,
 short_description TEXT,
 long_description TEXT,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL CHECK(sort_order>=0),
  section_status TEXT NOT NULL CHECK(section_status IN ('designed','pending')),
  distance_from_lodge_feet INTEGER CHECK(distance_from_lodge_feet>=0),
  core_proximity TEXT NOT NULL DEFAULT 'unknown' CHECK(core_proximity IN ('core','near-core','away-from-core','unknown')),
  privacy_level TEXT NOT NULL DEFAULT 'unknown' CHECK(privacy_level IN ('standard','enhanced','unknown')),
  PRIMARY KEY(tenant_id,location_id,id),
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
,
 UNIQUE(tenant_id,location_id,slug)
);

CREATE TABLE room_type_name_aliases (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  alias TEXT NOT NULL,
  PRIMARY KEY(tenant_id,room_type_id,alias),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE "room_types" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 room_type_group_id TEXT,
 room_class_id TEXT,
 bed_configuration_id TEXT,
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  mews_room_category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  full_name TEXT,
  short_name TEXT,
  name_split_2 TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_statement TEXT,
  building_id TEXT,
  square_feet TEXT,
  number_of_bedrooms INTEGER,
  number_of_beds INTEGER,
  is_suite INTEGER,
  is_room INTEGER,
  number_of_units INTEGER,
  component_room INTEGER,
  active INTEGER,
  square_feet_min INTEGER CHECK(square_feet_min>0),
  square_feet_max INTEGER CHECK(square_feet_max>=square_feet_min),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "location_id", "building_id") REFERENCES "buildings" ("tenant_id", "location_id", "id"),
  CHECK (building_id IS NULL OR location_id IS NOT NULL),
  CHECK ((square_feet_min IS NULL) = (square_feet_max IS NULL))
,
 UNIQUE(tenant_id,location_id,mews_room_category_id),
 CHECK(number_of_bedrooms IS NULL OR number_of_bedrooms>=0), CHECK(number_of_beds IS NULL OR number_of_beds>=0), CHECK(number_of_units IS NULL OR number_of_units>=0)
,
 FOREIGN KEY(tenant_id,location_id,room_type_group_id) REFERENCES room_type_groups(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,room_class_id) REFERENCES ref_room_classes(tenant_id,code),
 FOREIGN KEY(tenant_id,bed_configuration_id) REFERENCES ref_bed_configurations(tenant_id,code),
 CHECK(is_suite IN (0,1)),
 CHECK(is_room IN (0,1)),
 CHECK(component_room IN (0,1)),
 CHECK(active IN (0,1))
);

CREATE TABLE rooms (
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 bed_configuration_id TEXT,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  name TEXT NOT NULL,
  inventory_kind TEXT NOT NULL CHECK(inventory_kind IN ('physical-room','component-room')),
  mews_resource_id TEXT,
  PRIMARY KEY(tenant_id,location_id,id),
  UNIQUE(tenant_id,location_id,mews_resource_id),
  FOREIGN KEY(tenant_id,location_id,room_type_id) REFERENCES room_types(tenant_id,location_id,id)
,
 FOREIGN KEY(tenant_id,bed_configuration_id) REFERENCES ref_bed_configurations(tenant_id,code)
);

CREATE TABLE saved_match_interests (
 tenant_id TEXT NOT NULL, match_id TEXT NOT NULL, interest_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 2),
 PRIMARY KEY(tenant_id,match_id,position), UNIQUE(tenant_id,match_id,interest_id),
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,interest_id) REFERENCES "ref_match_interests"(tenant_id,code)
);

CREATE TABLE saved_match_results (
 tenant_id TEXT NOT NULL, match_id TEXT NOT NULL, rank INTEGER NOT NULL CHECK(rank BETWEEN 1 AND 3),
 mews_room_category_id TEXT NOT NULL, match_reason TEXT,
 PRIMARY KEY(tenant_id,match_id,rank), UNIQUE(tenant_id,match_id,mews_room_category_id),
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE saved_match_shares (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, match_id TEXT NOT NULL,
 token_hash BLOB NOT NULL UNIQUE CHECK(length(token_hash)=32),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), expires_at TEXT NOT NULL, revoked_at TEXT,
 FOREIGN KEY(tenant_id,match_id) REFERENCES saved_room_matches(tenant_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);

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

CREATE TABLE snapshot_pointers (
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL DEFAULT '',
  collection TEXT NOT NULL,
  current_version TEXT NOT NULL,
  previous_version TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, location_id, collection),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id", "collection", "current_version") REFERENCES "published_snapshots" ("tenant_id", "location_id", "collection", "version"),
  FOREIGN KEY ("tenant_id", "location_id", "collection", "previous_version") REFERENCES "published_snapshots" ("tenant_id", "location_id", "collection", "version")
);

CREATE TABLE spaces (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, id TEXT NOT NULL,
 building_id TEXT, name TEXT NOT NULL, slug TEXT NOT NULL, description TEXT, space_type TEXT,
 mews_resource_id TEXT, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,location_id,id), UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,slug),
 UNIQUE(tenant_id,location_id,mews_resource_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id,building_id) REFERENCES buildings(tenant_id,location_id,id)
);

CREATE TABLE sys_app_copy (
 copy_key TEXT PRIMARY KEY NOT NULL,
 group_name TEXT NOT NULL DEFAULT 'General',
 portal_name TEXT NOT NULL, description TEXT,
 default_text TEXT NOT NULL DEFAULT '',
 value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
 default_icon_path TEXT,
 is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(copy_key,is_global,value_type),
 CHECK((value_type='text' AND default_icon_path IS NULL) OR (value_type='icon' AND default_text='' AND default_icon_path IS NOT NULL AND length(trim(default_icon_path))>0))
);

CREATE TABLE sys_app_settings (
 setting_key TEXT PRIMARY KEY NOT NULL,
 group_name TEXT NOT NULL DEFAULT 'General',
 portal_name TEXT NOT NULL, description TEXT,
 value_type TEXT NOT NULL CHECK(value_type IN ('boolean','string','number','json')),
 default_value TEXT NOT NULL CHECK(json_valid(default_value)),
 is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(setting_key,value_type,is_global),
 CHECK(value_type='json' OR (value_type='boolean' AND json_type(default_value) IN ('true','false')) OR (value_type='string' AND json_type(default_value)='text') OR (value_type='number' AND json_type(default_value) IN ('integer','real'))),
 CHECK(setting_key NOT LIKE 'booking.rate_geo_targeting.rate.%'),
 CHECK(setting_key NOT IN ('booking.configurable_rate_cards','booking.enable_feature_section','amenities_features.new_icon_global_default') OR (is_global=1 AND value_type='boolean')),
 CHECK(setting_key NOT IN ('booking.production_layout','booking.demo_layout') OR (is_global=1 AND value_type='string')),
 CHECK(setting_key NOT IN ('booking.member_rates','booking.rate_geo_targeting','booking.enable_demo_engine','booking.enable_event_dates_quick_selection') OR (is_global=0 AND value_type='boolean'))
);

CREATE TABLE sys_border_styles (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),

 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sys_button_styles (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),

 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "sys_geo_regions" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),

 code TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL, sort_order INTEGER NOT NULL
);

CREATE TABLE sys_overlay_positions (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),

 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "sys_policy_types" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),

  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  PRIMARY KEY (code)
);

CREATE TABLE sys_schema_fields (

  table_name TEXT NOT NULL,
  field_name TEXT NOT NULL CHECK (length(trim(field_name)) > 0),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  description TEXT,
  tooltip TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (table_name, field_name),
  FOREIGN KEY (table_name)
    REFERENCES sys_schema_tables (table_name) ON DELETE CASCADE
);

CREATE TABLE sys_schema_tables (

  table_name TEXT NOT NULL CHECK (length(trim(table_name)) > 0),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  description TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (table_name)
);

CREATE TABLE "sys_time_units" (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),

  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE
);

CREATE TABLE sys_urgency_triggers (
 trigger_key TEXT PRIMARY KEY NOT NULL,
 portal_name TEXT NOT NULL, definition TEXT NOT NULL,
 component_name TEXT NOT NULL, metric TEXT NOT NULL,
 source_kind TEXT NOT NULL,
 unit TEXT NOT NULL CHECK(unit IN ('count','rating_5','percent','minor_currency','seconds')),
 requires_lookback INTEGER NOT NULL DEFAULT 0 CHECK(requires_lookback IN (0,1)),
 requires_min_samples INTEGER NOT NULL DEFAULT 0 CHECK(requires_min_samples IN (0,1)),
 requires_threshold INTEGER NOT NULL DEFAULT 1 CHECK(requires_threshold IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 enabled INTEGER CHECK(enabled IN (0,1)),
 threshold_min REAL CHECK(threshold_min IS NULL OR (typeof(threshold_min) IN ('integer','real') AND threshold_min>=0 AND threshold_min<1e308)),
 threshold_max REAL CHECK(threshold_max IS NULL OR (typeof(threshold_max) IN ('integer','real') AND threshold_max>=0 AND threshold_max<1e308)),
 minimum_sample_count INTEGER CHECK(typeof(minimum_sample_count)='integer' AND minimum_sample_count>0 OR minimum_sample_count IS NULL),
 lookback_minutes INTEGER CHECK(typeof(lookback_minutes)='integer' AND lookback_minutes>0 OR lookback_minutes IS NULL),
 max_age_seconds INTEGER CHECK(typeof(max_age_seconds)='integer' AND max_age_seconds>0 OR max_age_seconds IS NULL),
 priority INTEGER CHECK(typeof(priority)='integer' AND priority>=0 OR priority IS NULL),
 title TEXT, description TEXT,
 CHECK(enabled IS NOT NULL AND priority IS NOT NULL),
 CHECK(threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max));

CREATE TABLE sys_websafe_fonts (
 code TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE,
 css_family TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE tenants (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE upgrades (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  description TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  audience_rule TEXT,
  room_rule TEXT,
  media_asset_id TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "media_asset_id") REFERENCES "media_assets" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id")
,
 CHECK(status IN ('draft','published','archived'))
);

CREATE TABLE urgency_trigger_locations (
 tenant_id TEXT NOT NULL, trigger_key TEXT NOT NULL, location_id TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 enabled INTEGER CHECK(enabled IN (0,1)),
 threshold_min REAL CHECK(threshold_min IS NULL OR (typeof(threshold_min) IN ('integer','real') AND threshold_min>=0 AND threshold_min<1e308)),
 threshold_max REAL CHECK(threshold_max IS NULL OR (typeof(threshold_max) IN ('integer','real') AND threshold_max>=0 AND threshold_max<1e308)),
 minimum_sample_count INTEGER CHECK(typeof(minimum_sample_count)='integer' AND minimum_sample_count>0 OR minimum_sample_count IS NULL),
 lookback_minutes INTEGER CHECK(typeof(lookback_minutes)='integer' AND lookback_minutes>0 OR lookback_minutes IS NULL),
 max_age_seconds INTEGER CHECK(typeof(max_age_seconds)='integer' AND max_age_seconds>0 OR max_age_seconds IS NULL),
 priority INTEGER CHECK(typeof(priority)='integer' AND priority>=0 OR priority IS NULL),
 title TEXT, description TEXT,
 PRIMARY KEY(tenant_id,trigger_key,location_id),
 FOREIGN KEY(tenant_id,trigger_key) REFERENCES urgency_triggers(tenant_id,trigger_key) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 CHECK(threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max));

CREATE TABLE urgency_triggers (
 tenant_id TEXT NOT NULL, trigger_key TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 enabled INTEGER CHECK(enabled IN (0,1)),
 threshold_min REAL CHECK(threshold_min IS NULL OR (typeof(threshold_min) IN ('integer','real') AND threshold_min>=0 AND threshold_min<1e308)),
 threshold_max REAL CHECK(threshold_max IS NULL OR (typeof(threshold_max) IN ('integer','real') AND threshold_max>=0 AND threshold_max<1e308)),
 minimum_sample_count INTEGER CHECK(typeof(minimum_sample_count)='integer' AND minimum_sample_count>0 OR minimum_sample_count IS NULL),
 lookback_minutes INTEGER CHECK(typeof(lookback_minutes)='integer' AND lookback_minutes>0 OR lookback_minutes IS NULL),
 max_age_seconds INTEGER CHECK(typeof(max_age_seconds)='integer' AND max_age_seconds>0 OR max_age_seconds IS NULL),
 priority INTEGER CHECK(typeof(priority)='integer' AND priority>=0 OR priority IS NULL),
 title TEXT, description TEXT,
 PRIMARY KEY(tenant_id,trigger_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(trigger_key) REFERENCES sys_urgency_triggers(trigger_key),
 CHECK(threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max));

CREATE TABLE user_locations (
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,user_id,location_id),
  FOREIGN KEY (tenant_id,user_id) REFERENCES users(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access'
    CHECK (auth_provider IN ('cloudflare_access','supabase','other')),
  external_subject TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  display_name TEXT,
  avatar_asset_id TEXT,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor','admin')),
  status TEXT NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited','active','suspended','archived')),
  is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1)),
  last_sign_in_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,auth_provider,external_subject),
  UNIQUE (tenant_id,email),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id,avatar_asset_id) REFERENCES media_assets(tenant_id,id)
);

CREATE INDEX idx_activity_locations_location ON activity_locations(tenant_id,location_id);

CREATE INDEX [idx_amenities_features_by_scope]
ON [amenities_features] (
  [tenant_id] ASC,
  [is_global] ASC,
  [active] ASC,
  [type_id] ASC,
  [category_id] ASC
);

CREATE UNIQUE INDEX [idx_amenities_features_slug]
ON [amenities_features] (
  [tenant_id] ASC,
  [slug] ASC
);

CREATE INDEX "idx_amenities_features_tenant_id_icon_id" ON "amenities_features" ("tenant_id", "icon_id");

CREATE INDEX [idx_amenities_features_tenant_sort]
ON [amenities_features] (
  [tenant_id] ASC,
  [sort_order] ASC,
  [id] ASC
);

CREATE INDEX idx_amenity_feature_locations_location ON amenity_feature_locations(tenant_id,location_id,"amenity_id");

CREATE INDEX idx_buildings_scope_sort
  ON "buildings" (tenant_id, location_id, sort_order, id);

CREATE UNIQUE INDEX "idx_buildings_tenant_id_id" ON "buildings"("tenant_id","id");

CREATE INDEX "idx_buildings_tenant_id_image_media_asset_id" ON "buildings" ("tenant_id", "image_media_asset_id");

CREATE UNIQUE INDEX idx_buildings_tenant_location_id ON buildings(tenant_id,location_id,id);

CREATE UNIQUE INDEX idx_content_items_global_slug ON content_items(tenant_id,kind,slug) WHERE location_id IS NULL;

CREATE INDEX "idx_content_items_id_current_revision_id" ON "content_items" ("id", "current_revision_id");

CREATE INDEX idx_content_items_loc_status_updated
  ON content_items (tenant_id, location_id, status, updated_at DESC, id);

CREATE UNIQUE INDEX idx_content_items_scope_kind
  ON content_items (tenant_id,location_id,id,kind);

CREATE INDEX idx_content_items_scope_kind_status_updated
  ON content_items (tenant_id, kind, status, updated_at DESC, id);

CREATE INDEX idx_content_items_scope_location_kind_status_updated
  ON content_items (tenant_id, location_id, kind, status, updated_at DESC, id);

CREATE UNIQUE INDEX "idx_content_items_tenant_id_id" ON "content_items" ("tenant_id", "id");

CREATE INDEX idx_content_items_tenant_status_updated
  ON content_items (tenant_id, status, updated_at DESC, id);

CREATE INDEX idx_content_items_wordsmith_group
  ON content_items (tenant_id, group_name, portal_name, id);

CREATE UNIQUE INDEX "idx_content_revisions_content_item_id_id" ON "content_revisions" ("content_item_id", "id");

CREATE INDEX idx_events_scope_status_starts ON events(tenant_id,location_id,status,display_flag,starts_at,id);

CREATE INDEX idx_events_venue_building ON events(tenant_id,venue_building_id);

CREATE INDEX idx_events_venue_outlet ON events(tenant_id,venue_outlet_id);

CREATE INDEX idx_extras_status_sort ON extras (tenant_id,status,sort_order,id);

CREATE UNIQUE INDEX idx_extras_tenant_id ON extras (tenant_id,id);

CREATE INDEX idx_guest_consent_latest ON guest_consent_events(tenant_id,contact_id,purpose,occurred_at DESC,id);

CREATE INDEX idx_icon_locations_location ON "icon_locations"(tenant_id,location_id,icon_id);

CREATE INDEX idx_icons_by_category ON icons(tenant_id,category,is_global,status,name);

CREATE UNIQUE INDEX idx_icons_by_hash ON icons(tenant_id,svg_hash);

CREATE UNIQUE INDEX idx_icons_by_normalized_hash ON icons(tenant_id,normalized_svg_hash);

CREATE UNIQUE INDEX idx_locations_tenant_id
  ON locations (tenant_id, id);

CREATE INDEX idx_media_aliases_asset
  ON media_aliases (media_asset_id, alias_type);

CREATE INDEX idx_media_assets_scope_kind ON media_assets(tenant_id,location_id,kind,id);

CREATE INDEX idx_media_assets_tenant_kind ON media_assets(tenant_id,kind,id);

CREATE INDEX idx_media_assets_tenant_status ON media_assets(tenant_id,status);

CREATE INDEX idx_media_placements_activity_id ON media_placements(tenant_id,activity_id) WHERE "activity_id" IS NOT NULL;

CREATE INDEX idx_media_placements_amenity_id ON media_placements(tenant_id,amenity_id) WHERE "amenity_id" IS NOT NULL;

CREATE INDEX idx_media_placements_building_id ON media_placements(tenant_id,building_id) WHERE "building_id" IS NOT NULL;

CREATE INDEX idx_media_placements_content_item_id ON media_placements(tenant_id,content_item_id) WHERE "content_item_id" IS NOT NULL;

CREATE INDEX idx_media_placements_event_id ON media_placements(tenant_id,event_id) WHERE "event_id" IS NOT NULL;

CREATE INDEX idx_media_placements_extra_id ON media_placements(tenant_id,extra_id) WHERE "extra_id" IS NOT NULL;

CREATE INDEX idx_media_placements_location_id ON media_placements(tenant_id,location_id) WHERE "location_id" IS NOT NULL;

CREATE INDEX idx_media_placements_outlet_id ON media_placements(tenant_id,outlet_id) WHERE "outlet_id" IS NOT NULL;

CREATE INDEX idx_media_placements_policy_id ON media_placements(tenant_id,policy_id) WHERE "policy_id" IS NOT NULL;

CREATE INDEX idx_media_placements_rate_card_id ON media_placements(tenant_id,rate_card_id) WHERE "rate_card_id" IS NOT NULL;

CREATE INDEX idx_media_placements_room_type_id ON media_placements(tenant_id,room_type_id) WHERE "room_type_id" IS NOT NULL;

CREATE INDEX idx_media_placements_upgrade_id ON media_placements(tenant_id,upgrade_id) WHERE "upgrade_id" IS NOT NULL;

CREATE INDEX idx_media_revisions_asset
  ON media_revisions (tenant_id, media_asset_id, created_at DESC);

CREATE INDEX "idx_media_revisions_media_asset_id_from_version_id" ON "media_revisions" ("media_asset_id", "from_version_id");

CREATE INDEX "idx_media_revisions_media_asset_id_to_version_id" ON "media_revisions" ("media_asset_id", "to_version_id");

CREATE INDEX idx_media_revisions_tenant_action
  ON media_revisions (tenant_id, action, created_at DESC);

CREATE UNIQUE INDEX "idx_outlets_tenant_id_id" ON "outlets"("tenant_id","id");

CREATE UNIQUE INDEX "idx_outlets_tenant_id_location_id_id" ON "outlets"("tenant_id","location_id","id");

CREATE INDEX "idx_photo_hotspot_deletions_tenant_id_media_asset_id_mapping_id" ON "photo_hotspot_deletions" ("tenant_id", "media_asset_id", "mapping_id");

CREATE INDEX "idx_photo_hotspot_drafts_tenant_id_media_asset_id_mapping_id" ON "photo_hotspot_drafts" ("tenant_id", "media_asset_id", "mapping_id");

CREATE INDEX idx_photo_hotspot_mapping_revisions_asset
  ON photo_hotspot_mapping_revisions (tenant_id, media_asset_id, to_version_id);

CREATE INDEX idx_photo_hotspot_mapping_revisions_mapping
  ON photo_hotspot_mapping_revisions (tenant_id, mapping_id, created_at DESC);

CREATE INDEX "idx_photo_hotspot_mapping_revisions_media_asset_id_from_version_id" ON "photo_hotspot_mapping_revisions" ("media_asset_id", "from_version_id");

CREATE INDEX "idx_photo_hotspot_mapping_revisions_media_asset_id_to_version_id" ON "photo_hotspot_mapping_revisions" ("media_asset_id", "to_version_id");

CREATE INDEX "idx_photo_hotspot_mapping_revisions_tenant_id_media_asset_id_mapping_id" ON "photo_hotspot_mapping_revisions" ("tenant_id", "media_asset_id", "mapping_id");

CREATE INDEX idx_photo_hotspot_mappings_duplicate
  ON photo_hotspot_mappings (tenant_id, duplicate_of);

CREATE INDEX "idx_photo_hotspot_mappings_media_asset_id_source_version_id" ON "photo_hotspot_mappings" ("media_asset_id", "source_version_id");

CREATE INDEX idx_photo_hotspot_mappings_tenant_amenity
  ON photo_hotspot_mappings (tenant_id, amenity_id);

CREATE UNIQUE INDEX idx_photo_hotspot_mappings_tenant_id
  ON photo_hotspot_mappings (tenant_id, id);

CREATE INDEX "idx_photo_hotspot_mappings_tenant_id_derived_from" ON "photo_hotspot_mappings" ("tenant_id", "derived_from");

CREATE UNIQUE INDEX "idx_photo_hotspot_mappings_tenant_id_media_asset_id_id" ON "photo_hotspot_mappings" ("tenant_id", "media_asset_id", "id");

CREATE INDEX idx_photo_hotspot_mappings_tenant_media
  ON photo_hotspot_mappings (tenant_id, media_asset_id, placement_id, status, display_order);

CREATE INDEX idx_photo_hotspot_mappings_tenant_review
  ON photo_hotspot_mappings (tenant_id, review_state, status);

CREATE INDEX idx_policies_icon ON policies(tenant_id,icon_id);

CREATE INDEX idx_policies_tenant_slug ON policies(tenant_id,slug);

CREATE INDEX idx_policies_type ON policies(tenant_id,type_id,active,sort_order);

CREATE UNIQUE INDEX idx_policy_assignments_global ON policy_assignments(tenant_id,policy_id) WHERE is_global=1;

CREATE INDEX idx_policy_assignments_location ON policy_assignments(tenant_id,location_id,enabled,override_priority DESC,display_order);

CREATE INDEX idx_policy_assignments_policy ON policy_assignments(tenant_id,policy_id,policy_type_id);

CREATE UNIQUE INDEX idx_policy_assignments_property ON policy_assignments(tenant_id,policy_id,location_id) WHERE location_id IS NOT NULL;

CREATE UNIQUE INDEX idx_policy_assignments_rate ON policy_assignments(tenant_id,policy_id,rate_id) WHERE rate_id IS NOT NULL;

CREATE INDEX idx_policy_assignments_rate_lookup ON policy_assignments(tenant_id,rate_id,enabled,override_priority DESC,display_order);

CREATE INDEX idx_policy_assignments_room ON policy_assignments(tenant_id,room_type_id,enabled,override_priority DESC,display_order);

CREATE UNIQUE INDEX idx_policy_assignments_room_type ON policy_assignments(tenant_id,policy_id,room_type_id) WHERE room_type_id IS NOT NULL;

CREATE INDEX idx_policy_availability_locations_location ON policy_availability_locations(tenant_id,location_id);

CREATE INDEX idx_published_snapshots_lookup
  ON published_snapshots (tenant_id, location_id, collection, created_at DESC);

CREATE UNIQUE INDEX idx_rates_tenant_id ON "rates" (tenant_id, id);

CREATE INDEX "idx_rates_tenant_id_location_id" ON "rates" ("tenant_id", "location_id");

CREATE INDEX "idx_reviews_room" ON reviews(tenant_id,location_id,room_type_id);

CREATE INDEX idx_room_components_component ON room_components(tenant_id,location_id,component_room_id);

CREATE INDEX [idx_room_type_amenities_amenities_features]
ON [room_type_amenities] (
  [amenity_id] ASC
);

CREATE INDEX idx_room_type_amenities_room_order
  ON room_type_amenities (room_type_id, display_order);

CREATE INDEX "idx_room_type_amenities_tenant_id_amenity_id" ON "room_type_amenities" ("tenant_id", "amenity_id");

CREATE INDEX idx_room_types_scope_sort
  ON "room_types" (tenant_id, location_id, sort_order, id);

CREATE UNIQUE INDEX idx_room_types_tenant_id
  ON "room_types" (tenant_id, id);

CREATE INDEX "idx_room_types_tenant_id_location_id_building_id" ON "room_types" ("tenant_id", "location_id", "building_id");

CREATE UNIQUE INDEX idx_room_types_tenant_location_id ON room_types(tenant_id,location_id,id);

CREATE INDEX idx_rooms_room_type ON rooms(tenant_id,location_id,room_type_id);

CREATE INDEX "idx_snapshot_pointers_tenant_id_location_id_collection_current_version" ON "snapshot_pointers" ("tenant_id", "location_id", "collection", "current_version");

CREATE INDEX "idx_snapshot_pointers_tenant_id_location_id_collection_previous_version" ON "snapshot_pointers" ("tenant_id", "location_id", "collection", "previous_version");

CREATE INDEX idx_sys_schema_fields_display_order
  ON sys_schema_fields (table_name, sort_order, field_name);

CREATE UNIQUE INDEX "idx_upgrades_tenant_id_id" ON "upgrades"("tenant_id","id");

CREATE INDEX "idx_upgrades_tenant_id_location_id" ON "upgrades" ("tenant_id", "location_id");

CREATE INDEX "idx_upgrades_tenant_id_media_asset_id" ON "upgrades" ("tenant_id", "media_asset_id");

CREATE INDEX idx_upgrades_tenant_status_created
  ON upgrades (tenant_id, status, created_at);

CREATE INDEX idx_user_locations_location ON user_locations(tenant_id,location_id,user_id);

CREATE INDEX idx_users_tenant_status_role ON users(tenant_id,status,role,email);

CREATE INDEX ix_app_copy_definition ON app_copy(copy_key,is_global,value_type);

CREATE INDEX ix_app_copy_locations_icon ON app_copy_locations(tenant_id,icon_id) WHERE icon_id IS NOT NULL;

CREATE INDEX ix_app_settings_definition ON app_settings(setting_key,value_type,is_global);

CREATE INDEX ix_audit_logs_tenant_created_at ON audit_logs(tenant_id,created_at DESC);

CREATE INDEX "ix_fk_amenities_features_tenant_id_category_id" ON "amenities_features"("tenant_id","category_id");

CREATE INDEX "ix_fk_amenities_features_tenant_id_type_id" ON "amenities_features"("tenant_id","type_id");

CREATE INDEX "ix_fk_analytics_events_tenant_id_location_id_session_id_cart_id" ON "analytics_events"("tenant_id","location_id","session_id","cart_id");

CREATE INDEX "ix_fk_app_copy_locations_tenant_id_location_id" ON "app_copy_locations"("tenant_id","location_id");

CREATE INDEX "ix_fk_app_copy_tenant_id_amenities_features_id" ON "app_copy"("tenant_id","amenity_id");

CREATE INDEX "ix_fk_app_copy_tenant_id_icon_id" ON "app_copy"("tenant_id","icon_id");

CREATE INDEX "ix_fk_app_settings_locations_tenant_id_location_id" ON "app_settings_locations"("tenant_id","location_id");

CREATE INDEX "ix_fk_app_settings_locations_tenant_id_setting_id_value_type_global_flag" ON "app_settings_locations"("tenant_id","setting_id","value_type","global_flag");

CREATE INDEX "ix_fk_app_settings_tenant_id_amenities_features_id" ON "app_settings"("tenant_id","amenity_id");

CREATE INDEX "ix_fk_app_settings_tenant_id_icon_id" ON "app_settings"("tenant_id","icon_id");

CREATE INDEX "ix_fk_booking_recovery_tokens_tenant_id_cart_id" ON "booking_recovery_tokens"("tenant_id","cart_id");

CREATE INDEX "ix_fk_content_section_items_tenant_id_location_id_content_item_id_content_kind" ON "content_section_items"("tenant_id","location_id","content_item_id","content_kind");

CREATE INDEX "ix_fk_content_sections_tenant_id_location_id_settings_content_id_settings_kind" ON "content_sections"("tenant_id","location_id","settings_content_id","settings_kind");

CREATE INDEX "ix_fk_editorial_entity_links_tenant_id_content_item_id_kind" ON "editorial_entity_links"("tenant_id","content_item_id","kind");

CREATE INDEX "ix_fk_email_captures_tenant_id_contact_id" ON "email_captures"("tenant_id","contact_id");

CREATE INDEX "ix_fk_email_captures_tenant_id_session_id" ON "email_captures"("tenant_id","session_id");

CREATE INDEX "ix_fk_events_tenant_id_onsite_location_id_venue_building_id" ON "events"("tenant_id","onsite_location_id","venue_building_id");

CREATE INDEX "ix_fk_events_tenant_id_onsite_location_id_venue_outlet_id" ON "events"("tenant_id","onsite_location_id","venue_outlet_id");

CREATE INDEX "ix_fk_guest_consent_events_tenant_id_session_id" ON "guest_consent_events"("tenant_id","session_id");

CREATE INDEX "ix_fk_guest_email_deliveries_tenant_id_campaign_id" ON "guest_email_deliveries"("tenant_id","campaign_id");

CREATE INDEX "ix_fk_guest_email_deliveries_tenant_id_cart_id" ON "guest_email_deliveries"("tenant_id","cart_id");

CREATE INDEX "ix_fk_guest_email_deliveries_tenant_id_contact_id" ON "guest_email_deliveries"("tenant_id","contact_id");

CREATE INDEX "ix_fk_guest_email_deliveries_tenant_id_match_id" ON "guest_email_deliveries"("tenant_id","match_id");

CREATE INDEX "ix_fk_guest_sessions_tenant_id_contact_id" ON "guest_sessions"("tenant_id","contact_id");

CREATE INDEX "ix_fk_location_extras_tenant_id_extra_id" ON "location_extras"("tenant_id","extra_id");

CREATE INDEX "ix_fk_match_feature_amenities_tenant_id_amenity_id" ON "match_feature_amenities"("tenant_id","amenity_id");

CREATE INDEX "ix_fk_media_aliases_tenant_id_media_asset_id" ON "media_aliases"("tenant_id","media_asset_id");

CREATE INDEX "ix_fk_media_assets_tenant_id_id_current_version_id" ON "media_assets"("tenant_id","id","current_version_id");

CREATE INDEX "ix_fk_media_revisions_tenant_id_media_asset_id_from_version_id" ON "media_revisions"("tenant_id","media_asset_id","from_version_id");

CREATE INDEX "ix_fk_media_revisions_tenant_id_media_asset_id_to_version_id" ON "media_revisions"("tenant_id","media_asset_id","to_version_id");

CREATE INDEX "ix_fk_outlets_tenant_id_image_media_asset_id" ON "outlets"("tenant_id","image_media_asset_id");

CREATE INDEX "ix_fk_outlets_tenant_id_outlet_type_id" ON "outlets"("tenant_id","outlet_type_id");

CREATE INDEX "ix_fk_photo_hotspot_deletions_tenant_id_mapping_id" ON "photo_hotspot_deletions"("tenant_id","mapping_id");

CREATE INDEX "ix_fk_photo_hotspot_drafts_tenant_id_mapping_id" ON "photo_hotspot_drafts"("tenant_id","mapping_id");

CREATE INDEX "ix_fk_photo_hotspot_mapping_revisions_tenant_id_media_asset_id_from_version_id" ON "photo_hotspot_mapping_revisions"("tenant_id","media_asset_id","from_version_id");

CREATE INDEX "ix_fk_photo_hotspot_mappings_tenant_id_media_asset_id_source_version_id" ON "photo_hotspot_mappings"("tenant_id","media_asset_id","source_version_id");

CREATE INDEX "ix_fk_policies_cancellation_full_forfeit_timeline_id" ON "policies"("cancellation_full_forfeit_timeline_id");

CREATE INDEX "ix_fk_policies_cancellation_penalty_timeline_id" ON "policies"("cancellation_penalty_timeline_id");

CREATE INDEX "ix_fk_ref_geo_rule_regions_region_id" ON "ref_geo_rule_regions"("region_id");

CREATE INDEX "ix_fk_ref_geo_rule_regions_tenant_id_rate_id_mode" ON "ref_geo_rule_regions"("tenant_id","rate_id","mode");

CREATE INDEX "ix_fk_reviews_tenant_id_review_source" ON "reviews"("tenant_id","review_source");

CREATE INDEX "ix_fk_room_match_features_tenant_id_feature_key" ON "room_match_features"("tenant_id","feature_key");

CREATE INDEX "ix_fk_room_match_interest_scores_tenant_id_interest_id" ON "room_match_interest_scores"("tenant_id","interest_id");

CREATE INDEX "ix_fk_saved_match_interests_tenant_id_interest_id" ON "saved_match_interests"("tenant_id","interest_id");

CREATE INDEX "ix_fk_saved_match_shares_tenant_id_match_id" ON "saved_match_shares"("tenant_id","match_id");

CREATE INDEX "ix_fk_saved_room_matches_tenant_id_location_id_session_id" ON "saved_room_matches"("tenant_id","location_id","session_id");

CREATE INDEX "ix_fk_spaces_tenant_id_location_id_building_id" ON "spaces"("tenant_id","location_id","building_id");

CREATE INDEX ix_instagram_posts_feed ON instagram_posts(tenant_id,location_id,status,sort_order);

CREATE INDEX ix_instagram_posts_image ON instagram_posts(tenant_id,image_asset_id) WHERE image_asset_id IS NOT NULL;

CREATE INDEX ix_locations_tenant_status ON locations(tenant_id,status);

CREATE INDEX "ix_own_content_items_id_working_revision_id" ON "content_items"("id","working_revision_id");

CREATE INDEX "ix_own_extras_tenant_id_icon_media_asset_id" ON "extras"("tenant_id","icon_media_asset_id");

CREATE INDEX "ix_own_media_placements_tenant_id_group_location_id_room_type_group_id" ON "media_placements"("tenant_id","group_location_id","room_type_group_id") WHERE "room_type_group_id" IS NOT NULL;

CREATE INDEX "ix_own_rate_cards_desktop_overlay_position_code" ON "rate_cards"("desktop_overlay_position_code");

CREATE INDEX "ix_own_rate_cards_mobile_overlay_position_code" ON "rate_cards"("mobile_overlay_position_code");

CREATE INDEX "ix_own_rate_cards_tenant_id_theme_id" ON "rate_cards"("tenant_id","theme_id");

CREATE INDEX ix_policies_type ON policies(type_id);

CREATE INDEX ix_ref_fonts_fallback ON ref_fonts(fallback_font_code);

CREATE INDEX ix_reviews_property_status ON reviews(tenant_id,location_id,status);

CREATE INDEX ix_room_types_tenant_location_status ON room_types(tenant_id,location_id,status);

CREATE INDEX "ix_std_published_snapshots_tenant_id_property_scope_id" ON "published_snapshots"("tenant_id","property_scope_id");

CREATE INDEX "ix_std_ref_font_pairs_tenant_id_primary_font_code" ON "ref_font_pairs"("tenant_id","primary_font_code");

CREATE INDEX "ix_std_ref_font_pairs_tenant_id_secondary_font_code" ON "ref_font_pairs"("tenant_id","secondary_font_code");

CREATE INDEX "ix_std_ref_themes_border_style_code" ON "ref_themes"("border_style_code");

CREATE INDEX "ix_std_ref_themes_button_style_code" ON "ref_themes"("button_style_code");

CREATE INDEX "ix_std_ref_themes_tenant_id_accent_color_code" ON "ref_themes"("tenant_id","accent_color_code");

CREATE INDEX "ix_std_ref_themes_tenant_id_button_color_code" ON "ref_themes"("tenant_id","button_color_code");

CREATE INDEX "ix_std_ref_themes_tenant_id_font_pair_code" ON "ref_themes"("tenant_id","font_pair_code");

CREATE INDEX "ix_std_ref_themes_tenant_id_text_color_code" ON "ref_themes"("tenant_id","text_color_code");

CREATE INDEX "ix_std_room_type_bed_types_tenant_id_bed_type_code" ON "room_type_bed_types"("tenant_id","bed_type_code");

CREATE INDEX "ix_std_room_types_tenant_id_bed_configuration_id" ON "room_types"("tenant_id","bed_configuration_id");

CREATE INDEX "ix_std_room_types_tenant_id_location_id_room_type_group_id" ON "room_types"("tenant_id","location_id","room_type_group_id");

CREATE INDEX "ix_std_room_types_tenant_id_room_class_id" ON "room_types"("tenant_id","room_class_id");

CREATE INDEX "ix_std_rooms_tenant_id_bed_configuration_id" ON "rooms"("tenant_id","bed_configuration_id");

CREATE INDEX ix_urgency_trigger_locations_location ON urgency_trigger_locations(tenant_id,location_id);

CREATE INDEX ix_users_avatar_asset ON users(tenant_id,avatar_asset_id) WHERE avatar_asset_id IS NOT NULL;

CREATE UNIQUE INDEX "uq_content_items_tenant_id_id_kind" ON "content_items"("tenant_id","id","kind");

CREATE UNIQUE INDEX uq_editorial_entity_activity ON editorial_entity_links(tenant_id,activity_id) WHERE activity_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_amenity ON editorial_entity_links(tenant_id,amenity_id) WHERE amenity_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_building ON editorial_entity_links(tenant_id,building_id) WHERE building_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_copy ON editorial_entity_links(tenant_id,copy_id) WHERE copy_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_event ON editorial_entity_links(tenant_id,event_id) WHERE event_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_extra ON editorial_entity_links(tenant_id,extra_id) WHERE extra_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_icon ON editorial_entity_links(tenant_id,icon_id) WHERE icon_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_location ON editorial_entity_links(tenant_id,location_id) WHERE location_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_outlet ON editorial_entity_links(tenant_id,outlet_id) WHERE outlet_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_policy_definition ON editorial_entity_links(tenant_id,policy_definition_id) WHERE policy_definition_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_rate ON editorial_entity_links(tenant_id,rate_id) WHERE rate_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_rate_theme ON editorial_entity_links(tenant_id,rate_theme_id) WHERE rate_theme_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_room_type ON editorial_entity_links(tenant_id,room_type_id) WHERE room_type_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_room_type_group ON editorial_entity_links(tenant_id,group_location_id,room_type_group_id) WHERE room_type_group_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_setting ON editorial_entity_links(tenant_id,setting_id) WHERE setting_id IS NOT NULL;

CREATE UNIQUE INDEX uq_editorial_entity_upgrade ON editorial_entity_links(tenant_id,upgrade_id) WHERE upgrade_id IS NOT NULL;

CREATE UNIQUE INDEX uq_rate_cards_default_theme ON rate_cards(tenant_id) WHERE is_default_theme=1;

CREATE VIEW configurable_rate_cards AS
 SELECT c.*, r.location_id,
        COALESCE(c.theme_id, fallback.theme_id) AS effective_theme_id
 FROM rate_cards c
 JOIN rates r ON r.tenant_id=c.tenant_id AND r.id=c.rate_id
 JOIN effective_app_settings s ON s.tenant_id=c.tenant_id
    AND s.setting_key='booking.configurable_rate_cards'
    AND s.enabled=1 AND s.is_global=1 AND s.value_type='boolean'
    AND json_extract(s.value,'$')=1
 LEFT JOIN rate_cards fallback ON fallback.tenant_id=c.tenant_id AND fallback.is_default_theme=1;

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

CREATE VIEW effective_app_copy AS
 SELECT t.id AS tenant_id,s.copy_key,s.group_name,s.portal_name,s.description,s.default_text,s.is_global,s.sort_order,s.value_type,s.default_icon_path,
 a.id AS copy_id, COALESCE(NULLIF(trim(a.custom_text),''),s.default_text) AS effective_text,
 a.amenity_id,a.icon_id
 FROM tenants t CROSS JOIN sys_app_copy s
 LEFT JOIN app_copy a ON a.tenant_id=t.id AND a.copy_key=s.copy_key;

CREATE VIEW effective_app_copy_locations AS
 SELECT l.tenant_id,l.id AS location_id,s.copy_key,s.group_name,s.portal_name,s.description,s.default_text,s.is_global,s.sort_order,s.value_type,s.default_icon_path,
 COALESCE(NULLIF(trim(o.custom_text),''),s.effective_text) AS effective_text,s.copy_id,s.amenity_id,
 CASE WHEN s.value_type='icon' THEN COALESCE(
  (SELECT i.id FROM icons i WHERE i.tenant_id=l.tenant_id AND i.id=o.icon_id AND i.status='active' AND (i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=l.tenant_id AND il.icon_id=i.id AND il.location_id=l.id))),
  (SELECT i.id FROM icons i WHERE i.tenant_id=l.tenant_id AND i.id=s.icon_id AND i.status='active' AND (i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=l.tenant_id AND il.icon_id=i.id AND il.location_id=l.id)))) ELSE s.icon_id END AS icon_id
 FROM locations l JOIN effective_app_copy s ON s.tenant_id=l.tenant_id
 LEFT JOIN app_copy_locations o ON o.tenant_id=l.tenant_id AND o.location_id=l.id AND o.copy_id=s.copy_id AND s.is_global=0;

CREATE VIEW effective_app_settings AS
 SELECT t.id AS tenant_id, s.setting_key, s.group_name,s.portal_name,s.description,
 s.value_type,s.default_value,s.is_global, a.id AS setting_id,
 COALESCE(a.value,s.default_value) AS value, COALESCE(a.enabled,1) AS enabled,
 a.amenity_id,a.icon_id
 FROM tenants t CROSS JOIN sys_app_settings s
 LEFT JOIN app_settings a ON a.tenant_id=t.id AND a.setting_key=s.setting_key;

CREATE VIEW effective_app_settings_locations AS
 SELECT l.tenant_id,l.id AS location_id,s.setting_key,s.value_type,s.is_global,
 CASE WHEN o.enabled=1 THEN o.value ELSE s.value END AS value,
 s.enabled AS enabled
 FROM locations l JOIN effective_app_settings s ON s.tenant_id=l.tenant_id
 LEFT JOIN app_settings_locations o ON o.tenant_id=l.tenant_id AND o.location_id=l.id
 AND o.setting_id=s.setting_id AND s.is_global=0;

CREATE VIEW effective_urgency_trigger_locations AS WITH resolved AS (SELECT l.tenant_id,l.id AS location_id,s.trigger_key,s.portal_name,s.definition,s.component_name,s.metric,s.source_kind,s.unit,s.requires_lookback,s.requires_min_samples,s.requires_threshold,COALESCE(o.enabled,a.enabled,s.enabled) AS requested_enabled,COALESCE(o.threshold_min,a.threshold_min,s.threshold_min) AS threshold_min,COALESCE(o.threshold_max,a.threshold_max,s.threshold_max) AS threshold_max,COALESCE(o.minimum_sample_count,a.minimum_sample_count,s.minimum_sample_count) AS minimum_sample_count,COALESCE(o.lookback_minutes,a.lookback_minutes,s.lookback_minutes) AS lookback_minutes,COALESCE(o.max_age_seconds,a.max_age_seconds,s.max_age_seconds) AS max_age_seconds,COALESCE(o.priority,a.priority,s.priority) AS priority,COALESCE(o.title,a.title,s.title) AS title,COALESCE(o.description,a.description,s.description) AS description FROM locations l CROSS JOIN sys_urgency_triggers s LEFT JOIN urgency_triggers a ON a.tenant_id=l.tenant_id AND a.trigger_key=s.trigger_key LEFT JOIN urgency_trigger_locations o ON o.tenant_id=l.tenant_id AND o.trigger_key=s.trigger_key AND o.location_id=l.id), checked AS (SELECT resolved.*, CASE WHEN (threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max)
 AND (requires_threshold=0 OR threshold_min IS NOT NULL OR threshold_max IS NOT NULL)
 AND (requires_lookback=0 OR lookback_minutes IS NOT NULL)
 AND (requires_min_samples=0 OR minimum_sample_count IS NOT NULL)
 AND (unit NOT IN ('rating_5','percent') OR (COALESCE(threshold_min,0)<=CASE unit WHEN 'rating_5' THEN 5 ELSE 100 END AND COALESCE(threshold_max,0)<=CASE unit WHEN 'rating_5' THEN 5 ELSE 100 END))
 AND (unit NOT IN ('count','minor_currency','seconds') OR ((threshold_min IS NULL OR threshold_min=CAST(threshold_min AS INTEGER)) AND (threshold_max IS NULL OR threshold_max=CAST(threshold_max AS INTEGER)))) THEN 1 ELSE 0 END AS configuration_valid FROM resolved) SELECT checked.*, CASE WHEN requested_enabled=1 AND configuration_valid=1 THEN 1 ELSE 0 END AS enabled FROM checked;

CREATE VIEW effective_urgency_triggers AS WITH resolved AS (SELECT t.id AS tenant_id,s.trigger_key,s.portal_name,s.definition,s.component_name,s.metric,s.source_kind,s.unit,s.requires_lookback,s.requires_min_samples,s.requires_threshold,COALESCE(a.enabled,s.enabled) AS requested_enabled,COALESCE(a.threshold_min,s.threshold_min) AS threshold_min,COALESCE(a.threshold_max,s.threshold_max) AS threshold_max,COALESCE(a.minimum_sample_count,s.minimum_sample_count) AS minimum_sample_count,COALESCE(a.lookback_minutes,s.lookback_minutes) AS lookback_minutes,COALESCE(a.max_age_seconds,s.max_age_seconds) AS max_age_seconds,COALESCE(a.priority,s.priority) AS priority,COALESCE(a.title,s.title) AS title,COALESCE(a.description,s.description) AS description FROM tenants t CROSS JOIN sys_urgency_triggers s LEFT JOIN urgency_triggers a ON a.tenant_id=t.id AND a.trigger_key=s.trigger_key), checked AS (SELECT resolved.*, CASE WHEN (threshold_min IS NULL OR threshold_max IS NULL OR threshold_min<=threshold_max)
 AND (requires_threshold=0 OR threshold_min IS NOT NULL OR threshold_max IS NOT NULL)
 AND (requires_lookback=0 OR lookback_minutes IS NOT NULL)
 AND (requires_min_samples=0 OR minimum_sample_count IS NOT NULL)
 AND (unit NOT IN ('rating_5','percent') OR (COALESCE(threshold_min,0)<=CASE unit WHEN 'rating_5' THEN 5 ELSE 100 END AND COALESCE(threshold_max,0)<=CASE unit WHEN 'rating_5' THEN 5 ELSE 100 END))
 AND (unit NOT IN ('count','minor_currency','seconds') OR ((threshold_min IS NULL OR threshold_min=CAST(threshold_min AS INTEGER)) AND (threshold_max IS NULL OR threshold_max=CAST(threshold_max AS INTEGER)))) THEN 1 ELSE 0 END AS configuration_valid FROM resolved) SELECT checked.*, CASE WHEN requested_enabled=1 AND configuration_valid=1 THEN 1 ELSE 0 END AS enabled FROM checked;

CREATE VIEW event_recurrence_violations AS
 SELECT w.tenant_id,w.event_id,w.weekday FROM event_recurrence_weekdays w JOIN events e ON e.tenant_id=w.tenant_id AND e.id=w.event_id WHERE e.recurrence_type='one_time';

CREATE VIEW global_scope_violations AS
 SELECT l.tenant_id,'amenity' AS entity_type,l.amenity_id AS entity_id,l.location_id FROM amenity_feature_locations l JOIN amenities_features a ON a.tenant_id=l.tenant_id AND a.id=l.amenity_id WHERE a.is_global=1
 UNION ALL SELECT l.tenant_id,'icon',l.icon_id,l.location_id FROM icon_locations l JOIN icons i ON i.tenant_id=l.tenant_id AND i.id=l.icon_id WHERE i.is_global=1
 UNION ALL SELECT l.tenant_id,'user',l.user_id,l.location_id FROM user_locations l JOIN users u ON u.tenant_id=l.tenant_id AND u.id=l.user_id WHERE u.is_global=1;

CREATE VIEW icon_links AS
 SELECT tenant_id,icon_id,'amenities_features' AS target_table,id AS target_id FROM amenities_features WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'policies',id FROM policies WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_copy',id FROM app_copy WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_settings',id FROM app_settings WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_copy_locations',json_array(copy_id,location_id) FROM app_copy_locations WHERE icon_id IS NOT NULL;

CREATE VIEW policy_assignment_scope_violations AS
SELECT a.id AS assignment_id,a.tenant_id,a.policy_id
FROM policy_assignments a
JOIN policies p ON p.tenant_id=a.tenant_id AND p.id=a.policy_id
LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
WHERE p.availability_scope='location' AND
 (a.is_global=1 OR NOT EXISTS(
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
   AND l.location_id=COALESCE(a.location_id,rt.location_id,r.location_id)));

CREATE VIEW policy_definition_scope_violations AS
 SELECT l.tenant_id,l.policy_id,l.location_id FROM policy_availability_locations l JOIN policies p ON p.tenant_id=l.tenant_id AND p.id=l.policy_id WHERE p.availability_scope<>'location';

CREATE VIEW published_hotspot_violations AS
 SELECT h.tenant_id,h.id FROM photo_hotspot_mappings h WHERE h.status='published' AND NOT EXISTS(
 SELECT 1 FROM media_placements p JOIN room_type_amenities r ON r.tenant_id=p.tenant_id AND r.room_type_id=p.room_type_id
 WHERE p.tenant_id=h.tenant_id AND p.id=h.placement_id AND p.media_asset_id=h.media_asset_id AND p.excluded=0 AND r.amenity_id=h.amenity_id AND r.excluded=0);

CREATE VIEW room_amenity_scope_violations AS
 SELECT r.tenant_id,r.room_type_id,r.amenity_id FROM room_type_amenities r JOIN room_types t ON t.tenant_id=r.tenant_id AND t.id=r.room_type_id
 JOIN amenities_features a ON a.tenant_id=r.tenant_id AND a.id=r.amenity_id
 WHERE a.is_global=0 AND NOT EXISTS(SELECT 1 FROM amenity_feature_locations l WHERE l.tenant_id=r.tenant_id AND l.amenity_id=r.amenity_id AND l.location_id=t.location_id AND l.enabled=1);

CREATE VIEW room_component_violations AS
 WITH RECURSIVE paths(tenant_id,location_id,root_id,child_id) AS (
 SELECT tenant_id,location_id,room_id,component_room_id FROM room_components
 UNION SELECT p.tenant_id,p.location_id,p.root_id,r.component_room_id FROM paths p JOIN room_components r ON r.tenant_id=p.tenant_id AND r.location_id=p.location_id AND r.room_id=p.child_id
 )
 SELECT tenant_id,location_id,root_id AS room_id,'cycle' AS reason FROM paths WHERE root_id=child_id
 UNION SELECT c.tenant_id,c.location_id,c.room_id,'physical_parent' FROM room_components c JOIN rooms r ON r.tenant_id=c.tenant_id AND r.location_id=c.location_id AND r.id=c.room_id WHERE r.inventory_kind<>'component-room';

CREATE VIEW room_type_group_buildings AS
 SELECT DISTINCT tenant_id,location_id,room_type_group_id AS group_id,building_id FROM room_types
 WHERE room_type_group_id IS NOT NULL AND building_id IS NOT NULL;
