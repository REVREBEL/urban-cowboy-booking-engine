-- M3 domain/media/event candidate; schema only; not the final M4 baseline.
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
  id TEXT PRIMARY KEY,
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

CREATE TABLE amenity_registry_assertions (
  valid INTEGER NOT NULL CHECK(valid=1)
);

CREATE TABLE "amenity_registry_revisions" (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL
);

CREATE TABLE analytics_daily (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  value REAL NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, location_id, day, metric),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE analytics_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  session_id TEXT,
  event_type TEXT NOT NULL,
  payload_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE app_copy (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  copy_key TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT 'General',
  portal_name TEXT NOT NULL,
  description TEXT,
  default_text TEXT NOT NULL DEFAULT '',
  custom_text TEXT,
  amenities_features_id TEXT,
  amenities_features_name TEXT,
  icon_id TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(tenant_id,copy_key),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES "amenities_features"(tenant_id,id),
  FOREIGN KEY ("tenant_id", "icon_id") REFERENCES "icons" ("tenant_id", "id")
);

CREATE TABLE "app_settings" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  setting_key TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT 'General',
  portal_name TEXT NOT NULL,
  description TEXT,
  value_type TEXT NOT NULL DEFAULT 'boolean'
    CHECK (value_type IN ('boolean','string','number','json')),
  default_value TEXT NOT NULL DEFAULT 'false' CHECK (json_valid(default_value)),
  value TEXT CHECK (value IS NULL OR json_valid(value)),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  is_global INTEGER NOT NULL DEFAULT 0 CHECK (is_global IN (0,1)),
  target_table TEXT,
  target_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  amenities_features_id TEXT,
  amenities_features_name TEXT,
  icon_id TEXT,
  UNIQUE (tenant_id,setting_key),
  UNIQUE (tenant_id,id),
  CHECK ((target_table IS NULL) = (target_id IS NULL)),
  CHECK (target_table IS NULL OR (length(trim(target_table)) > 0 AND length(trim(target_id)) > 0)),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY ("tenant_id", "icon_id") REFERENCES "icons" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "amenities_features_id") REFERENCES "amenities_features" ("tenant_id", "id")
);

