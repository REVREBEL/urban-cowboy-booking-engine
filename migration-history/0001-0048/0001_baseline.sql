-- d1-migration: apply-once
-- Production D1 schema baseline captured 2026-12-01 UTC.
-- Schema only; existing production rows are not imported or modified.
-- Wrangler manages d1_migrations independently.


CREATE TABLE amenity_registry_assertions (valid INTEGER NOT NULL CHECK(valid=1));

CREATE TABLE "amenity_registry_revisions" (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);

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

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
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

CREATE TABLE locations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  mews_hotel_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, slug),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE outlet_types (
      tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL,
      name TEXT, help_description TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      PRIMARY KEY(tenant_id,id));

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
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
  -- location_id is intentionally not an FK: '' is the tenant-wide sentinel
  -- and concrete IDs are validated by the tenant-scoped read path.
);

CREATE TABLE rate_card_global_settings (tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),configurable_rate_cards INTEGER CHECK(configurable_rate_cards IN (0,1)));

CREATE TABLE rate_card_themes (
 id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,name TEXT NOT NULL,button_color TEXT,text_color TEXT,card_fill TEXT,rate_font TEXT,accent_color_2 TEXT,legacy_option_ids_json TEXT,
 UNIQUE(tenant_id,id),FOREIGN KEY(tenant_id) REFERENCES tenants(id));

CREATE TABLE recovery_campaigns (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  template_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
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
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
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
  updated_at TEXT, is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)), icon_id TEXT REFERENCES icons(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id,type_id) REFERENCES "amenity_feature_types"(tenant_id,id),
  FOREIGN KEY (tenant_id,category_id) REFERENCES "amenity_feature_categories"(tenant_id,id),
  UNIQUE (tenant_id,id)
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

CREATE TABLE content_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  kind TEXT NOT NULL,
  slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  current_revision_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), group_name TEXT, portal_name TEXT,
  UNIQUE (tenant_id, location_id, kind, slug),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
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
  FOREIGN KEY (location_id) REFERENCES locations (id)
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

CREATE TABLE location_extras (
  tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, extra_id TEXT NOT NULL,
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
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  kind TEXT NOT NULL,
  original_filename TEXT,
  squarespace_asset_id TEXT,
  squarespace_url TEXT,
  width INTEGER,
  height INTEGER,
  alt_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
);

CREATE TABLE mews_mappings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('room_type', 'extra', 'rate')),
  mews_id TEXT NOT NULL CHECK (length(trim(mews_id)) > 0),
  mews_name TEXT NOT NULL CHECK (length(trim(mews_name)) > 0),
  internal_id TEXT NOT NULL CHECK (length(trim(internal_id)) > 0),
  internal_name TEXT NOT NULL CHECK (length(trim(internal_name)) > 0),
  mapping_status TEXT NOT NULL DEFAULT 'mapped' CHECK (mapping_status IN ('mapped', 'stale')),
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, location_id, type, mews_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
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

CREATE TABLE rate_merchandising (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  rate_product_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  styling TEXT,
  geo_targeting TEXT,
  cancellation_rules TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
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
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), eyebrow TEXT, long_description TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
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

CREATE TABLE user_locations (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,user_id,location_id),
  FOREIGN KEY (tenant_id,user_id) REFERENCES users(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id)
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
 icon_id TEXT REFERENCES icons(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,copy_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(tenant_id,amenities_features_id) REFERENCES "amenities_features"(tenant_id,id)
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
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), amenities_features_id TEXT REFERENCES "amenities_features"(id), amenities_features_name TEXT, icon_id TEXT REFERENCES icons(id),
  UNIQUE (tenant_id,setting_key),
  UNIQUE (tenant_id,id),
  CHECK ((target_table IS NULL) = (target_id IS NULL)),
  CHECK (target_table IS NULL OR (length(trim(target_table)) > 0 AND length(trim(target_id)) > 0)),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE "buildings" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), subheadline TEXT, short_description TEXT, long_description TEXT, feature_benefits TEXT, status TEXT, image_media_asset_id TEXT REFERENCES media_assets(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
);

