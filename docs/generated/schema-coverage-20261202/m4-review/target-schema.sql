-- M4 proposed clean schema; review only; no seed records or deployment migration.
CREATE TABLE activities (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL,
 full_name TEXT, short_name TEXT, short_description TEXT, long_description TEXT,
 benefit_headline TEXT, benefit_body TEXT, marketing_headline TEXT, marketing_subheadline TEXT,
 image_name TEXT, image_path TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,slug), FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE activity_locations (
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
  updated_at TEXT,
  is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
  icon_id TEXT,
  full_name TEXT,
  marketing_headline TEXT,
  marketing_subheadline TEXT,
  auto_include_in_rooms INTEGER CHECK(auto_include_in_rooms IN (0,1)),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id,type_id) REFERENCES "amenity_feature_types"(tenant_id,id),
  FOREIGN KEY (tenant_id,category_id) REFERENCES "amenity_feature_categories"(tenant_id,id),
  UNIQUE (tenant_id,id),
  FOREIGN KEY ("tenant_id", "icon_id") REFERENCES "icons" ("tenant_id", "id")
);

CREATE TABLE "amenity_feature_categories" (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE amenity_feature_locations (
  tenant_id TEXT NOT NULL,
  "amenity_feature_id" TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json)),
  PRIMARY KEY(tenant_id,"amenity_feature_id",location_id),
  FOREIGN KEY(tenant_id,"amenity_feature_id") REFERENCES "amenities_features"(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE "amenity_feature_types" (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  help_description TEXT,
  examples TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE amenity_registry_revisions (
 tenant_id TEXT PRIMARY KEY NOT NULL REFERENCES tenants(id),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0)
);

CREATE TABLE analytics_daily (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, day TEXT NOT NULL CHECK(date(day) IS NOT NULL AND day=date(day)),
 metric TEXT NOT NULL, currency TEXT NOT NULL DEFAULT '' CHECK(currency='' OR length(currency)=3),
 value REAL NOT NULL, updated_at TEXT NOT NULL DEFAULT(datetime('now')),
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
 FOREIGN KEY(tenant_id,location_id,cart_id) REFERENCES booking_carts(tenant_id,location_id,id) ON DELETE CASCADE,
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(occurred_at))
,
 FOREIGN KEY(tenant_id,location_id,session_id,cart_id) REFERENCES booking_carts(tenant_id,location_id,session_id,id),
 CHECK(cart_id IS NULL OR session_id IS NOT NULL), CHECK(observed_amount_minor IS NULL OR currency IS NOT NULL)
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

CREATE TABLE "audit_logs" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT,
  actor TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE "bed_types" (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  source_system TEXT,
  source_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  UNIQUE (tenant_id, source_system, source_id)
);

CREATE TABLE booking_cart_extras (
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, mews_product_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
 PRIMARY KEY(tenant_id,cart_id,mews_product_id),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE booking_cart_rooms (
 tenant_id TEXT NOT NULL, cart_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position>=1),
 mews_room_category_id TEXT NOT NULL, mews_rate_id TEXT, adults INTEGER NOT NULL CHECK(adults>=1), children INTEGER NOT NULL DEFAULT 0 CHECK(children>=0),
 PRIMARY KEY(tenant_id,cart_id,position),
 FOREIGN KEY(tenant_id,cart_id) REFERENCES booking_carts(tenant_id,id) ON DELETE CASCADE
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
,
 UNIQUE(tenant_id,location_id,session_id,id)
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

CREATE TABLE "buildings" (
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
  status TEXT,
  image_media_asset_id TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "image_media_asset_id") REFERENCES "media_assets" ("tenant_id", "id")
);

CREATE TABLE "content_item_pointers" (
  tenant_id TEXT NOT NULL,
  content_item_id TEXT NOT NULL,
  working_revision_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, content_item_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "content_item_id") REFERENCES "content_items" ("tenant_id", "id"),
  FOREIGN KEY ("content_item_id", "working_revision_id") REFERENCES "content_revisions" ("content_item_id", "id")
);

CREATE TABLE content_items (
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
 FOREIGN KEY(tenant_id,rate_theme_id) REFERENCES rate_card_themes(tenant_id,id),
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
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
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
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 expires_at TEXT NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,contact_id) REFERENCES guest_contacts(tenant_id,id),
 CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at)>julianday(created_at))
);

CREATE TABLE "icon_locations" (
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

CREATE TABLE location_extras (
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,location_id,extra_id),
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY (tenant_id,extra_id) REFERENCES extras(tenant_id,id)
);

CREATE TABLE "location_publications" (
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  state_source TEXT NOT NULL DEFAULT 'import'
    CHECK (state_source IN ('backfill', 'import', 'editor')),
  source_snapshot_date TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, location_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE TABLE locations (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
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
 tenant_id TEXT NOT NULL, feature_key TEXT NOT NULL, amenity_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_key,amenity_id),
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id)
);

CREATE TABLE match_feature_definitions (
 tenant_id TEXT NOT NULL REFERENCES tenants(id), feature_key TEXT NOT NULL,
 name TEXT NOT NULL, evaluation_mode TEXT NOT NULL CHECK(evaluation_mode IN ('amenity','curated','derived')),
 PRIMARY KEY(tenant_id,feature_key)
);