CREATE TABLE "app_settings_locations" (
  tenant_id TEXT NOT NULL,
  setting_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,setting_id,location_id),
  FOREIGN KEY (tenant_id,setting_id) REFERENCES "app_settings"(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE "audit_logs" (
  id TEXT PRIMARY KEY,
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

CREATE TABLE "buildings" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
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

CREATE TABLE cart_abandonments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  reservation_id TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  recovered_value REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES guest_sessions (id)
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
  id TEXT PRIMARY KEY,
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
);

CREATE TABLE content_provenance (
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  target_table TEXT NOT NULL,
  target_id TEXT NOT NULL,
  source_system TEXT NOT NULL CHECK (
    source_system IN ('webflow_cms', 'mews', 'n8n', 'manual', 'import')
  ),
  source_collection TEXT,
  source_id TEXT,
  source_snapshot_date TEXT,
  source_hash TEXT,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, target_table, target_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY ("tenant_id", "location_id") REFERENCES "locations" ("tenant_id", "id")
);

CREATE TABLE content_revisions (
  id TEXT PRIMARY KEY,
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

CREATE TABLE email_captures (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  email TEXT NOT NULL,
  source TEXT,
  consent_provenance TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES guest_sessions (id)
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
  id TEXT PRIMARY KEY,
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

CREATE TABLE guest_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  anonymous_id TEXT NOT NULL,
  known_email TEXT,
  consent_status TEXT NOT NULL DEFAULT 'unknown',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE "icon_links" (
  tenant_id TEXT NOT NULL,
  icon_id TEXT NOT NULL,
  target_table TEXT NOT NULL CHECK(target_table IN ('amenities_features','policies','app_copy','app_settings')),
  target_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,icon_id,target_table,target_id),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id) ON DELETE CASCADE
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
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  svg_content TEXT NOT NULL,
  svg_hash TEXT NOT NULL,
  normalized_svg_hash TEXT NOT NULL,
  view_box TEXT,
  linked_ids TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(linked_ids) AND json_type(linked_ids)='object'),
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
  id TEXT PRIMARY KEY,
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

CREATE TABLE match_interests (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  scoring_basis TEXT NOT NULL CHECK(scoring_basis IN ('configured','feature','group')),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE media_alias_conflicts (
 tenant_id TEXT NOT NULL, alias_type TEXT NOT NULL, alias_value TEXT NOT NULL,
 media_asset_id TEXT NOT NULL, claim_source TEXT NOT NULL CHECK(claim_source IN ('existing_alias','version_source','legacy_asset_url')),
 claim_id TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(tenant_id,alias_type,alias_value,media_asset_id,claim_source,claim_id),
 FOREIGN KEY(tenant_id,media_asset_id) REFERENCES media_assets(tenant_id,id)
);

CREATE TABLE media_aliases (
  id TEXT PRIMARY KEY,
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
 FOREIGN KEY(id,current_version_id) REFERENCES media_versions(media_asset_id,id)
);

CREATE TABLE media_placement_flags (
  placement_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  excluded INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id, placement_id) REFERENCES media_placements (tenant_id, id)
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
 created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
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
  id TEXT PRIMARY KEY,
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
  FOREIGN KEY (from_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (to_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY ("media_asset_id", "from_version_id") REFERENCES "media_versions" ("media_asset_id", "id"),
  FOREIGN KEY ("media_asset_id", "to_version_id") REFERENCES "media_versions" ("media_asset_id", "id")
);

CREATE TABLE media_source_references (
  tenant_id TEXT NOT NULL,
  source_system TEXT NOT NULL CHECK(source_system IN ('webflow_cms','mews')),
  source_collection TEXT NOT NULL,
  source_item_id TEXT NOT NULL,
  source_field TEXT NOT NULL,
  source_ordinal INTEGER NOT NULL CHECK(source_ordinal>=0),
  source_file_id TEXT,
  source_url TEXT,
  source_value_json TEXT NOT NULL CHECK(json_valid(source_value_json)),
  candidate_media_asset_id TEXT,
  source_snapshot_date TEXT NOT NULL,
  PRIMARY KEY(tenant_id,source_system,source_collection,source_item_id,source_field,source_ordinal),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id,candidate_media_asset_id) REFERENCES media_assets(tenant_id,id)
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

CREATE TABLE mews_data_collection (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE
);

CREATE TABLE "mews_mappings" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  type TEXT NOT NULL REFERENCES mews_data_collection(id),
  mews_id TEXT NOT NULL CHECK(length(trim(mews_id))>0),
  mews_name TEXT NOT NULL CHECK(length(trim(mews_name))>0),
  internal_id TEXT NOT NULL CHECK(length(trim(internal_id))>0),
  internal_name TEXT NOT NULL CHECK(length(trim(internal_name))>0),
  mapping_status TEXT NOT NULL DEFAULT 'mapped' CHECK(mapping_status IN ('mapped','stale')),
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(tenant_id,location_id,type,mews_id),
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE mews_reference_sync (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  reference_type TEXT NOT NULL CHECK (
    reference_type IN ('hotel', 'rate_group', 'product', 'room_category', 'age_category')
  ),
  reference_id TEXT NOT NULL,
  payload_json TEXT,
  source_system TEXT NOT NULL DEFAULT 'mews' CHECK (source_system = 'mews'),
  synced_at TEXT NOT NULL DEFAULT (datetime('now')),
  reconciled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, reference_type, reference_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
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
  id TEXT PRIMARY KEY,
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

CREATE TABLE parity_reports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL DEFAULT '',
  collection TEXT NOT NULL,
  version TEXT,
  difference_count INTEGER NOT NULL,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE photo_hotspot_deletions (
  mapping_id TEXT PRIMARY KEY,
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
  mapping_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, mapping_id) REFERENCES photo_hotspot_mappings (tenant_id, id),
  FOREIGN KEY ("tenant_id", "media_asset_id", "mapping_id") REFERENCES "photo_hotspot_mappings" ("tenant_id", "media_asset_id", "id")
);

CREATE TABLE photo_hotspot_import_queue (
  tenant_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_file_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  amenity_id TEXT NOT NULL,
  source_x REAL NOT NULL CHECK(source_x BETWEEN 0 AND 1),
  source_y REAL NOT NULL CHECK(source_y BETWEEN 0 AND 1),
  source_display_order INTEGER,
  source_active INTEGER CHECK(source_active IN (0,1)),
  source_is_draft INTEGER NOT NULL CHECK(source_is_draft IN (0,1)),
  source_is_archived INTEGER NOT NULL CHECK(source_is_archived IN (0,1)),
  source_name TEXT NOT NULL,
  source_slug TEXT NOT NULL,
  candidate_media_asset_id TEXT,
  source_snapshot_date TEXT NOT NULL,
  review_state TEXT NOT NULL CHECK(review_state IN ('asset_identity_matched','asset_identity_unresolved')),
  PRIMARY KEY(tenant_id,source_id),
  FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
  FOREIGN KEY(tenant_id,candidate_media_asset_id) REFERENCES media_assets(tenant_id,id),
  CHECK((candidate_media_asset_id IS NOT NULL)=(review_state='asset_identity_matched'))
);

CREATE TABLE photo_hotspot_mapping_revisions (
  id TEXT PRIMARY KEY,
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
  FOREIGN KEY (from_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (to_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY ("tenant_id", "media_asset_id") REFERENCES "media_assets" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "media_asset_id", "mapping_id") REFERENCES "photo_hotspot_mappings" ("tenant_id", "media_asset_id", "id"),
  FOREIGN KEY ("media_asset_id", "from_version_id") REFERENCES "media_versions" ("media_asset_id", "id"),
  FOREIGN KEY ("media_asset_id", "to_version_id") REFERENCES "media_versions" ("media_asset_id", "id")
);

CREATE TABLE photo_hotspot_mappings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  placement_id TEXT,
  target_table TEXT,
  target_id TEXT,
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
  FOREIGN KEY (source_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY ("tenant_id", "derived_from") REFERENCES "photo_hotspot_mappings" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "amenity_id") REFERENCES "amenities_features" ("tenant_id", "id"),
  FOREIGN KEY ("media_asset_id", "source_version_id") REFERENCES "media_versions" ("media_asset_id", "id"),
  FOREIGN KEY ("tenant_id", "duplicate_of") REFERENCES "photo_hotspot_mappings" ("tenant_id", "id"),
  FOREIGN KEY ("tenant_id", "media_asset_id", "placement_id") REFERENCES "media_placements" ("tenant_id", "media_asset_id", "id")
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
  id TEXT PRIMARY KEY,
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
  desktop_overlay_source_option_id TEXT,
  mobile_overlay_source_option_id TEXT,
  miles_from_center REAL CHECK(miles_from_center>=0),
  postal_code TEXT,
  PRIMARY KEY(tenant_id,rate_id),
  FOREIGN KEY(tenant_id,rate_id) REFERENCES "rates"(tenant_id,id),
  FOREIGN KEY(tenant_id,theme_id) REFERENCES rate_card_themes(tenant_id,id)
);

CREATE TABLE rate_card_themes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  button_color TEXT,
  text_color TEXT,
  card_fill TEXT,
  rate_font TEXT,
  accent_color TEXT,
  legacy_option_ids_json TEXT,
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

CREATE TABLE rate_geo_targets (
  tenant_id TEXT NOT NULL,
  slug_name TEXT NOT NULL CHECK(length(slug_name)>0 AND slug_name=lower(slug_name) AND slug_name NOT GLOB '*[^a-z0-9_]*'),
  geo_group TEXT NOT NULL CHECK(geo_group IN ('Region','Mega Region','Worldwide')),
  is_domestic INTEGER NOT NULL CHECK(is_domestic IN (0,1)),
  is_north_america INTEGER NOT NULL CHECK(is_north_america IN (0,1)),
  is_international INTEGER NOT NULL CHECK(is_international IN (0,1)),
  app_setting_id TEXT NOT NULL,
  portal_name TEXT NOT NULL CHECK(length(trim(portal_name))>0),
  PRIMARY KEY(tenant_id,slug_name),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id,app_setting_id) REFERENCES app_settings(tenant_id,id)
);

CREATE TABLE "rates" (
  id TEXT PRIMARY KEY,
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
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  template_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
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
  id TEXT PRIMARY KEY,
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
);

CREATE TABLE room_type_source_metadata (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  source_system TEXT NOT NULL,
  cms_locale_id TEXT,
  source_created_on TEXT,
  source_last_updated TEXT,
  source_last_published TEXT,
  source_is_archived INTEGER CHECK(source_is_archived IN (0,1)),
  source_is_draft INTEGER CHECK(source_is_draft IN (0,1)),
  PRIMARY KEY(tenant_id,room_type_id,source_system),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES "room_types"(tenant_id,id)
);

CREATE TABLE "room_types" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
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
  bed_type_source_id TEXT,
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

CREATE TABLE saved_room_matches (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  room_category_id TEXT NOT NULL,
  check_in TEXT,
  check_out TEXT,
  adults INTEGER,
  children INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES guest_sessions (id)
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

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE upgrades (
  id TEXT PRIMARY KEY,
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
  id TEXT PRIMARY KEY,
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

CREATE INDEX "idx_app_copy_tenant_id_icon_id" ON "app_copy" ("tenant_id", "icon_id");

CREATE INDEX idx_app_settings_group ON "app_settings"(tenant_id,group_name,portal_name,setting_key);

CREATE INDEX idx_app_settings_locations_location ON "app_settings_locations"(tenant_id,location_id,setting_id);

CREATE INDEX idx_app_settings_target ON "app_settings"(tenant_id,target_table,target_id);

CREATE INDEX "idx_app_settings_tenant_id_amenities_features_id" ON "app_settings" ("tenant_id", "amenities_features_id");

CREATE INDEX "idx_app_settings_tenant_id_icon_id" ON "app_settings" ("tenant_id", "icon_id");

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

CREATE INDEX idx_content_items_tenant_kind ON content_items (tenant_id, kind);

CREATE INDEX idx_content_items_tenant_status_updated
  ON content_items (tenant_id, status, updated_at DESC, id);

CREATE INDEX idx_content_items_wordsmith_group
  ON content_items (tenant_id, group_name, portal_name, id);

CREATE INDEX idx_content_provenance_location
  ON content_provenance (tenant_id, location_id);

CREATE INDEX idx_content_provenance_source
  ON content_provenance (tenant_id, source_system, source_collection);

CREATE UNIQUE INDEX "idx_content_revisions_content_item_id_id" ON "content_revisions" ("content_item_id", "id");

CREATE INDEX idx_content_revisions_item ON content_revisions (content_item_id);

CREATE INDEX idx_events_scope_status_starts ON events(tenant_id,location_id,status,display_flag,starts_at,id);

CREATE INDEX idx_events_venue_building ON events(tenant_id,venue_building_id);

CREATE INDEX idx_events_venue_outlet ON events(tenant_id,venue_outlet_id);

CREATE INDEX idx_extras_status_sort ON extras (tenant_id,status,sort_order,id);

CREATE UNIQUE INDEX idx_extras_tenant_id ON extras (tenant_id,id);

CREATE INDEX idx_icon_links_target ON "icon_links"(tenant_id,target_table,target_id);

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

CREATE INDEX idx_media_alias_conflicts_asset ON media_alias_conflicts(tenant_id,media_asset_id);

CREATE INDEX idx_media_aliases_asset
  ON media_aliases (media_asset_id, alias_type);

CREATE INDEX idx_media_assets_scope_kind ON media_assets(tenant_id,location_id,kind,id);

CREATE INDEX idx_media_assets_tenant_kind ON media_assets(tenant_id,kind,id);

CREATE INDEX idx_media_assets_tenant_status ON media_assets(tenant_id,status);

CREATE INDEX idx_media_placement_flags_tenant
  ON media_placement_flags (tenant_id, excluded);

CREATE INDEX idx_media_placements_activity_id ON media_placements(tenant_id,activity_id);

CREATE INDEX idx_media_placements_amenity_id ON media_placements(tenant_id,amenity_id);

CREATE INDEX idx_media_placements_asset ON media_placements(tenant_id,media_asset_id);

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

CREATE INDEX idx_media_source_references_asset ON media_source_references(tenant_id,candidate_media_asset_id);

CREATE INDEX idx_media_source_references_file ON media_source_references(tenant_id,source_file_id);

CREATE INDEX idx_mews_mappings_internal ON mews_mappings(tenant_id,location_id,type,internal_id);

CREATE INDEX idx_mews_mappings_lookup ON mews_mappings(tenant_id,location_id,type,mapping_status);

CREATE INDEX idx_mews_reference_sync_type
  ON mews_reference_sync (tenant_id, reference_type, reference_id);

CREATE UNIQUE INDEX "idx_outlets_tenant_id_id" ON "outlets"("tenant_id","id");

CREATE UNIQUE INDEX "idx_outlets_tenant_id_location_id_id" ON "outlets"("tenant_id","location_id","id");

CREATE INDEX idx_parity_reports_collection
  ON parity_reports (tenant_id, collection, created_at DESC);

CREATE INDEX idx_photo_hotspot_deletions_tenant_asset
  ON photo_hotspot_deletions (tenant_id, media_asset_id);

CREATE INDEX "idx_photo_hotspot_deletions_tenant_id_media_asset_id_mapping_id" ON "photo_hotspot_deletions" ("tenant_id", "media_asset_id", "mapping_id");

CREATE INDEX idx_photo_hotspot_drafts_tenant_asset
  ON photo_hotspot_drafts (tenant_id, media_asset_id);

CREATE INDEX "idx_photo_hotspot_drafts_tenant_id_media_asset_id_mapping_id" ON "photo_hotspot_drafts" ("tenant_id", "media_asset_id", "mapping_id");

CREATE INDEX idx_photo_hotspot_import_queue_asset ON photo_hotspot_import_queue(tenant_id,candidate_media_asset_id);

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

CREATE INDEX idx_rate_geo_targets_setting ON rate_geo_targets(tenant_id,app_setting_id);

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

CREATE TRIGGER amenities_features_icon_link_delete AFTER DELETE ON "amenities_features" BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='amenities_features' AND target_id=OLD.id;
END;

CREATE TRIGGER amenities_features_icon_link_insert AFTER INSERT ON "amenities_features" BEGIN
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'amenities_features',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER amenities_features_icon_link_update AFTER UPDATE ON "amenities_features" BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='amenities_features' AND target_id=OLD.id;
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'amenities_features',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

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

CREATE TRIGGER amenity_registry_rev_amenities_features_delete AFTER DELETE ON "amenities_features" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_amenities_features_insert AFTER INSERT ON "amenities_features" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_amenities_features_update AFTER UPDATE ON "amenities_features" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_amenity_feature_locations_delete AFTER DELETE ON amenity_feature_locations BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_amenity_feature_locations_insert AFTER INSERT ON amenity_feature_locations BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_amenity_feature_locations_update AFTER UPDATE ON amenity_feature_locations BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_content_items_delete AFTER DELETE ON content_items BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_content_items_insert AFTER INSERT ON content_items BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_content_items_update AFTER UPDATE ON content_items BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_icon_locations_delete AFTER DELETE ON "icon_locations" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_icon_locations_insert AFTER INSERT ON "icon_locations" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_icon_locations_update AFTER UPDATE ON "icon_locations" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_icons_delete AFTER DELETE ON icons BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_icons_insert AFTER INSERT ON icons BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_icons_update AFTER UPDATE ON icons BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_room_type_amenities_delete AFTER DELETE ON room_type_amenities BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_room_type_amenities_insert AFTER INSERT ON room_type_amenities BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_room_type_amenities_update AFTER UPDATE ON room_type_amenities BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_room_types_delete AFTER DELETE ON "room_types" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_room_types_insert AFTER INSERT ON "room_types" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER amenity_registry_rev_room_types_update AFTER UPDATE ON "room_types" BEGIN UPDATE "amenity_registry_revisions" SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER app_copy_feature_validate_insert BEFORE INSERT ON app_copy
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER app_copy_feature_validate_update BEFORE UPDATE OF amenities_features_id ON app_copy
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER app_copy_icon_link_delete AFTER DELETE ON app_copy BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
END;

CREATE TRIGGER app_copy_icon_link_insert AFTER INSERT ON app_copy BEGIN
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_icon_link_update AFTER UPDATE ON app_copy BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_icon_validate_insert BEFORE INSERT ON app_copy
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER app_copy_icon_validate_update BEFORE UPDATE OF icon_id ON app_copy
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER app_setting_global_clears_locations
AFTER UPDATE OF is_global ON "app_settings"
WHEN NEW.is_global=1
BEGIN DELETE FROM "app_settings_locations" WHERE tenant_id=NEW.tenant_id AND setting_id=NEW.id; END;

CREATE TRIGGER app_setting_location_reject_global_insert
BEFORE INSERT ON "app_settings_locations"
WHEN (SELECT is_global FROM "app_settings" WHERE tenant_id=NEW.tenant_id AND id=NEW.setting_id)=1
BEGIN SELECT RAISE(ABORT,'global_setting_cannot_have_locations'); END;

CREATE TRIGGER app_setting_location_reject_global_update
BEFORE UPDATE ON "app_settings_locations"
WHEN (SELECT is_global FROM "app_settings" WHERE tenant_id=NEW.tenant_id AND id=NEW.setting_id)=1
BEGIN SELECT RAISE(ABORT,'global_setting_cannot_have_locations'); END;

CREATE TRIGGER app_settings_feature_validate_insert BEFORE INSERT ON "app_settings"
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER app_settings_feature_validate_update BEFORE UPDATE OF amenities_features_id ON "app_settings"
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER app_settings_icon_link_delete AFTER DELETE ON "app_settings" BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='app_settings' AND target_id=OLD.id;
END;

CREATE TRIGGER app_settings_icon_link_insert AFTER INSERT ON "app_settings" BEGIN
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_settings',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_settings_icon_link_update AFTER UPDATE ON "app_settings" BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='app_settings' AND target_id=OLD.id;
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'app_settings',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_settings_icon_validate_insert BEFORE INSERT ON "app_settings"
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER app_settings_icon_validate_update BEFORE UPDATE OF icon_id ON "app_settings"
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER bool_media_placement_flags_insert BEFORE INSERT ON media_placement_flags
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_media_placement_flags_update BEFORE UPDATE OF excluded ON media_placement_flags
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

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

CREATE TRIGGER event_weekdays_one_time_insert BEFORE INSERT ON event_recurrence_weekdays
WHEN EXISTS(SELECT 1 FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id AND recurrence_type='one_time')
BEGIN SELECT RAISE(ABORT,'one_time_event_has_no_weekdays'); END;

CREATE TRIGGER event_weekdays_one_time_update BEFORE UPDATE ON event_recurrence_weekdays
WHEN EXISTS(SELECT 1 FROM events WHERE tenant_id=NEW.tenant_id AND id=NEW.event_id AND recurrence_type='one_time')
BEGIN SELECT RAISE(ABORT,'one_time_event_has_no_weekdays'); END;

CREATE TRIGGER events_recurrence_one_time_update BEFORE UPDATE OF recurrence_type ON events
WHEN NEW.recurrence_type='one_time' AND EXISTS(SELECT 1 FROM event_recurrence_weekdays WHERE tenant_id=OLD.tenant_id AND event_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'remove_event_weekdays_first'); END;

CREATE TRIGGER icon_global_clears_locations AFTER UPDATE OF is_global ON icons
WHEN NEW.is_global=1 BEGIN DELETE FROM "icon_locations" WHERE tenant_id=NEW.tenant_id AND icon_id=NEW.id; END;

CREATE TRIGGER icon_links_cache_delete AFTER DELETE ON "icon_links" BEGIN
 UPDATE icons SET linked_ids=COALESCE((SELECT json_group_object(target_table,json(ids)) FROM (
    SELECT target_table,json_group_array(target_id) AS ids FROM "icon_links"
    WHERE tenant_id=OLD.tenant_id AND icon_id=OLD.icon_id GROUP BY target_table)), '{}')
 WHERE tenant_id=OLD.tenant_id AND id=OLD.icon_id;
END;

CREATE TRIGGER icon_links_cache_insert AFTER INSERT ON "icon_links" BEGIN
 UPDATE icons SET linked_ids=COALESCE((SELECT json_group_object(target_table,json(ids)) FROM (
    SELECT target_table,json_group_array(target_id) AS ids FROM "icon_links"
    WHERE tenant_id=NEW.tenant_id AND icon_id=NEW.icon_id GROUP BY target_table)), '{}')
 WHERE tenant_id=NEW.tenant_id AND id=NEW.icon_id;
END;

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

CREATE TRIGGER media_aliases_conflict_insert BEFORE INSERT ON media_aliases
WHEN EXISTS(SELECT 1 FROM media_alias_conflicts c WHERE c.tenant_id=NEW.tenant_id AND c.alias_type=NEW.alias_type AND c.alias_value=NEW.alias_value)
BEGIN SELECT RAISE(ABORT,'unresolved_media_alias_conflict'); END;

CREATE TRIGGER media_aliases_conflict_update BEFORE UPDATE ON media_aliases
WHEN EXISTS(SELECT 1 FROM media_alias_conflicts c WHERE c.tenant_id=NEW.tenant_id AND c.alias_type=NEW.alias_type AND c.alias_value=NEW.alias_value)
BEGIN SELECT RAISE(ABORT,'unresolved_media_alias_conflict'); END;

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

CREATE TRIGGER member_rates_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.member_rates' AND
 (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'member_rates_global_boolean_required'); END;

CREATE TRIGGER member_rates_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.member_rates' OR NEW.setting_key='booking.member_rates') AND
 (NEW.setting_key<>'booking.member_rates' OR NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'member_rates_global_boolean_required'); END;

CREATE TRIGGER photo_hotspot_mappings_scope_insert BEFORE INSERT ON photo_hotspot_mappings
WHEN NOT EXISTS (SELECT 1 FROM amenities_features a WHERE a.id=NEW.amenity_id AND a.tenant_id=NEW.tenant_id)
 OR NOT EXISTS (SELECT 1 FROM media_versions v WHERE v.id=NEW.source_version_id AND v.media_asset_id=NEW.media_asset_id)
 OR (NEW.derived_from IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.derived_from AND h.tenant_id=NEW.tenant_id))
 OR (NEW.duplicate_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.duplicate_of AND h.tenant_id=NEW.tenant_id))
 OR (NEW.placement_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_placements p WHERE p.id=NEW.placement_id AND p.tenant_id=NEW.tenant_id AND p.media_asset_id=NEW.media_asset_id))
BEGIN SELECT RAISE(ABORT,'invalid_hotspot_relationship'); END;

CREATE TRIGGER photo_hotspot_mappings_scope_update BEFORE UPDATE ON photo_hotspot_mappings
WHEN NOT EXISTS (SELECT 1 FROM amenities_features a WHERE a.id=NEW.amenity_id AND a.tenant_id=NEW.tenant_id)
 OR NOT EXISTS (SELECT 1 FROM media_versions v WHERE v.id=NEW.source_version_id AND v.media_asset_id=NEW.media_asset_id)
 OR (NEW.derived_from IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.derived_from AND h.tenant_id=NEW.tenant_id))
 OR (NEW.duplicate_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.duplicate_of AND h.tenant_id=NEW.tenant_id))
 OR (NEW.placement_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_placements p WHERE p.id=NEW.placement_id AND p.tenant_id=NEW.tenant_id AND p.media_asset_id=NEW.media_asset_id))