CREATE TABLE "content_item_pointers" (
  tenant_id TEXT NOT NULL,
  content_item_id TEXT NOT NULL,
  working_revision_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, content_item_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (content_item_id) REFERENCES content_items (id)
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
  FOREIGN KEY (content_item_id) REFERENCES content_items (id)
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

CREATE TABLE "events" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  venue TEXT,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  recurrence_rule TEXT,
  capacity INTEGER,
  display_flag INTEGER NOT NULL DEFAULT 1,
  media_asset_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id)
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
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id)
);

CREATE TABLE media_placements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id TEXT NOT NULL,
  placement_type TEXT NOT NULL,
  alt_text_override TEXT,
  caption_override TEXT,
  description_override TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, target_table, target_id, placement_type, media_asset_id),
  UNIQUE (tenant_id, target_table, target_id, placement_type, display_order),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id)
);

CREATE TABLE "media_versions" (
  id TEXT PRIMARY KEY,
  media_asset_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  squarespace_asset_id TEXT NOT NULL,
  squarespace_url TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (media_asset_id, version),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id)
);

CREATE TABLE outlets (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, location_id TEXT,
      name TEXT NOT NULL, outlet_name TEXT, short_name TEXT, slug TEXT, status TEXT,
      outlet_type_id TEXT, short_description TEXT, long_description TEXT, hours_of_operation TEXT,
      address_line_1 TEXT, address_line_2 TEXT, city TEXT, state TEXT, postal_code TEXT,
      phone TEXT, email TEXT, website TEXT, instagram TEXT, facebook TEXT, yelp TEXT,
      reservations_url TEXT, google_maps_url TEXT, image_media_asset_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(tenant_id) REFERENCES tenants(id),
      FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
      FOREIGN KEY(tenant_id,outlet_type_id) REFERENCES outlet_types(tenant_id,id),
      FOREIGN KEY(tenant_id,image_media_asset_id) REFERENCES media_assets(tenant_id,id));

CREATE TABLE photo_hotspots (
  id TEXT PRIMARY KEY,
  media_asset_id TEXT NOT NULL,
  media_version INTEGER NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  amenity_id TEXT,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (amenity_id) REFERENCES "amenities_features" (id)
);

CREATE TABLE policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  type_id TEXT NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  image_name TEXT,
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT,
  cancellation_penalty_window INTEGER,
  cancellation_penalty_period_source_id TEXT,
  cancellation_full_forfeit_window INTEGER,
  cancellation_full_forfeit_period_source_id TEXT, amenities_features_id TEXT REFERENCES "amenities_features"(id), amenities_features_name TEXT, icon_id TEXT REFERENCES icons(id),
  UNIQUE (tenant_id,id,type_id),
  FOREIGN KEY (tenant_id,type_id) REFERENCES policy_types (tenant_id,id)
);

CREATE TABLE rate_card_configuration (
 tenant_id TEXT NOT NULL,rate_id TEXT NOT NULL,theme_id TEXT,default_card INTEGER CHECK(default_card IN (0,1)),
 desktop_overlay_position TEXT,mobile_overlay_position TEXT,desktop_overlay_source_option_id TEXT,mobile_overlay_source_option_id TEXT,
 miles_from_center REAL CHECK(miles_from_center>=0),postal_code TEXT,PRIMARY KEY(tenant_id,rate_id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES "rates"(tenant_id,id),FOREIGN KEY(tenant_id,theme_id) REFERENCES rate_card_themes(tenant_id,id));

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
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id)
);

CREATE TABLE "app_settings_locations" (
  tenant_id TEXT NOT NULL,
  setting_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,setting_id,location_id),
  FOREIGN KEY (tenant_id,setting_id) REFERENCES "app_settings"(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations(tenant_id,id)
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

CREATE TABLE "location_policies" (
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  policy_type TEXT NOT NULL DEFAULT 'property' CHECK (policy_type='property'),
  display_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id,location_id,policy_id),
  FOREIGN KEY (tenant_id,location_id) REFERENCES locations (tenant_id,id),
  FOREIGN KEY (tenant_id,policy_id,policy_type) REFERENCES policies (tenant_id,id,type_id)
);