CREATE TABLE match_interests (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  scoring_basis TEXT NOT NULL CHECK(scoring_basis IN ('configured','feature','group')),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE media_aliases (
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
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY (tenant_id,id,current_version_id) REFERENCES media_versions(tenant_id,media_asset_id,id)
);

CREATE TABLE media_placements (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 room_type_id TEXT,
 extra_id TEXT,
 building_id TEXT,
 location_id TEXT,
 rate_id TEXT,
 amenity_id TEXT,
 outlet_id TEXT,
 event_id TEXT,
 policy_id TEXT,
 activity_id TEXT,
 content_item_id TEXT,
 upgrade_id TEXT,
 target_table TEXT GENERATED ALWAYS AS (CASE WHEN room_type_id IS NOT NULL THEN 'room_types' WHEN extra_id IS NOT NULL THEN 'extras' WHEN building_id IS NOT NULL THEN 'buildings' WHEN location_id IS NOT NULL THEN 'locations' WHEN rate_id IS NOT NULL THEN 'rates' WHEN amenity_id IS NOT NULL THEN 'amenities_features' WHEN outlet_id IS NOT NULL THEN 'outlets' WHEN event_id IS NOT NULL THEN 'events' WHEN policy_id IS NOT NULL THEN 'policies' WHEN activity_id IS NOT NULL THEN 'activities' WHEN content_item_id IS NOT NULL THEN 'content_items' WHEN upgrade_id IS NOT NULL THEN 'upgrades' END) VIRTUAL,
 target_id TEXT GENERATED ALWAYS AS (COALESCE(room_type_id,extra_id,building_id,location_id,rate_id,amenity_id,outlet_id,event_id,policy_id,activity_id,content_item_id,upgrade_id)) VIRTUAL,
 placement_type TEXT NOT NULL CHECK(length(trim(placement_type))>0),
 alt_text_override TEXT, caption_override TEXT, description_override TEXT,
 display_order INTEGER NOT NULL DEFAULT 0 CHECK(display_order>=0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')), excluded INTEGER NOT NULL DEFAULT 0 CHECK(excluded IN (0,1)),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,media_asset_id,id),
 UNIQUE(tenant_id,target_table,target_id,placement_type,media_asset_id),
 UNIQUE(tenant_id,target_table,target_id,placement_type,display_order),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id),
 FOREIGN KEY(tenant_id,extra_id) REFERENCES extras(tenant_id,id),
 FOREIGN KEY(tenant_id,building_id) REFERENCES buildings(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id),
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
 FOREIGN KEY(tenant_id,event_id) REFERENCES events(tenant_id,id),
 FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id),
 FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id),
 FOREIGN KEY(tenant_id,content_item_id) REFERENCES content_items(tenant_id,id),
 FOREIGN KEY(tenant_id,upgrade_id) REFERENCES upgrades(tenant_id,id),
 CHECK((room_type_id IS NOT NULL)+(extra_id IS NOT NULL)+(building_id IS NOT NULL)+(location_id IS NOT NULL)+(rate_id IS NOT NULL)+(amenity_id IS NOT NULL)+(outlet_id IS NOT NULL)+(event_id IS NOT NULL)+(policy_id IS NOT NULL)+(activity_id IS NOT NULL)+(content_item_id IS NOT NULL)+(upgrade_id IS NOT NULL)=1)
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

CREATE TABLE media_version_files (
 version_id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 delivery_provider TEXT, provider_file_id TEXT, provider_version TEXT,
 sha256 TEXT CHECK(sha256 IS NULL OR (length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-fA-F]*')),
 phash TEXT, exif_orientation INTEGER CHECK(exif_orientation BETWEEN 1 AND 8),
 byte_size INTEGER CHECK(byte_size>=0), mime_type TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,delivery_provider,provider_file_id,provider_version),
 UNIQUE(tenant_id,media_asset_id,version_id),
 FOREIGN KEY(tenant_id,media_asset_id,version_id) REFERENCES media_versions(tenant_id,media_asset_id,id),
 CHECK(provider_file_id IS NULL OR delivery_provider IS NOT NULL),
 CHECK(provider_version IS NULL OR provider_file_id IS NOT NULL)
);

CREATE TABLE media_versions (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL, media_asset_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), source_system TEXT, source_external_id TEXT, source_url TEXT,
 width INTEGER CHECK(width>0), height INTEGER CHECK(height>0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(media_asset_id,version), UNIQUE(media_asset_id,id),
 UNIQUE(tenant_id,media_asset_id,id),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id)
);