BEGIN SELECT RAISE(ABORT,'invalid_hotspot_relationship'); END;

CREATE TRIGGER policies_assignment_scope_update AFTER UPDATE OF availability_scope ON policies
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations WHERE tenant_id=NEW.tenant_id AND policy_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

CREATE TRIGGER policies_availability_scope_update BEFORE UPDATE OF availability_scope ON policies
WHEN NEW.availability_scope<>'location' AND EXISTS(SELECT 1 FROM policy_availability_locations WHERE tenant_id=OLD.tenant_id AND policy_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_definition_has_location_assignments'); END;

CREATE TRIGGER policies_icon_link_delete AFTER DELETE ON policies BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
END;

CREATE TRIGGER policies_icon_link_insert AFTER INSERT ON policies BEGIN
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER policies_icon_link_update AFTER UPDATE ON policies BEGIN
 DELETE FROM "icon_links" WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
 INSERT OR IGNORE INTO "icon_links"(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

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

CREATE TRIGGER rate_geo_global_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards')
 AND (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER rate_geo_global_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards')
 OR NEW.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards'))
 AND ((OLD.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards') AND NEW.setting_key<>OLD.setting_key)
 OR NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER rate_geo_target_setting_insert BEFORE INSERT ON rate_geo_targets
WHEN NOT EXISTS(SELECT 1 FROM app_settings s WHERE s.tenant_id=NEW.tenant_id AND s.id=NEW.app_setting_id AND s.setting_key='booking.rate_geo_targeting')
BEGIN SELECT RAISE(ABORT,'rate_geo_target_setting_required'); END;

CREATE TRIGGER rate_geo_target_setting_update BEFORE UPDATE OF tenant_id,app_setting_id ON rate_geo_targets
WHEN NOT EXISTS(SELECT 1 FROM app_settings s WHERE s.tenant_id=NEW.tenant_id AND s.id=NEW.app_setting_id AND s.setting_key='booking.rate_geo_targeting')
BEGIN SELECT RAISE(ABORT,'rate_geo_target_setting_required'); END;

CREATE TRIGGER rates_policy_scope_location_update AFTER UPDATE OF location_id ON rates
WHEN EXISTS(SELECT 1 FROM policy_assignment_scope_violations v JOIN policy_assignments a ON a.id=v.assignment_id WHERE a.tenant_id=NEW.tenant_id AND a.rate_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'policy_assignment_outside_location_scope'); END;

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

CREATE TRIGGER tenant_member_rates_default AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES('member-rates:'||NEW.id,NEW.id,'booking.member_rates','Rates','Member Rates','Enable member rate products for all locations.','boolean','false',NULL,1,1);
END;

CREATE TRIGGER tenant_rate_geo_defaults AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES ('configurable-rate-cards:'||NEW.id,NEW.id,'booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',NULL,1,1),
 ('rate-geo-targeting:'||NEW.id,NEW.id,'booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products.','boolean','false',NULL,1,1);
 INSERT INTO rate_geo_targets(tenant_id,slug_name,geo_group,is_domestic,is_north_america,is_international,app_setting_id,portal_name) VALUES
 (NEW.id,'all','Worldwide',1,1,1,'rate-geo-targeting:'||NEW.id,'All'),
 (NEW.id,'north_america','Mega Region',0,1,1,'rate-geo-targeting:'||NEW.id,'North America'),
 (NEW.id,'international','Mega Region',0,1,1,'rate-geo-targeting:'||NEW.id,'International'),
 (NEW.id,'canada','Region',0,1,1,'rate-geo-targeting:'||NEW.id,'Canada'),
 (NEW.id,'united_states','Region',1,1,0,'rate-geo-targeting:'||NEW.id,'United States'),
 (NEW.id,'mexico','Region',0,1,1,'rate-geo-targeting:'||NEW.id,'Mexico'),
 (NEW.id,'europe','Region',0,0,1,'rate-geo-targeting:'||NEW.id,'Europe'),
 (NEW.id,'asia','Region',0,0,1,'rate-geo-targeting:'||NEW.id,'Asia');
END;

CREATE TRIGGER tenant_visual_rate_product_card_default AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES ('visual-rate-product-card:'||NEW.id,NEW.id,'booking.visual_rate_product_card','Rates','Visual Rate Product Card',
 'Enable visual rate product cards for all locations.','boolean','false',NULL,1,1);
END;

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

CREATE TRIGGER visual_rate_product_card_global_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.visual_rate_product_card' AND
 (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'visual_rate_product_card_global_boolean_required'); END;

CREATE TRIGGER visual_rate_product_card_global_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.visual_rate_product_card' OR NEW.setting_key='booking.visual_rate_product_card') AND
 (NEW.setting_key<>'booking.visual_rate_product_card' OR NEW.is_global<>1 OR NEW.value_type<>'boolean'
  OR NEW.target_table IS NOT NULL OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'visual_rate_product_card_global_boolean_required'); END;