CREATE TABLE "media_assets_metadata" (
  media_asset_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  description TEXT,
  caption TEXT,
  tags TEXT,                 -- JSON array of strings; Zod owns the shape
  attribution TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  current_version_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY (current_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (media_asset_id, current_version_id)
    REFERENCES "media_versions" (media_asset_id, id)
);

CREATE TABLE media_placement_flags (
  placement_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  excluded INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (placement_id) REFERENCES media_placements (id),
  FOREIGN KEY (tenant_id, placement_id) REFERENCES media_placements (tenant_id, id)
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
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY (from_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (to_version_id) REFERENCES "media_versions" (id)
);

CREATE TABLE media_version_files (
  version_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  cloudinary_public_id TEXT,
  cloudinary_version TEXT,
  sha256 TEXT,
  byte_size INTEGER,
  mime_type TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- Cloudinary keeps public_id stable across uploads and changes the delivery
  -- version. The pair identifies one delivered file; version_id is the PK.
  UNIQUE (tenant_id, cloudinary_public_id, cloudinary_version),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id)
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
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY (amenity_id) REFERENCES "amenities_features" (id),
  FOREIGN KEY (source_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (derived_from) REFERENCES photo_hotspot_mappings (id)
);

CREATE TABLE rate_card_geographic_settings (
 tenant_id TEXT NOT NULL,rate_id TEXT NOT NULL,mode TEXT NOT NULL DEFAULT 'none' CHECK(mode IN ('none','exclude_us','exclude_north_america','international_all','international_selected')),
 PRIMARY KEY(tenant_id,rate_id),UNIQUE(tenant_id,rate_id,mode),FOREIGN KEY(tenant_id,rate_id) REFERENCES rate_card_configuration(tenant_id,rate_id));

CREATE TABLE rate_policies (
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  policy_type TEXT NOT NULL DEFAULT 'rate' CHECK (policy_type='rate'),
  display_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id,rate_id,policy_id),
  FOREIGN KEY (tenant_id,rate_id) REFERENCES "rates" (tenant_id,id),
  FOREIGN KEY (tenant_id,policy_id,policy_type) REFERENCES policies (tenant_id,id,type_id)
);

CREATE TABLE "room_types" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  mews_room_category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), full_name TEXT, short_name TEXT, name_split_2 TEXT, short_description TEXT, long_description TEXT, benefit_statement TEXT, building_id TEXT REFERENCES "buildings"(id), square_feet TEXT, number_of_bedrooms INTEGER, number_of_beds INTEGER, is_suite INTEGER, is_room INTEGER, bed_type_source_id TEXT, number_of_units INTEGER, component_room INTEGER, active INTEGER, webflow_policy_ids TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
);

CREATE TABLE media_version_fingerprints (
  version_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  sha256 TEXT,
  phash TEXT,
  width INTEGER,
  height INTEGER,
  exif_orientation INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  FOREIGN KEY (tenant_id, version_id) REFERENCES media_version_files (tenant_id, version_id)
);

CREATE TABLE photo_hotspot_deletions (
  mapping_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (mapping_id) REFERENCES photo_hotspot_mappings (id),
  FOREIGN KEY (tenant_id, mapping_id) REFERENCES photo_hotspot_mappings (tenant_id, id)
);

CREATE TABLE photo_hotspot_drafts (
  mapping_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (mapping_id) REFERENCES photo_hotspot_mappings (id),
  FOREIGN KEY (tenant_id, mapping_id) REFERENCES photo_hotspot_mappings (tenant_id, id)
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
  FOREIGN KEY (mapping_id) REFERENCES photo_hotspot_mappings (id),
  FOREIGN KEY (media_asset_id) REFERENCES media_assets (id),
  FOREIGN KEY (from_version_id) REFERENCES "media_versions" (id),
  FOREIGN KEY (to_version_id) REFERENCES "media_versions" (id)
);

CREATE TABLE rate_card_eligible_regions (
 tenant_id TEXT NOT NULL,rate_id TEXT NOT NULL,mode TEXT NOT NULL DEFAULT 'international_selected' CHECK(mode='international_selected'),
 region TEXT NOT NULL CHECK(region IN ('europe','asia','mexico','canada','united_states')),PRIMARY KEY(tenant_id,rate_id,region),
 FOREIGN KEY(tenant_id,rate_id,mode) REFERENCES rate_card_geographic_settings(tenant_id,rate_id,mode) ON DELETE CASCADE);