CREATE TABLE mews_reference_sync (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL,
 reference_type TEXT NOT NULL CHECK(reference_type IN ('hotel','rate_group','rate','product','room_category','age_category','resource')),
 reference_id TEXT NOT NULL CHECK(length(trim(reference_id))>0),
 reference_name TEXT, source_updated_at TEXT, synced_at TEXT NOT NULL,
 reconciled_at TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
 PRIMARY KEY(tenant_id,location_id,reference_type,reference_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE outlet_types (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  name TEXT,
  help_description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  PRIMARY KEY(tenant_id,id)
);

CREATE TABLE outlets (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  outlet_name TEXT,
  short_name TEXT,
  slug TEXT,
  status TEXT,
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
  FOREIGN KEY(tenant_id,outlet_type_id) REFERENCES outlet_types(tenant_id,id),
  FOREIGN KEY(tenant_id,image_media_asset_id) REFERENCES media_assets(tenant_id,id)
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
 cancellation_penalty_timeline_id TEXT REFERENCES policy_timeline(id),
 cancellation_full_forfeit_window INTEGER CHECK(cancellation_full_forfeit_window>=0),
 cancellation_full_forfeit_timeline_id TEXT REFERENCES policy_timeline(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,id,type_id),
 FOREIGN KEY(tenant_id,type_id) REFERENCES policy_types(tenant_id,id),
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
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT,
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
 tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, location_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 PRIMARY KEY(tenant_id,policy_id,location_id),
 FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE policy_timeline (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE
);

CREATE TABLE policy_types (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL CHECK (id IN ('property','room_type','rate')),
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE published_snapshots (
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
);

CREATE TABLE rate_card_configuration (
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  theme_id TEXT,
  default_card INTEGER CHECK(default_card IN (0,1)),
  desktop_overlay_position TEXT,
  mobile_overlay_position TEXT,
  miles_from_center REAL CHECK(miles_from_center>=0),
  postal_code TEXT,
  PRIMARY KEY(tenant_id,rate_id),
  FOREIGN KEY(tenant_id,rate_id) REFERENCES "rates"(tenant_id,id),
  FOREIGN KEY(tenant_id,theme_id) REFERENCES rate_card_themes(tenant_id,id)
);

CREATE TABLE rate_card_themes (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  button_color TEXT,
  text_color TEXT,
  rate_font TEXT,
  accent_color TEXT,
  slug_name TEXT GENERATED ALWAYS AS (lower(replace(trim(name), ' ', '_'))) VIRTUAL,
  button_style TEXT NOT NULL DEFAULT 'Filled' CHECK (button_style IN ('Filled','Outline')),
  font_family_name TEXT,
  font_family_css_value TEXT,
  upload_font_family TEXT,
  fallback_font_names TEXT,
  fallback_font_css_value TEXT,
  upload_fallback_font TEXT,
  border_options TEXT NOT NULL DEFAULT 'None' CHECK (border_options IN ('None','Single Solid Line','Double Solid Line')),
  desktop_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK (desktop_overlay_position IN ('Low','Normal','High')),
  mobile_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK (mobile_overlay_position IN ('Low','Normal','High')),
  is_default_theme INTEGER NOT NULL DEFAULT 0 CHECK (is_default_theme IN (0,1)),
  UNIQUE(tenant_id,id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE rate_geo_regions (
 id TEXT PRIMARY KEY NOT NULL CHECK(id IN ('europe','asia','mexico','canada','united_states')),
 name TEXT NOT NULL, sort_order INTEGER NOT NULL
);

CREATE TABLE rate_geo_rule_regions (
 tenant_id TEXT NOT NULL, rate_id TEXT NOT NULL, region_id TEXT NOT NULL REFERENCES rate_geo_regions(id),
 mode TEXT NOT NULL DEFAULT 'international_selected' CHECK(mode='international_selected'),
 PRIMARY KEY(tenant_id,rate_id,region_id),
 FOREIGN KEY(tenant_id,rate_id,mode) REFERENCES rate_geo_rules(tenant_id,rate_id,mode) ON DELETE CASCADE
);

CREATE TABLE rate_geo_rules (
 tenant_id TEXT NOT NULL, rate_id TEXT NOT NULL,
 mode TEXT NOT NULL DEFAULT 'none' CHECK(mode IN ('none','exclude_us','exclude_north_america','international_all','international_selected')),
 PRIMARY KEY(tenant_id,rate_id), UNIQUE(tenant_id,rate_id,mode),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE "rates" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  headline TEXT,
  description TEXT,
  rate_product_id TEXT,
  cta_label TEXT,
  starts_at TEXT,
  ends_at TEXT,
  member_only INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  eyebrow TEXT,
  long_description TEXT,
  promo_code TEXT,
  rate_access_code TEXT,
  slug TEXT,
  sort_order INTEGER,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id")
);

CREATE TABLE recovery_campaigns (
 id TEXT PRIMARY KEY NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id), template_key TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email','booking_recovery','marketing')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','archived')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), UNIQUE(tenant_id,id)
);

CREATE TABLE review_sources (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,name),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE room_classes (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,name),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE room_components (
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
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  feature_key TEXT NOT NULL CHECK(feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom')),
  verified INTEGER NOT NULL CHECK(verified IN (0,1)),
  PRIMARY KEY(tenant_id,room_type_id,feature_key),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE
,
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key)
);

CREATE TABLE room_match_interest_scores (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  interest_id TEXT NOT NULL,
  score INTEGER CHECK(score BETWEEN 0 AND 5),
  priority INTEGER CHECK(priority>=0),
  match_reason TEXT,
  PRIMARY KEY(tenant_id,room_type_id,interest_id),
  CHECK(score IS NOT NULL OR priority IS NOT NULL OR match_reason IS NOT NULL),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,interest_id) REFERENCES match_interests(tenant_id,id)
);

CREATE TABLE room_match_party_scores (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  party_type TEXT NOT NULL CHECK(party_type IN ('partner','friends','family','solo')),
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 5),
  PRIMARY KEY(tenant_id,room_type_id,party_type),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE
);

CREATE TABLE room_match_profiles (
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
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  amenity_id TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  excluded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_type_id, amenity_id),
  FOREIGN KEY ("tenant_id", "amenity_id") REFERENCES "amenities_features" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "room_type_id") REFERENCES "room_types" ("tenant_id", "id")
,
 CHECK(excluded IN (0,1)), CHECK(display_order>=0)
);

CREATE TABLE room_type_bed_configurations (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  bed_type_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,room_type_id),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,bed_type_id) REFERENCES bed_types(tenant_id,id)
);

CREATE TABLE room_type_beds (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  bed_type_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, room_type_id, bed_type_id),
  FOREIGN KEY (tenant_id, room_type_id) REFERENCES "room_types" (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, bed_type_id) REFERENCES "bed_types" (tenant_id, id)
);

CREATE TABLE room_type_classes (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  room_class_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,room_type_id),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,room_class_id) REFERENCES room_classes(tenant_id,id)
);

CREATE TABLE room_type_group_buildings (
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  building_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,location_id,group_id,building_id),
  FOREIGN KEY(tenant_id,location_id,group_id) REFERENCES room_type_groups(tenant_id,location_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id,building_id) REFERENCES buildings(tenant_id,location_id,id)
);

CREATE TABLE room_type_group_memberships (
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,location_id,room_type_id),
  FOREIGN KEY(tenant_id,location_id,room_type_id) REFERENCES room_types(tenant_id,location_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id,group_id) REFERENCES room_type_groups(tenant_id,location_id,id)
);

CREATE TABLE room_type_groups (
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
);

CREATE TABLE room_type_name_aliases (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  alias TEXT NOT NULL,
  PRIMARY KEY(tenant_id,room_type_id,alias),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE "room_type_publications" (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  state_source TEXT NOT NULL DEFAULT 'import'
    CHECK (state_source IN ('backfill', 'import', 'editor')),
  source_snapshot_date TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, room_type_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, room_type_id) REFERENCES "room_types" (tenant_id, id)
);