CREATE TABLE room_type_amenities (
  room_type_id TEXT NOT NULL,
  amenity_id TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  excluded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_type_id, amenity_id),
  FOREIGN KEY (room_type_id) REFERENCES "room_types" (id),
  FOREIGN KEY (amenity_id) REFERENCES "amenities_features" (id)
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

CREATE TABLE room_type_policies (
  tenant_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  policy_type TEXT NOT NULL DEFAULT 'room_type' CHECK (policy_type='room_type'),
  display_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id,room_type_id,policy_id),
  FOREIGN KEY (tenant_id,room_type_id) REFERENCES "room_types" (tenant_id,id),
  FOREIGN KEY (tenant_id,policy_id,policy_type) REFERENCES policies (tenant_id,id,type_id)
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
  FOREIGN KEY (room_type_id) REFERENCES "room_types" (id),
  FOREIGN KEY (tenant_id, room_type_id) REFERENCES "room_types" (tenant_id, id)
);

CREATE TABLE room_type_reviews (
 id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,room_type_id TEXT NOT NULL,review TEXT,review_source TEXT,review_url TEXT,review_date TEXT,reviewer_name_or_handle TEXT,
 status TEXT CHECK(status IN ('draft','published','archived')),created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT,
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES "room_types"(tenant_id,id));

CREATE TABLE room_type_source_metadata (
 tenant_id TEXT NOT NULL,room_type_id TEXT NOT NULL,source_system TEXT NOT NULL,
 cms_locale_id TEXT,source_created_on TEXT,source_last_updated TEXT,source_last_published TEXT,
 source_is_archived INTEGER CHECK(source_is_archived IN (0,1)),source_is_draft INTEGER CHECK(source_is_draft IN (0,1)),
 PRIMARY KEY(tenant_id,room_type_id,source_system),FOREIGN KEY(tenant_id,room_type_id) REFERENCES "room_types"(tenant_id,id));

CREATE INDEX [idx_amenities_features_tenant_sort]
ON [amenities_features] (
  [tenant_id] ASC,
  [sort_order] ASC,
  [id] ASC
);

CREATE INDEX [idx_amenity_feature_by_scope]
ON [amenities_features] (
  [tenant_id] ASC,
  [is_global] ASC,
  [active] ASC,
  [type_id] ASC,
  [category_id] ASC
);

CREATE INDEX idx_amenity_feature_locations_location ON amenity_feature_locations(tenant_id,location_id,"amenity_feature_id");

CREATE UNIQUE INDEX [idx_amenity_feature_slug]
ON [amenities_features] (
  [tenant_id] ASC,
  [slug] ASC
);

CREATE INDEX idx_app_setting_locations_location ON "app_settings_locations"(tenant_id,location_id,setting_id);

CREATE INDEX idx_app_settings_group ON "app_settings"(tenant_id,group_name,portal_name,setting_key);

CREATE INDEX idx_app_settings_target ON "app_settings"(tenant_id,target_table,target_id);

CREATE INDEX idx_buildings_scope_sort
  ON "buildings" (tenant_id, location_id, sort_order, id);

CREATE INDEX idx_content_item_pointers_working
  ON "content_item_pointers" (tenant_id, working_revision_id);

CREATE INDEX idx_content_items_loc_status_updated
  ON content_items (tenant_id, location_id, status, updated_at DESC, id);

CREATE INDEX idx_content_items_scope_kind_status_updated
  ON content_items (tenant_id, kind, status, updated_at DESC, id);

CREATE INDEX idx_content_items_scope_location_kind_status_updated
  ON content_items (tenant_id, location_id, kind, status, updated_at DESC, id);

CREATE INDEX idx_content_items_tenant_kind ON content_items (tenant_id, kind);

CREATE INDEX idx_content_items_tenant_status_updated
  ON content_items (tenant_id, status, updated_at DESC, id);

CREATE INDEX idx_content_items_wordsmith_group
  ON content_items (tenant_id, group_name, portal_name, id);

CREATE INDEX idx_content_provenance_location
  ON content_provenance (tenant_id, location_id);

CREATE INDEX idx_content_provenance_source
  ON content_provenance (tenant_id, source_system, source_collection);

CREATE INDEX idx_content_revisions_item ON content_revisions (content_item_id);