CREATE TABLE room_type_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  review TEXT,
  review_source TEXT,
  review_url TEXT,
  review_date TEXT,
  reviewer_name_or_handle TEXT,
  status TEXT CHECK(status IN ('draft','published','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT,
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES "room_types"(tenant_id,id)
,
 FOREIGN KEY(tenant_id,review_source) REFERENCES review_sources(tenant_id,id)
);

CREATE TABLE "room_types" (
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
);

CREATE TABLE rooms (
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

CREATE TABLE schema_fields (
  tenant_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  field_name TEXT NOT NULL CHECK (length(trim(field_name)) > 0),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  description TEXT,
  tooltip TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, table_name, field_name),
  FOREIGN KEY (tenant_id, table_name)
    REFERENCES schema_tables (tenant_id, table_name) ON DELETE CASCADE
);

CREATE TABLE schema_tables (
  tenant_id TEXT NOT NULL,
  table_name TEXT NOT NULL CHECK (length(trim(table_name)) > 0),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  description TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, table_name),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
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
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(tenant_id,location_id,id), UNIQUE(tenant_id,id), UNIQUE(tenant_id,location_id,slug),
 UNIQUE(tenant_id,location_id,mews_resource_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
 FOREIGN KEY(tenant_id,location_id,building_id) REFERENCES buildings(tenant_id,location_id,id)
);

CREATE TABLE tenants (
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
);

CREATE TABLE user_locations (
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
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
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

CREATE INDEX idx_amenity_feature_locations_location ON amenity_feature_locations(tenant_id,location_id,"amenity_feature_id");

CREATE INDEX idx_buildings_scope_sort
  ON "buildings" (tenant_id, location_id, sort_order, id);

CREATE UNIQUE INDEX "idx_buildings_tenant_id_id" ON "buildings"("tenant_id","id");

CREATE INDEX "idx_buildings_tenant_id_image_media_asset_id" ON "buildings" ("tenant_id", "image_media_asset_id");

CREATE UNIQUE INDEX idx_buildings_tenant_location_id ON buildings(tenant_id,location_id,id);

CREATE INDEX "idx_content_item_pointers_content_item_id_working_revision_id" ON "content_item_pointers" ("content_item_id", "working_revision_id");

CREATE INDEX idx_content_item_pointers_working
  ON "content_item_pointers" (tenant_id, working_revision_id);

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

CREATE INDEX [idx_location_publications_status]
ON [location_publications] (
  [tenant_id] ASC,
  [status] ASC
);

CREATE UNIQUE INDEX idx_locations_tenant_id
  ON locations (tenant_id, id);

CREATE INDEX idx_media_aliases_asset
  ON media_aliases (media_asset_id, alias_type);

CREATE INDEX idx_media_assets_scope_kind ON media_assets(tenant_id,location_id,kind,id);

CREATE INDEX idx_media_assets_tenant_kind ON media_assets(tenant_id,kind,id);

CREATE INDEX idx_media_assets_tenant_status ON media_assets(tenant_id,status);

CREATE INDEX idx_media_placements_activity_id ON media_placements(tenant_id,activity_id);

CREATE INDEX idx_media_placements_amenity_id ON media_placements(tenant_id,amenity_id);

CREATE INDEX idx_media_placements_building_id ON media_placements(tenant_id,building_id);

CREATE INDEX idx_media_placements_content_item_id ON media_placements(tenant_id,content_item_id);

CREATE INDEX idx_media_placements_event_id ON media_placements(tenant_id,event_id);

CREATE INDEX idx_media_placements_extra_id ON media_placements(tenant_id,extra_id);

CREATE INDEX idx_media_placements_location_id ON media_placements(tenant_id,location_id);

CREATE INDEX idx_media_placements_outlet_id ON media_placements(tenant_id,outlet_id);

CREATE INDEX idx_media_placements_policy_id ON media_placements(tenant_id,policy_id);

CREATE INDEX idx_media_placements_rate_id ON media_placements(tenant_id,rate_id);

CREATE INDEX idx_media_placements_room_type_id ON media_placements(tenant_id,room_type_id);

CREATE INDEX idx_media_placements_upgrade_id ON media_placements(tenant_id,upgrade_id);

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

CREATE UNIQUE INDEX idx_rate_card_themes_default ON rate_card_themes(tenant_id) WHERE is_default_theme=1;

CREATE UNIQUE INDEX idx_rates_tenant_id ON "rates" (tenant_id, id);

CREATE INDEX "idx_rates_tenant_id_location_id" ON "rates" ("tenant_id", "location_id");

CREATE INDEX idx_room_components_component ON room_components(tenant_id,location_id,component_room_id);

CREATE INDEX [idx_room_type_amenities_amenities_features]
ON [room_type_amenities] (
  [amenity_id] ASC
);

CREATE INDEX idx_room_type_amenities_room_order
  ON room_type_amenities (room_type_id, display_order);

CREATE INDEX "idx_room_type_amenities_tenant_id_amenity_id" ON "room_type_amenities" ("tenant_id", "amenity_id");

CREATE INDEX "idx_room_type_amenities_tenant_id_room_type_id" ON "room_type_amenities" ("tenant_id", "room_type_id");

CREATE INDEX idx_room_type_beds_by_type
  ON room_type_beds (tenant_id, bed_type_id, room_type_id);

CREATE INDEX idx_room_type_group_memberships_group ON room_type_group_memberships(tenant_id,location_id,group_id);

CREATE INDEX idx_room_type_publications_status
  ON "room_type_publications" (tenant_id, status);

CREATE INDEX idx_room_type_reviews_room
  ON room_type_reviews (tenant_id,room_type_id);

CREATE INDEX idx_room_types_scope_sort
  ON "room_types" (tenant_id, location_id, sort_order, id);

CREATE UNIQUE INDEX idx_room_types_tenant_id
  ON "room_types" (tenant_id, id);

CREATE INDEX "idx_room_types_tenant_id_location_id_building_id" ON "room_types" ("tenant_id", "location_id", "building_id");

CREATE UNIQUE INDEX idx_room_types_tenant_location_id ON room_types(tenant_id,location_id,id);

CREATE INDEX idx_rooms_room_type ON rooms(tenant_id,location_id,room_type_id);

CREATE INDEX idx_schema_fields_display_order
  ON schema_fields (tenant_id, table_name, sort_order, field_name);

CREATE INDEX "idx_snapshot_pointers_tenant_id_location_id_collection_current_version" ON "snapshot_pointers" ("tenant_id", "location_id", "collection", "current_version");

CREATE INDEX "idx_snapshot_pointers_tenant_id_location_id_collection_previous_version" ON "snapshot_pointers" ("tenant_id", "location_id", "collection", "previous_version");

CREATE UNIQUE INDEX "idx_upgrades_tenant_id_id" ON "upgrades"("tenant_id","id");

CREATE INDEX "idx_upgrades_tenant_id_location_id" ON "upgrades" ("tenant_id", "location_id");

CREATE INDEX "idx_upgrades_tenant_id_media_asset_id" ON "upgrades" ("tenant_id", "media_asset_id");

CREATE INDEX idx_upgrades_tenant_status_created
  ON upgrades (tenant_id, status, created_at);

CREATE INDEX idx_user_locations_location ON user_locations(tenant_id,location_id,user_id);

CREATE INDEX idx_users_tenant_status_role ON users(tenant_id,status,role,email);

CREATE INDEX "ix_fk_amenities_features_tenant_id_category_id" ON "amenities_features"("tenant_id","category_id");

CREATE INDEX "ix_fk_amenities_features_tenant_id_type_id" ON "amenities_features"("tenant_id","type_id");

CREATE INDEX "ix_fk_analytics_events_tenant_id_location_id_cart_id" ON "analytics_events"("tenant_id","location_id","cart_id");

CREATE INDEX "ix_fk_analytics_events_tenant_id_location_id_session_id_cart_id" ON "analytics_events"("tenant_id","location_id","session_id","cart_id");

CREATE INDEX "ix_fk_app_copy_locations_tenant_id_location_id" ON "app_copy_locations"("tenant_id","location_id");

CREATE INDEX "ix_fk_app_copy_tenant_id_amenities_features_id" ON "app_copy"("tenant_id","amenities_features_id");

CREATE INDEX "ix_fk_app_copy_tenant_id_icon_id" ON "app_copy"("tenant_id","icon_id");

CREATE INDEX "ix_fk_app_settings_locations_tenant_id_location_id" ON "app_settings_locations"("tenant_id","location_id");

CREATE INDEX "ix_fk_app_settings_locations_tenant_id_setting_id_value_type_global_flag" ON "app_settings_locations"("tenant_id","setting_id","value_type","global_flag");

CREATE INDEX "ix_fk_app_settings_tenant_id_amenities_features_id" ON "app_settings"("tenant_id","amenities_features_id");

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

CREATE INDEX "ix_fk_rate_card_configuration_tenant_id_theme_id" ON "rate_card_configuration"("tenant_id","theme_id");

CREATE INDEX "ix_fk_rate_geo_rule_regions_region_id" ON "rate_geo_rule_regions"("region_id");

CREATE INDEX "ix_fk_rate_geo_rule_regions_tenant_id_rate_id_mode" ON "rate_geo_rule_regions"("tenant_id","rate_id","mode");

CREATE INDEX "ix_fk_room_match_features_tenant_id_feature_key" ON "room_match_features"("tenant_id","feature_key");

CREATE INDEX "ix_fk_room_match_interest_scores_tenant_id_interest_id" ON "room_match_interest_scores"("tenant_id","interest_id");

CREATE INDEX "ix_fk_room_type_bed_configurations_tenant_id_bed_type_id" ON "room_type_bed_configurations"("tenant_id","bed_type_id");

CREATE INDEX "ix_fk_room_type_classes_tenant_id_room_class_id" ON "room_type_classes"("tenant_id","room_class_id");

CREATE INDEX "ix_fk_room_type_group_buildings_tenant_id_location_id_building_id" ON "room_type_group_buildings"("tenant_id","location_id","building_id");

CREATE INDEX "ix_fk_room_type_reviews_tenant_id_review_source" ON "room_type_reviews"("tenant_id","review_source");

CREATE INDEX "ix_fk_saved_match_interests_tenant_id_interest_id" ON "saved_match_interests"("tenant_id","interest_id");

CREATE INDEX "ix_fk_saved_match_shares_tenant_id_match_id" ON "saved_match_shares"("tenant_id","match_id");

CREATE INDEX "ix_fk_saved_room_matches_tenant_id_location_id_session_id" ON "saved_room_matches"("tenant_id","location_id","session_id");

CREATE INDEX "ix_fk_spaces_tenant_id_location_id_building_id" ON "spaces"("tenant_id","location_id","building_id");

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

CREATE VIEW icon_links AS
 SELECT tenant_id,icon_id,'amenities_features' AS target_table,id AS target_id FROM amenities_features WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'policies',id FROM policies WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_copy',id FROM app_copy WHERE icon_id IS NOT NULL
 UNION ALL SELECT tenant_id,icon_id,'app_settings',id FROM app_settings WHERE icon_id IS NOT NULL;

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

CREATE TRIGGER amenities_features_icon_validate_insert BEFORE INSERT ON "amenities_features"
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER amenities_features_icon_validate_update BEFORE UPDATE OF icon_id ON "amenities_features"
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER amenity_feature_global_clears_locations AFTER UPDATE OF is_global ON "amenities_features"
WHEN NEW.is_global=1
BEGIN DELETE FROM amenity_feature_locations WHERE tenant_id=NEW.tenant_id AND "amenity_feature_id"=NEW.id; END;

CREATE TRIGGER amenity_feature_locations_guard_insert BEFORE INSERT ON amenity_feature_locations
WHEN (SELECT is_global FROM "amenities_features" WHERE tenant_id=NEW.tenant_id AND id=NEW."amenity_feature_id")=1
BEGIN SELECT RAISE(ABORT,'global_feature_cannot_have_locations'); END;

CREATE TRIGGER amenity_feature_locations_guard_update BEFORE UPDATE ON amenity_feature_locations
WHEN (SELECT is_global FROM "amenities_features" WHERE tenant_id=NEW.tenant_id AND id=NEW."amenity_feature_id")=1
BEGIN SELECT RAISE(ABORT,'global_feature_cannot_have_locations'); END;

CREATE TRIGGER bool_rates_insert BEFORE INSERT ON rates
WHEN NEW.member_only NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_rates_update BEFORE UPDATE OF member_only ON rates
WHEN NEW.member_only NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_type_amenities_insert BEFORE INSERT ON room_type_amenities
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_type_amenities_update BEFORE UPDATE OF excluded ON room_type_amenities
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_types_insert BEFORE INSERT ON room_types
WHEN NEW.is_suite NOT IN (0,1) OR NEW.is_room NOT IN (0,1) OR NEW.component_room NOT IN (0,1) OR NEW.active NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_types_update BEFORE UPDATE OF is_suite,is_room,component_room,active ON room_types
WHEN NEW.is_suite NOT IN (0,1) OR NEW.is_room NOT IN (0,1) OR NEW.component_room NOT IN (0,1) OR NEW.active NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER building_image_asset_tenant_update BEFORE UPDATE OF tenant_id ON media_assets WHEN EXISTS (SELECT 1 FROM "buildings" WHERE image_media_asset_id=OLD.id AND tenant_id<>NEW.tenant_id) BEGIN SELECT RAISE(ABORT,'Building image must belong to same tenant'); END;

CREATE TRIGGER building_image_same_tenant_insert BEFORE INSERT ON "buildings" WHEN NEW.image_media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets WHERE id=NEW.image_media_asset_id AND tenant_id=NEW.tenant_id) BEGIN SELECT RAISE(ABORT,'Building image must belong to same tenant'); END;

CREATE TRIGGER building_image_same_tenant_update BEFORE UPDATE OF image_media_asset_id,tenant_id ON "buildings" WHEN NEW.image_media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets WHERE id=NEW.image_media_asset_id AND tenant_id=NEW.tenant_id) BEGIN SELECT RAISE(ABORT,'Building image must belong to same tenant'); END;

CREATE TRIGGER content_items_owner_scope_update BEFORE UPDATE OF location_id ON content_items
WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links l WHERE l.tenant_id=OLD.tenant_id AND l.content_item_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER editorial_building_owner_location_update BEFORE UPDATE OF location_id ON buildings
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND building_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER editorial_entity_scope_insert BEFORE INSERT ON editorial_entity_links
WHEN NOT EXISTS(SELECT 1 FROM content_items i WHERE i.tenant_id=NEW.tenant_id AND i.id=NEW.content_item_id AND i.location_id IS (CASE NEW.kind WHEN 'location' THEN NEW.location_id WHEN 'room_type_group' THEN NEW.group_location_id WHEN 'building' THEN (SELECT location_id FROM buildings WHERE tenant_id=NEW.tenant_id AND id=NEW.building_id) WHEN 'room_type' THEN (SELECT location_id FROM room_types WHERE tenant_id=NEW.tenant_id AND id=NEW.room_type_id) WHEN 'rate' THEN (SELECT location_id FROM rates WHERE tenant_id=NEW.tenant_id AND id=NEW.rate_id) WHEN 'outlet' THEN (SELECT location_id FROM outlets WHERE tenant_id=NEW.tenant_id AND id=NEW.outlet_id) WHEN 'event' THEN (SELECT location_id FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id) WHEN 'upgrade' THEN (SELECT location_id FROM upgrades WHERE tenant_id=NEW.tenant_id AND id=NEW.upgrade_id) ELSE NULL END))
BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_mismatch'); END;