CREATE INDEX idx_events_scope_display_starts
  ON "events" (tenant_id, location_id, display_flag, starts_at, id);

CREATE INDEX idx_events_tenant_display_created
  ON "events" (tenant_id, display_flag, created_at);

CREATE INDEX idx_events_tenant_display_starts
  ON "events" (tenant_id, display_flag, starts_at, id);

CREATE INDEX idx_hotspot_mapping_revisions_asset
  ON photo_hotspot_mapping_revisions (tenant_id, media_asset_id, to_version_id);

CREATE INDEX idx_hotspot_mapping_revisions_mapping
  ON photo_hotspot_mapping_revisions (tenant_id, mapping_id, created_at DESC);

CREATE INDEX idx_hotspot_mappings_duplicate
  ON photo_hotspot_mappings (tenant_id, duplicate_of);

CREATE INDEX idx_hotspot_mappings_tenant_amenity
  ON photo_hotspot_mappings (tenant_id, amenity_id);

CREATE INDEX idx_hotspot_mappings_tenant_media
  ON photo_hotspot_mappings (tenant_id, media_asset_id, placement_id, status, display_order);

CREATE INDEX idx_hotspot_mappings_tenant_review
  ON photo_hotspot_mappings (tenant_id, review_state, status);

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

CREATE INDEX idx_media_aliases_asset
  ON media_aliases (media_asset_id, alias_type);

CREATE INDEX idx_media_asset_metadata_tenant_status
  ON "media_assets_metadata" (tenant_id, status);

CREATE INDEX idx_media_assets_scope_id
  ON media_assets (tenant_id, location_id, id);

CREATE INDEX idx_media_assets_scope_kind
  ON media_assets (tenant_id, location_id, kind, id);

CREATE INDEX idx_media_assets_tenant ON media_assets (tenant_id);

CREATE UNIQUE INDEX idx_media_assets_tenant_id
  ON media_assets (tenant_id, id);

CREATE INDEX idx_media_assets_tenant_kind
  ON media_assets (tenant_id, kind, id);

CREATE INDEX idx_media_placement_flags_tenant
  ON media_placement_flags (tenant_id, excluded);

CREATE INDEX idx_media_placements_asset
  ON media_placements (tenant_id, media_asset_id);

CREATE INDEX idx_media_placements_target
  ON media_placements (tenant_id, target_table, target_id, placement_type, display_order);

CREATE UNIQUE INDEX idx_media_placements_tenant_id
  ON media_placements (tenant_id, id);

CREATE INDEX idx_media_revisions_asset
  ON media_revisions (tenant_id, media_asset_id, created_at DESC);

CREATE INDEX idx_media_revisions_tenant_action
  ON media_revisions (tenant_id, action, created_at DESC);

CREATE INDEX idx_media_version_files_asset
  ON media_version_files (tenant_id, media_asset_id);

CREATE UNIQUE INDEX idx_media_version_files_tenant_version
  ON media_version_files (tenant_id, version_id);

CREATE INDEX idx_media_version_fingerprints_phash
  ON media_version_fingerprints (tenant_id, phash);

CREATE INDEX idx_media_version_fingerprints_sha
  ON media_version_fingerprints (tenant_id, sha256);

CREATE INDEX idx_media_version_fingerprints_tenant_asset
  ON media_version_fingerprints (tenant_id, media_asset_id);

CREATE UNIQUE INDEX idx_media_versions_asset_id
  ON "media_versions" (media_asset_id, id);

CREATE INDEX idx_mews_mappings_internal
  ON mews_mappings (tenant_id, location_id, type, internal_id);

CREATE INDEX idx_mews_mappings_lookup
  ON mews_mappings (tenant_id, location_id, type, mapping_status);

CREATE INDEX idx_mews_reference_sync_type
  ON mews_reference_sync (tenant_id, reference_type, reference_id);

CREATE INDEX idx_parity_reports_collection
  ON parity_reports (tenant_id, collection, created_at DESC);

CREATE INDEX idx_photo_hotspot_deletions_tenant_asset
  ON photo_hotspot_deletions (tenant_id, media_asset_id);

CREATE INDEX idx_photo_hotspot_drafts_tenant_asset
  ON photo_hotspot_drafts (tenant_id, media_asset_id);