CREATE TRIGGER editorial_event_owner_location_update BEFORE UPDATE OF location_id ON events
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND event_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER editorial_outlet_owner_location_update BEFORE UPDATE OF location_id ON outlets
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND outlet_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER editorial_rate_owner_location_update BEFORE UPDATE OF location_id ON rates
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND rate_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER editorial_room_type_owner_location_update BEFORE UPDATE OF location_id ON room_types
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND room_type_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER editorial_structured_create BEFORE INSERT ON content_items
WHEN NEW.status='published' AND NEW.kind IN ('location','building','room_type','room_type_group','amenity','policy_definition','activity','rate','extra','outlet','event','upgrade','icon','rate_theme','setting','copy')
BEGIN SELECT RAISE(ABORT,'create_draft_and_link_owner_first'); END;

CREATE TRIGGER editorial_structured_owner_delete BEFORE DELETE ON editorial_entity_links
WHEN EXISTS(SELECT 1 FROM content_items i WHERE i.tenant_id=OLD.tenant_id AND i.id=OLD.content_item_id AND i.status='published')
BEGIN SELECT RAISE(ABORT,'archive_structured_content_first'); END;

CREATE TRIGGER editorial_structured_owner_update BEFORE UPDATE ON editorial_entity_links
BEGIN SELECT RAISE(ABORT,'replace_editorial_owner_link'); END;

CREATE TRIGGER editorial_structured_publish BEFORE UPDATE OF status,current_revision_id ON content_items
WHEN NEW.status='published' AND NEW.kind IN ('location','building','room_type','room_type_group','amenity','policy_definition','activity','rate','extra','outlet','event','upgrade','icon','rate_theme','setting','copy')
 AND NOT EXISTS(SELECT 1 FROM editorial_entity_links l WHERE l.tenant_id=NEW.tenant_id AND l.content_item_id=NEW.id AND l.kind=NEW.kind)
BEGIN SELECT RAISE(ABORT,'structured_content_owner_required'); END;

CREATE TRIGGER editorial_upgrade_owner_location_update BEFORE UPDATE OF location_id ON upgrades
    WHEN NEW.location_id IS NOT OLD.location_id AND EXISTS(SELECT 1 FROM editorial_entity_links WHERE tenant_id=OLD.tenant_id AND upgrade_id=OLD.id)
    BEGIN SELECT RAISE(ABORT,'editorial_owner_scope_immutable'); END;

CREATE TRIGGER event_weekdays_one_time_insert BEFORE INSERT ON event_recurrence_weekdays
WHEN EXISTS(SELECT 1 FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id AND recurrence_type='one_time')
BEGIN SELECT RAISE(ABORT,'one_time_event_has_no_weekdays'); END;

CREATE TRIGGER event_weekdays_one_time_update BEFORE UPDATE ON event_recurrence_weekdays
WHEN EXISTS(SELECT 1 FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id AND recurrence_type='one_time')
BEGIN SELECT RAISE(ABORT,'one_time_event_has_no_weekdays'); END;

CREATE TRIGGER events_recurrence_one_time_update BEFORE UPDATE OF recurrence_type ON events
WHEN NEW.recurrence_type='one_time' AND EXISTS(SELECT 1 FROM event_recurrence_weekdays WHERE tenant_id=OLD.tenant_id AND event_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'remove_event_weekdays_first'); END;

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

CREATE TRIGGER icon_global_clears_locations AFTER UPDATE OF is_global ON icons
WHEN NEW.is_global=1 BEGIN DELETE FROM "icon_locations" WHERE tenant_id=NEW.tenant_id AND icon_id=NEW.id; END;

CREATE TRIGGER icon_locations_guard_insert BEFORE INSERT ON "icon_locations"
WHEN (SELECT is_global FROM icons WHERE tenant_id=NEW.tenant_id AND id=NEW.icon_id)=1
BEGIN SELECT RAISE(ABORT,'global_icon_cannot_have_locations'); END;

CREATE TRIGGER icon_locations_guard_update BEFORE UPDATE ON "icon_locations"
WHEN (SELECT is_global FROM icons WHERE tenant_id=NEW.tenant_id AND id=NEW.icon_id)=1
BEGIN SELECT RAISE(ABORT,'global_icon_cannot_have_locations'); END;

CREATE TRIGGER locations_snapshot_delete BEFORE DELETE ON locations
WHEN EXISTS(SELECT 1 FROM published_snapshots WHERE tenant_id=OLD.tenant_id AND location_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'snapshot_location_in_use'); END;

CREATE TRIGGER locations_snapshot_identity_update BEFORE UPDATE OF tenant_id,id ON locations
WHEN (NEW.tenant_id IS NOT OLD.tenant_id OR NEW.id IS NOT OLD.id) AND EXISTS(SELECT 1 FROM published_snapshots WHERE tenant_id=OLD.tenant_id AND location_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'snapshot_location_in_use'); END;

CREATE TRIGGER media_assets_id_immutable
BEFORE UPDATE OF id ON media_assets
BEGIN
  SELECT RAISE(ABORT, 'media_id is immutable');
END;

CREATE TRIGGER media_assets_tenant_immutable BEFORE UPDATE OF tenant_id ON media_assets
WHEN NEW.tenant_id IS NOT OLD.tenant_id BEGIN SELECT RAISE(ABORT,'media_tenant_immutable'); END;

CREATE TRIGGER media_versions_asset_immutable
BEFORE UPDATE OF media_asset_id ON "media_versions"
BEGIN
  SELECT RAISE(ABORT, 'a version cannot change its media_id');
END;

CREATE TRIGGER media_versions_id_immutable
BEFORE UPDATE OF id ON "media_versions"
BEGIN
  SELECT RAISE(ABORT, 'version_id is immutable');
END;

CREATE TRIGGER media_versions_tenant_immutable BEFORE UPDATE OF tenant_id ON media_versions
WHEN NEW.tenant_id IS NOT OLD.tenant_id BEGIN SELECT RAISE(ABORT,'media_version_tenant_immutable'); END;

CREATE TRIGGER policies_assignment_scope_update AFTER UPDATE OF availability_scope ON policies
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=NEW.tenant_id AND policy_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

CREATE TRIGGER policies_availability_scope_update BEFORE UPDATE OF availability_scope ON policies
WHEN NEW.availability_scope<>'location' AND EXISTS(SELECT 1 FROM policy_availability_locations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_definition_has_location_assignments'); END;

CREATE TRIGGER policy_assignments_scope_insert AFTER INSERT ON policy_assignments
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE assignment_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

CREATE TRIGGER policy_assignments_scope_update AFTER UPDATE ON policy_assignments
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE assignment_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

CREATE TRIGGER policy_availability_in_use_delete AFTER DELETE ON policy_availability_locations
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.policy_id)
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;

CREATE TRIGGER policy_availability_in_use_update AFTER UPDATE ON policy_availability_locations
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.policy_id)
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;

CREATE TRIGGER policy_availability_locations_scope_insert BEFORE INSERT ON policy_availability_locations
WHEN NOT EXISTS(SELECT 1 FROM policies WHERE tenant_id=NEW.tenant_id AND id=NEW.policy_id AND availability_scope='location')
BEGIN SELECT RAISE(ABORT,'policy_definition_not_location_scoped'); END;

CREATE TRIGGER policy_availability_locations_scope_update BEFORE UPDATE ON policy_availability_locations
WHEN NOT EXISTS(SELECT 1 FROM policies WHERE tenant_id=NEW.tenant_id AND id=NEW.policy_id AND availability_scope='location')
BEGIN SELECT RAISE(ABORT,'policy_definition_not_location_scoped'); END;

CREATE TRIGGER published_snapshots_location_insert BEFORE INSERT ON published_snapshots
WHEN NEW.location_id<>'' AND NOT EXISTS(SELECT 1 FROM locations WHERE tenant_id=NEW.tenant_id AND id=NEW.location_id)
BEGIN SELECT RAISE(ABORT,'invalid_snapshot_location'); END;

CREATE TRIGGER published_snapshots_location_update BEFORE UPDATE OF tenant_id,location_id ON published_snapshots
WHEN NEW.location_id<>'' AND NOT EXISTS(SELECT 1 FROM locations WHERE tenant_id=NEW.tenant_id AND id=NEW.location_id)
BEGIN SELECT RAISE(ABORT,'invalid_snapshot_location'); END;

CREATE TRIGGER rate_card_theme_hex_insert BEFORE INSERT ON rate_card_themes
WHEN (NEW.button_color IS NOT NULL AND (length(NEW.button_color)<>7 OR substr(NEW.button_color,1,1)<>'#' OR substr(NEW.button_color,2) GLOB '*[^0-9A-Fa-f]*'))
 OR (NEW.text_color IS NOT NULL AND (length(NEW.text_color)<>7 OR substr(NEW.text_color,1,1)<>'#' OR substr(NEW.text_color,2) GLOB '*[^0-9A-Fa-f]*'))
BEGIN SELECT RAISE(ABORT,'rate_card_theme_invalid_hex_color'); END;

CREATE TRIGGER rate_card_theme_hex_update BEFORE UPDATE OF button_color,text_color ON rate_card_themes
WHEN (NEW.button_color IS NOT NULL AND (length(NEW.button_color)<>7 OR substr(NEW.button_color,1,1)<>'#' OR substr(NEW.button_color,2) GLOB '*[^0-9A-Fa-f]*'))
 OR (NEW.text_color IS NOT NULL AND (length(NEW.text_color)<>7 OR substr(NEW.text_color,1,1)<>'#' OR substr(NEW.text_color,2) GLOB '*[^0-9A-Fa-f]*'))
BEGIN SELECT RAISE(ABORT,'rate_card_theme_invalid_hex_color'); END;

CREATE TRIGGER rates_policy_scope_location_update AFTER UPDATE OF location_id ON rates
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations v JOIN policy_assignments a ON a.id=v.assignment_id WHERE a.tenant_id=NEW.tenant_id AND a.rate_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