CREATE UNIQUE INDEX idx_photo_hotspot_mappings_tenant_id
  ON photo_hotspot_mappings (tenant_id, id);

CREATE INDEX idx_published_snapshots_lookup
  ON published_snapshots (tenant_id, location_id, collection, created_at DESC);

CREATE INDEX idx_rate_merchandising_scope_position
  ON rate_merchandising (tenant_id, location_id, position, id);

CREATE UNIQUE INDEX idx_review_content_items_scope_kind
  ON content_items (tenant_id,location_id,id,kind);

CREATE INDEX idx_review_extras_status_sort ON extras (tenant_id,status,sort_order,id);

CREATE UNIQUE INDEX idx_review_extras_tenant_id ON extras (tenant_id,id);

CREATE UNIQUE INDEX idx_review_rates_tenant_id ON "rates" (tenant_id, id);

CREATE UNIQUE INDEX idx_review_room_types_tenant_id
  ON "room_types" (tenant_id,id);

CREATE INDEX [idx_room_type_amenities_amenities_features]
ON [room_type_amenities] (
  [amenity_id] ASC
);

CREATE INDEX idx_room_type_amenities_room_order
  ON room_type_amenities (room_type_id, display_order);

CREATE INDEX idx_room_type_beds_by_type
  ON room_type_beds (tenant_id, bed_type_id, room_type_id);

CREATE INDEX idx_room_type_publication_status
  ON "room_type_publications" (tenant_id, status);

CREATE INDEX [idx_room_type_reviews]
ON [room_type_reviews] (
  [tenant_id] ASC,
  [room_type_id] ASC
);

CREATE INDEX idx_room_type_reviews_room
  ON room_type_reviews (tenant_id,room_type_id);

CREATE INDEX idx_room_types_scope_sort
  ON "room_types" (tenant_id, location_id, sort_order, id);

CREATE UNIQUE INDEX idx_room_types_tenant_id
  ON "room_types" (tenant_id, id);

CREATE INDEX idx_schema_fields_display_order
  ON schema_fields (tenant_id, table_name, sort_order, field_name);

CREATE INDEX idx_upgrades_tenant_status_created
  ON upgrades (tenant_id, status, created_at);

CREATE INDEX idx_user_locations_location ON user_locations(tenant_id,location_id,user_id);

CREATE INDEX idx_users_tenant_status_role ON users(tenant_id,status,role,email);

-- Required empty-database singleton (not copied from production).
INSERT INTO amenity_registry_revisions(id,revision) VALUES(1,0);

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

CREATE TRIGGER building_image_asset_tenant_update BEFORE UPDATE OF tenant_id ON media_assets WHEN EXISTS (SELECT 1 FROM "buildings" WHERE image_media_asset_id=OLD.id AND tenant_id<>NEW.tenant_id) BEGIN SELECT RAISE(ABORT,'Building image must belong to same tenant'); END;

CREATE TRIGGER building_image_same_tenant_insert BEFORE INSERT ON "buildings" WHEN NEW.image_media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets WHERE id=NEW.image_media_asset_id AND tenant_id=NEW.tenant_id) BEGIN SELECT RAISE(ABORT,'Building image must belong to same tenant'); END;

CREATE TRIGGER building_image_same_tenant_update BEFORE UPDATE OF image_media_asset_id,tenant_id ON "buildings" WHEN NEW.image_media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets WHERE id=NEW.image_media_asset_id AND tenant_id=NEW.tenant_id) BEGIN SELECT RAISE(ABORT,'Building image must belong to same tenant'); END;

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

CREATE TRIGGER media_assets_id_immutable
BEFORE UPDATE OF id ON media_assets
BEGIN
  SELECT RAISE(ABORT, 'media_id is immutable');
END;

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

CREATE TRIGGER policies_feature_validate_insert BEFORE INSERT ON policies
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

CREATE TRIGGER policies_feature_validate_update BEFORE UPDATE OF amenities_features_id ON policies
 WHEN NEW.amenities_features_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "amenities_features" WHERE id=NEW.amenities_features_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_amenities_features_tenant'); END;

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

CREATE TRIGGER policies_icon_validate_insert BEFORE INSERT ON policies
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER policies_icon_validate_update BEFORE UPDATE OF icon_id ON policies
 WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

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