CREATE TRIGGER registry_revision_amenities_features_delete AFTER DELETE ON amenities_features
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(OLD.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_amenities_features_insert AFTER INSERT ON amenities_features
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_amenities_features_update AFTER UPDATE ON amenities_features
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_amenity_feature_locations_delete AFTER DELETE ON amenity_feature_locations
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(OLD.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_amenity_feature_locations_insert AFTER INSERT ON amenity_feature_locations
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_amenity_feature_locations_update AFTER UPDATE ON amenity_feature_locations
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_icon_locations_delete AFTER DELETE ON icon_locations
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(OLD.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_icon_locations_insert AFTER INSERT ON icon_locations
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_icon_locations_update AFTER UPDATE ON icon_locations
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_icons_delete AFTER DELETE ON icons
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(OLD.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_icons_insert AFTER INSERT ON icons
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_icons_update AFTER UPDATE ON icons
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_room_type_amenities_delete AFTER DELETE ON room_type_amenities
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(OLD.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_room_type_amenities_insert AFTER INSERT ON room_type_amenities
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_room_type_amenities_update AFTER UPDATE ON room_type_amenities
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_room_types_delete AFTER DELETE ON room_types
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(OLD.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_room_types_insert AFTER INSERT ON room_types
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER registry_revision_room_types_update AFTER UPDATE ON room_types
        BEGIN INSERT INTO amenity_registry_revisions(tenant_id,revision) VALUES(NEW.tenant_id,1)
        ON CONFLICT(tenant_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER room_amenity_scope_insert BEFORE INSERT ON room_type_amenities
WHEN NOT EXISTS (SELECT 1 FROM "room_types" rt JOIN "amenities_features" a ON a.tenant_id=rt.tenant_id
 WHERE rt.id=NEW.room_type_id AND a.id=NEW.amenity_id AND (a.is_global=1 OR EXISTS
 (SELECT 1 FROM amenity_feature_locations f WHERE f.tenant_id=a.tenant_id AND f."amenity_feature_id"=a.id AND f.location_id=rt.location_id AND f.enabled=1)))
BEGIN SELECT RAISE(ABORT,'amenity_not_available_for_room'); END;

CREATE TRIGGER room_amenity_scope_update BEFORE UPDATE OF room_type_id,amenity_id ON room_type_amenities
WHEN NOT EXISTS (SELECT 1 FROM "room_types" rt JOIN "amenities_features" a ON a.tenant_id=rt.tenant_id
 WHERE rt.id=NEW.room_type_id AND a.id=NEW.amenity_id AND (a.is_global=1 OR EXISTS
 (SELECT 1 FROM amenity_feature_locations f WHERE f.tenant_id=a.tenant_id AND f."amenity_feature_id"=a.id AND f.location_id=rt.location_id AND f.enabled=1)))
BEGIN SELECT RAISE(ABORT,'amenity_not_available_for_room'); END;

CREATE TRIGGER room_components_immutable_update BEFORE UPDATE ON room_components BEGIN SELECT RAISE(ABORT,'replace_room_component_relationship'); END;

CREATE TRIGGER room_components_validate_insert BEFORE INSERT ON room_components WHEN
 NOT EXISTS(SELECT 1 FROM rooms WHERE tenant_id=NEW.tenant_id AND location_id=NEW.location_id AND id=NEW.room_id AND inventory_kind='component-room') OR EXISTS(
 WITH RECURSIVE descendants(id) AS (SELECT NEW.component_room_id UNION SELECT r.component_room_id FROM room_components r JOIN descendants d ON r.room_id=d.id WHERE r.tenant_id=NEW.tenant_id AND r.location_id=NEW.location_id)
 SELECT 1 FROM descendants WHERE id=NEW.room_id)
 BEGIN SELECT RAISE(ABORT,'invalid_room_component'); END;

CREATE TRIGGER room_type_reviews_source_insert BEFORE INSERT ON room_type_reviews WHEN NEW.review_source IS NOT NULL AND NOT EXISTS(SELECT 1 FROM review_sources WHERE tenant_id=NEW.tenant_id AND id=NEW.review_source) BEGIN SELECT RAISE(ABORT,'unknown_review_source'); END;

CREATE TRIGGER room_type_reviews_source_update BEFORE UPDATE OF tenant_id,review_source ON room_type_reviews WHEN NEW.review_source IS NOT NULL AND NOT EXISTS(SELECT 1 FROM review_sources WHERE tenant_id=NEW.tenant_id AND id=NEW.review_source) BEGIN SELECT RAISE(ABORT,'unknown_review_source'); END;

CREATE TRIGGER room_types_policy_scope_location_update AFTER UPDATE OF location_id ON room_types
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations v JOIN policy_assignments a ON a.id=v.assignment_id WHERE a.tenant_id=NEW.tenant_id AND a.room_type_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

CREATE TRIGGER rooms_component_kind_update BEFORE UPDATE OF inventory_kind ON rooms WHEN NEW.inventory_kind<>'component-room' AND EXISTS(SELECT 1 FROM room_components WHERE tenant_id=OLD.tenant_id AND location_id=OLD.location_id AND room_id=OLD.id) BEGIN SELECT RAISE(ABORT,'room_has_components'); END;

CREATE TRIGGER trg_policy_types_after_tenant AFTER INSERT ON tenants BEGIN
  INSERT OR IGNORE INTO policy_types (tenant_id,id,name,sort_order) VALUES
    (NEW.id,'property','Property',10), (NEW.id,'room_type','Room Type',20), (NEW.id,'rate','Rate',30);
END;

CREATE TRIGGER trg_tenant_amenity_lookup_defaults AFTER INSERT ON tenants
BEGIN
  INSERT OR IGNORE INTO "amenity_feature_types" (tenant_id,id,name,help_description,examples,sort_order) VALUES
    (NEW.id,'feature','Feature','A physical detail or built-in specification of a specific unit or room.','Radiant heated bathroom floors; river stone fireplace; copper clawfoot tub; double-pane windows; en-suite bathroom.',10),
    (NEW.id,'amenity','Amenity','A shared facility, lifestyle perk, or guest service provided by the property or hotel.','Outdoor cedar soaking tub; wood-burning sauna; vintage bowling alley; 24/7 concierge; fitness center.',20),
    (NEW.id,'accessibility','Accessibility',NULL,NULL,30),
    (NEW.id,'wellness','Wellness',NULL,NULL,40),
    (NEW.id,'nature_environment','Nature / Environment',NULL,NULL,50);
  INSERT OR IGNORE INTO "amenity_feature_categories" (tenant_id,id,name,sort_order) VALUES
    (NEW.id,'property','Property',10), (NEW.id,'rooms','Rooms',20),
    (NEW.id,'outlet','Outlet',30), (NEW.id,'location','Location',40),
    (NEW.id,'other','Other',50);
END;

CREATE TRIGGER user_locations_reject_global_insert BEFORE INSERT ON user_locations
WHEN (SELECT is_global FROM users WHERE id=NEW.user_id AND tenant_id=NEW.tenant_id)=1
BEGIN SELECT RAISE(ABORT,'global_user_cannot_have_locations'); END;

CREATE TRIGGER user_locations_reject_global_update BEFORE UPDATE ON user_locations
WHEN (SELECT is_global FROM users WHERE id=NEW.user_id AND tenant_id=NEW.tenant_id)=1
BEGIN SELECT RAISE(ABORT,'global_user_cannot_have_locations'); END;

CREATE TRIGGER users_global_clears_locations AFTER UPDATE OF is_global ON users
WHEN NEW.is_global=1 BEGIN
  DELETE FROM user_locations WHERE tenant_id=NEW.tenant_id AND user_id=NEW.id;
END;
