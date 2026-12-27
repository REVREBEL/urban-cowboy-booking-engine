-- d1-migration: apply-once

-- Consolidated schema and system defaults. No client data.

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
 updated_at TEXT NOT NULL DEFAULT (datetime('now')), category_id TEXT REFERENCES sys_content_categories(id),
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
  created_at TEXT NOT NULL DEFAULT (datetime('now')), full_name TEXT, short_name TEXT, address_line_1 TEXT, address_line_2 TEXT, city TEXT, state TEXT, postal_code TEXT, primary_phone TEXT, front_desk_operations_emails TEXT, reservations_email TEXT, sales_email TEXT, general_email TEXT, website TEXT, instagram TEXT, facebook TEXT, tripadvisor_url TEXT, short_description TEXT, long_description TEXT, location_details TEXT, google_maps_url TEXT, privacy_policy TEXT, terms_conditions TEXT, accessibility TEXT, youtube TEXT, linkedin_url TEXT,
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

CREATE TABLE rate_card_themes (
 id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,name TEXT NOT NULL,button_color TEXT,text_color TEXT,card_fill TEXT,rate_font TEXT,accent_color TEXT,legacy_option_ids_json TEXT, slug_name TEXT GENERATED ALWAYS AS (lower(replace(trim(name), ' ', '_'))) VIRTUAL, button_style TEXT NOT NULL DEFAULT 'Filled' CHECK (button_style IN ('Filled','Outline')), font_family_name TEXT, font_family_css_value TEXT, upload_font_family TEXT, fallback_font_names TEXT, fallback_font_css_value TEXT, upload_fallback_font TEXT, border_options TEXT NOT NULL DEFAULT 'None' CHECK (border_options IN ('None','Single Solid Line','Double Solid Line')), desktop_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK (desktop_overlay_position IN ('Low','Normal','High')), mobile_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK (mobile_overlay_position IN ('Low','Normal','High')), is_default_theme INTEGER NOT NULL DEFAULT 0 CHECK (is_default_theme IN (0,1)),
 UNIQUE(tenant_id,id),FOREIGN KEY(tenant_id) REFERENCES tenants(id));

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
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT,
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
  updated_at TEXT, is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)), icon_id TEXT REFERENCES icons(id), full_name TEXT, marketing_headline TEXT, marketing_subheadline TEXT, auto_include_in_rooms INTEGER CHECK(auto_include_in_rooms IN (0,1)),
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
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), eyebrow TEXT, long_description TEXT, promo_code TEXT, rate_access_code TEXT, slug TEXT, sort_order INTEGER,
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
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

CREATE TABLE rate_card_configuration (
 tenant_id TEXT NOT NULL,rate_id TEXT NOT NULL,theme_id TEXT,default_card INTEGER CHECK(default_card IN (0,1)),
 desktop_overlay_position TEXT,mobile_overlay_position TEXT,desktop_overlay_source_option_id TEXT,mobile_overlay_source_option_id TEXT,
 miles_from_center REAL CHECK(miles_from_center>=0),postal_code TEXT,PRIMARY KEY(tenant_id,rate_id),
 FOREIGN KEY(tenant_id,rate_id) REFERENCES "rates"(tenant_id,id),FOREIGN KEY(tenant_id,theme_id) REFERENCES rate_card_themes(tenant_id,id));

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

CREATE TABLE "room_types" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  mews_room_category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), full_name TEXT, short_name TEXT, name_split_2 TEXT, short_description TEXT, long_description TEXT, benefit_statement TEXT, building_id TEXT REFERENCES "buildings"(id), square_feet TEXT, number_of_bedrooms INTEGER, number_of_beds INTEGER, is_suite INTEGER, is_room INTEGER, bed_type_source_id TEXT, number_of_units INTEGER, component_room INTEGER, active INTEGER, webflow_policy_ids TEXT, square_feet_min INTEGER CHECK(square_feet_min>0), square_feet_max INTEGER CHECK(square_feet_max>=square_feet_min),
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

CREATE TABLE room_type_groups (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
 sort_order INTEGER NOT NULL CHECK(sort_order>=0), section_status TEXT NOT NULL CHECK(section_status IN ('designed','pending')),
 distance_from_lodge_feet INTEGER CHECK(distance_from_lodge_feet>=0),
 core_proximity TEXT NOT NULL DEFAULT 'unknown' CHECK(core_proximity IN ('core','near-core','away-from-core','unknown')),
 privacy_level TEXT NOT NULL DEFAULT 'unknown' CHECK(privacy_level IN ('standard','enhanced','unknown')),
 PRIMARY KEY(tenant_id,location_id,id), FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE room_type_group_buildings (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, group_id TEXT NOT NULL, building_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,location_id,group_id,building_id),
 FOREIGN KEY(tenant_id,location_id,group_id) REFERENCES room_type_groups(tenant_id,location_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id,building_id) REFERENCES buildings(tenant_id,location_id,id)
);

CREATE TABLE room_type_group_memberships (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, room_type_id TEXT NOT NULL, group_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,location_id,room_type_id),
 FOREIGN KEY(tenant_id,location_id,room_type_id) REFERENCES room_types(tenant_id,location_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id,group_id) REFERENCES room_type_groups(tenant_id,location_id,id)
);

CREATE TABLE room_classes (
 tenant_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, sort_order INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,name), FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE room_type_classes (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, room_class_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,room_type_id), FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,room_class_id) REFERENCES room_classes(tenant_id,id)
);

CREATE TABLE rooms (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, id TEXT NOT NULL, room_type_id TEXT NOT NULL,
 name TEXT NOT NULL, inventory_kind TEXT NOT NULL CHECK(inventory_kind IN ('physical-room','component-room')),
 mews_resource_id TEXT, PRIMARY KEY(tenant_id,location_id,id), UNIQUE(tenant_id,location_id,mews_resource_id),
 FOREIGN KEY(tenant_id,location_id,room_type_id) REFERENCES room_types(tenant_id,location_id,id)
);

CREATE TABLE room_components (
 tenant_id TEXT NOT NULL, location_id TEXT NOT NULL, room_id TEXT NOT NULL, component_room_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,location_id,room_id,component_room_id), CHECK(room_id<>component_room_id),
 FOREIGN KEY(tenant_id,location_id,room_id) REFERENCES rooms(tenant_id,location_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,location_id,component_room_id) REFERENCES rooms(tenant_id,location_id,id)
);

CREATE TABLE room_match_profiles (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, profile_key TEXT NOT NULL,
 card_tagline TEXT, card_description TEXT,
 dog_policy TEXT NOT NULL CHECK(dog_policy IN ('allowed','notAllowed','unknown')),
 age_policy TEXT NOT NULL CHECK(age_policy IN ('adultsOnly21','adult21Required','none')),
 PRIMARY KEY(tenant_id,room_type_id), UNIQUE(tenant_id,profile_key),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE room_match_party_scores (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, party_type TEXT NOT NULL CHECK(party_type IN ('partner','friends','family','solo')),
 score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 5), PRIMARY KEY(tenant_id,room_type_id,party_type),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE
);

CREATE TABLE match_interests (
 tenant_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, sort_order INTEGER NOT NULL,
 scoring_basis TEXT NOT NULL CHECK(scoring_basis IN ('configured','feature','group')),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE room_match_interest_scores (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, interest_id TEXT NOT NULL,
 score INTEGER CHECK(score BETWEEN 0 AND 5), priority INTEGER CHECK(priority>=0), match_reason TEXT,
 PRIMARY KEY(tenant_id,room_type_id,interest_id), CHECK(score IS NOT NULL OR priority IS NOT NULL OR match_reason IS NOT NULL),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,interest_id) REFERENCES match_interests(tenant_id,id)
);

CREATE TABLE room_type_name_aliases (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, alias TEXT NOT NULL, PRIMARY KEY(tenant_id,room_type_id,alias),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE room_type_bed_configurations (
 tenant_id TEXT NOT NULL, room_type_id TEXT NOT NULL, bed_type_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,room_type_id), FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,bed_type_id) REFERENCES bed_types(tenant_id,id)
);

CREATE TABLE review_sources (
 tenant_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, sort_order INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,name), FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE media_source_references (
 tenant_id TEXT NOT NULL, source_system TEXT NOT NULL CHECK(source_system IN ('webflow_cms','mews')),
 source_collection TEXT NOT NULL, source_item_id TEXT NOT NULL, source_field TEXT NOT NULL,
 source_ordinal INTEGER NOT NULL CHECK(source_ordinal>=0), source_file_id TEXT, source_url TEXT,
 source_value_json TEXT NOT NULL CHECK(json_valid(source_value_json)), candidate_media_asset_id TEXT,
 source_snapshot_date TEXT NOT NULL,
 PRIMARY KEY(tenant_id,source_system,source_collection,source_item_id,source_field,source_ordinal),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id), FOREIGN KEY(tenant_id,candidate_media_asset_id) REFERENCES media_assets(tenant_id,id)
);

CREATE TABLE photo_hotspot_import_queue (
 tenant_id TEXT NOT NULL, source_id TEXT NOT NULL, source_file_id TEXT NOT NULL, source_url TEXT NOT NULL,
 amenity_id TEXT NOT NULL, source_x REAL NOT NULL CHECK(source_x BETWEEN 0 AND 1), source_y REAL NOT NULL CHECK(source_y BETWEEN 0 AND 1),
 source_display_order INTEGER, source_active INTEGER CHECK(source_active IN (0,1)), source_is_draft INTEGER NOT NULL CHECK(source_is_draft IN (0,1)),
 source_is_archived INTEGER NOT NULL CHECK(source_is_archived IN (0,1)), source_name TEXT NOT NULL, source_slug TEXT NOT NULL,
 candidate_media_asset_id TEXT, source_snapshot_date TEXT NOT NULL,
 review_state TEXT NOT NULL CHECK(review_state IN ('asset_identity_matched','asset_identity_unresolved')),
 PRIMARY KEY(tenant_id,source_id), FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
 FOREIGN KEY(tenant_id,candidate_media_asset_id) REFERENCES media_assets(tenant_id,id),
 CHECK((candidate_media_asset_id IS NOT NULL)=(review_state='asset_identity_matched'))
);

CREATE TABLE sys_border_styles (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sys_button_styles (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sys_websafe_fonts (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  css_family TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE ref_colors (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  hex_value TEXT NOT NULL CHECK(typeof(hex_value)='text' AND length(hex_value)=7 AND instr(hex_value,char(0))=0 AND hex_value GLOB '#[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]'),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name)
);

CREATE TABLE ref_fonts (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  css_family TEXT NOT NULL,
  source_uri TEXT,
  file_path TEXT CHECK(file_path IS NULL OR (typeof(file_path)='text' AND length(trim(file_path))>0 AND instr(file_path,char(0))=0)),
  fallback_font_code TEXT NOT NULL DEFAULT 'sans_serif' REFERENCES sys_websafe_fonts(code),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  PRIMARY KEY(tenant_id,code)
);

CREATE TABLE ref_font_pairs (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  primary_font_code TEXT NOT NULL,
  secondary_font_code TEXT NOT NULL,
  PRIMARY KEY(tenant_id,code),
  FOREIGN KEY(tenant_id,primary_font_code) REFERENCES ref_fonts(tenant_id,code),
  FOREIGN KEY(tenant_id,secondary_font_code) REFERENCES ref_fonts(tenant_id,code)
);

CREATE TABLE ref_themes (
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  button_color_code TEXT,
  text_color_code TEXT,
  font_pair_code TEXT,
  accent_color_code TEXT,
  card_fill_color_code TEXT,
  slug_name TEXT GENERATED ALWAYS AS (lower(replace(trim(name), ' ', '_'))) VIRTUAL,
  button_style_code TEXT NOT NULL DEFAULT 'filled' REFERENCES sys_button_styles(code),
  border_style_code TEXT NOT NULL DEFAULT 'none' REFERENCES sys_border_styles(code),
  PRIMARY KEY(tenant_id,code),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id,button_color_code) REFERENCES ref_colors(tenant_id,code),
  FOREIGN KEY(tenant_id,text_color_code) REFERENCES ref_colors(tenant_id,code),
  FOREIGN KEY(tenant_id,accent_color_code) REFERENCES ref_colors(tenant_id,code),
  FOREIGN KEY(tenant_id,card_fill_color_code) REFERENCES ref_colors(tenant_id,code),
  FOREIGN KEY(tenant_id,font_pair_code) REFERENCES ref_font_pairs(tenant_id,code)
);

CREATE TABLE match_feature_definitions (
 tenant_id TEXT NOT NULL,
 feature_key TEXT NOT NULL CHECK(feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom')),
 name TEXT NOT NULL,
 evaluation_mode TEXT NOT NULL CHECK(evaluation_mode IN ('amenity','curated','derived')),
 PRIMARY KEY(tenant_id,feature_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE match_feature_amenities (
 tenant_id TEXT NOT NULL,
 feature_key TEXT NOT NULL,
 amenity_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_key,amenity_id),
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE "room_match_features" (
 tenant_id TEXT NOT NULL,
 room_type_id TEXT NOT NULL,
 feature_key TEXT NOT NULL CHECK(feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom')),
 verified INTEGER NOT NULL CHECK(verified IN (0,1)),
 PRIMARY KEY(tenant_id,room_type_id,feature_key),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key) ON DELETE RESTRICT
);

CREATE TABLE "media_revisions" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('create_new', 'link_existing', 'replace', 'retire', 'set_placement', 'remove_placement')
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
  FOREIGN KEY (from_version_id) REFERENCES media_versions (id),
  FOREIGN KEY (to_version_id) REFERENCES media_versions (id)
);

CREATE TABLE sys_overlay_positions (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE rate_cards (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT,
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
  PRIMARY KEY(tenant_id, id),
  FOREIGN KEY(tenant_id, theme_id) REFERENCES ref_themes(tenant_id, code),
  FOREIGN KEY(desktop_overlay_position_code) REFERENCES sys_overlay_positions(code),
  FOREIGN KEY(mobile_overlay_position_code) REFERENCES sys_overlay_positions(code),
  CHECK(is_default_theme=0 OR theme_id IS NOT NULL)
);

CREATE TABLE rate_card_assignments (
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, rate_id),
  FOREIGN KEY(tenant_id, rate_id) REFERENCES rates(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, card_id) REFERENCES rate_cards(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE "extras" (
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
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (tenant_id, icon_media_asset_id) REFERENCES media_assets (tenant_id, id),
  CHECK (status IN ('draft','published','archived')),
  CHECK (quantity_cap IS NULL OR quantity_cap >= 0),
  CHECK (quantity_cap IS NULL OR quantity_cap = CAST(quantity_cap AS INTEGER))
);

CREATE TABLE location_extras (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  extra_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, location_id, extra_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, extra_id) REFERENCES extras (tenant_id, id)
);

CREATE TABLE "upgrades" (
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
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets (tenant_id, id),
  CHECK (status IN ('draft','published','archived'))
);

CREATE TABLE sys_policy_types (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);

CREATE TABLE sys_time_units (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE
);

CREATE TABLE sys_geo_regions (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE policy_source_lineage (
  policy_id TEXT NOT NULL,
  source_policy_id TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK(source_kind IN ('definition','assignment_copy')),
  amenities_features_id TEXT,
  amenities_features_name TEXT,
  cancellation_penalty_period_source_id TEXT,
  cancellation_full_forfeit_period_source_id TEXT,
  legacy_target_table TEXT,
  legacy_target_id TEXT,
  PRIMARY KEY(source_policy_id)
);

CREATE TABLE policy_assignment_lineage (
  assignment_id TEXT NOT NULL,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  definition_id TEXT NOT NULL,
  PRIMARY KEY(source,source_id)
);

CREATE TABLE "policies" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  type_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  full_name TEXT,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_headline TEXT,
  benefit_body TEXT,
  marketing_headline TEXT,
  marketing_subheadline TEXT,
  image_name TEXT,
  image_path TEXT,
  icon_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  availability_scope TEXT NOT NULL DEFAULT 'unknown'
    CHECK(availability_scope IN ('unknown','tenant','location')),
  cancellation_penalty_window INTEGER
    CHECK(cancellation_penalty_window IS NULL OR cancellation_penalty_window>=0),
  cancellation_penalty_timeline_id TEXT REFERENCES sys_time_units(code),
  cancellation_full_forfeit_window INTEGER
    CHECK(cancellation_full_forfeit_window IS NULL OR cancellation_full_forfeit_window>=0),
  cancellation_full_forfeit_timeline_id TEXT REFERENCES sys_time_units(code),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(tenant_id,id),
  UNIQUE(tenant_id,id,type_id),
  UNIQUE(tenant_id,slug),
  FOREIGN KEY(type_id) REFERENCES sys_policy_types(code),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id)
);

CREATE TABLE policy_assignments (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  policy_type_id TEXT NOT NULL,
  location_id TEXT,
  room_type_id TEXT,
  rate_id TEXT,
  is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  member_only INTEGER NOT NULL DEFAULT 0 CHECK(member_only IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  override_priority INTEGER NOT NULL DEFAULT 0,
  booking_start_date TEXT, booking_start_time TEXT,
  booking_end_date TEXT, booking_end_time TEXT,
  stay_start_date TEXT, stay_start_time TEXT,
  stay_end_date TEXT, stay_end_time TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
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
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  tenant_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(tenant_id,policy_id,location_id),
  FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

CREATE TABLE editorial_entity_links (
  tenant_id TEXT NOT NULL,
  content_item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  group_location_id TEXT,
  location_id TEXT,
  building_id TEXT,
  room_type_id TEXT,
  room_type_group_id TEXT,
  amenity_id TEXT,
  policy_definition_id TEXT,
  rate_id TEXT,
  extra_id TEXT,
  outlet_id TEXT,
  event_id TEXT,
  upgrade_id TEXT,
  icon_id TEXT,
  rate_theme_id TEXT,
  setting_id TEXT,
  copy_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, content_item_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (content_item_id) REFERENCES content_items (id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, group_location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, building_id) REFERENCES buildings (tenant_id, id),
  FOREIGN KEY (room_type_id) REFERENCES room_types (id),
  FOREIGN KEY (tenant_id, group_location_id, room_type_group_id)
    REFERENCES room_type_groups (tenant_id, location_id, id),
  FOREIGN KEY (amenity_id) REFERENCES amenities_features (id),
  FOREIGN KEY (policy_definition_id) REFERENCES policies (id),
  FOREIGN KEY (rate_id) REFERENCES rates (id),
  FOREIGN KEY (extra_id) REFERENCES extras (id),
  FOREIGN KEY (outlet_id) REFERENCES outlets (id),
  FOREIGN KEY (event_id) REFERENCES events (id),
  FOREIGN KEY (upgrade_id) REFERENCES upgrades (id),
  FOREIGN KEY (icon_id) REFERENCES icons (id),
  FOREIGN KEY (rate_theme_id) REFERENCES rate_card_themes (id),
  FOREIGN KEY (setting_id) REFERENCES app_settings (id),
  FOREIGN KEY (copy_id) REFERENCES app_copy (id),
  CHECK ((group_location_id IS NULL) = (room_type_group_id IS NULL)),
  CHECK (
    (CASE WHEN group_location_id IS NOT NULL AND room_type_group_id IS NOT NULL THEN 1 ELSE 0 END) +
    (location_id IS NOT NULL) + (building_id IS NOT NULL) + (room_type_id IS NOT NULL) +
    (amenity_id IS NOT NULL) + (policy_definition_id IS NOT NULL) + (rate_id IS NOT NULL) +
    (extra_id IS NOT NULL) + (outlet_id IS NOT NULL) + (event_id IS NOT NULL) +
    (upgrade_id IS NOT NULL) + (icon_id IS NOT NULL) + (rate_theme_id IS NOT NULL) +
    (setting_id IS NOT NULL) + (copy_id IS NOT NULL) = 1
  ),
  CHECK (kind IN (
    'rate_card','add_on','event','offer','upgrade','policy','instagram','outlet','site_settings',
    'amenity_content','room_amenities','room_gallery','location_profile','building_content'
  ))
);

CREATE TABLE ref_geo_rules (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'none'
    CHECK(mode IN ('none','exclude_us','exclude_north_america','international_all','international_selected')),
  PRIMARY KEY(tenant_id,rate_id),
  UNIQUE(tenant_id,rate_id,mode),
  FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE ref_geo_rule_regions (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  region_id TEXT NOT NULL REFERENCES sys_geo_regions(code),
  mode TEXT NOT NULL DEFAULT 'international_selected' CHECK(mode='international_selected'),
  PRIMARY KEY(tenant_id,rate_id,region_id),
  FOREIGN KEY(tenant_id,rate_id,mode) REFERENCES ref_geo_rules(tenant_id,rate_id,mode) ON DELETE CASCADE
);

CREATE TABLE rate_geo_rule_lineage (
  setting_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  rate_id TEXT,
  payload TEXT,
  disposition TEXT NOT NULL CHECK(disposition IN ('migrated','orphaned')),
  migrated_mode TEXT,
  migrated_regions TEXT
);

CREATE TABLE rate_geo_target_lineage (
  tenant_id TEXT NOT NULL,
  slug_name TEXT NOT NULL,
  geo_group TEXT NOT NULL,
  is_domestic INTEGER NOT NULL CHECK(is_domestic IN (0,1)),
  is_north_america INTEGER NOT NULL CHECK(is_north_america IN (0,1)),
  is_international INTEGER NOT NULL CHECK(is_international IN (0,1)),
  app_setting_id TEXT NOT NULL,
  portal_name TEXT NOT NULL
);

CREATE TABLE sys_app_copy (
  copy_key TEXT PRIMARY KEY NOT NULL,
  group_name TEXT NOT NULL DEFAULT 'General',
  portal_name TEXT NOT NULL,
  description TEXT,
  default_text TEXT NOT NULL DEFAULT '',
  value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
  default_icon_path TEXT,
  is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT(datetime('now')), group_id TEXT REFERENCES sys_app_copy_groups(id), subgroup TEXT, subgroup_description TEXT, max_characters INTEGER
  CHECK(max_characters IS NULL OR (typeof(max_characters) = 'integer' AND max_characters > 0 AND value_type = 'text')), content_slot TEXT
  CHECK(content_slot IS NULL OR (length(trim(content_slot)) > 0 AND content_slot = trim(content_slot))),
  UNIQUE(copy_key,is_global,value_type),
  CHECK(
    (value_type='text' AND default_icon_path IS NULL)
    OR (value_type='icon' AND default_text='' AND default_icon_path IS NOT NULL AND length(trim(default_icon_path))>0)
  )
);

CREATE TABLE "app_copy" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  copy_key TEXT NOT NULL,
  is_global INTEGER NOT NULL CHECK(is_global IN (0,1)),
  value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
  custom_text TEXT,
  amenity_id TEXT,
  icon_id TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(tenant_id,id),
  UNIQUE(tenant_id,copy_key),
  UNIQUE(tenant_id,id,is_global,value_type),
  FOREIGN KEY(copy_key,is_global,value_type) REFERENCES sys_app_copy(copy_key,is_global,value_type),
  FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
  CHECK(value_type='text' OR custom_text IS NULL)
);

CREATE TABLE app_copy_locations (
  tenant_id TEXT NOT NULL,
  copy_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  global_flag INTEGER NOT NULL DEFAULT 0 CHECK(global_flag=0),
  value_type TEXT NOT NULL DEFAULT 'text' CHECK(value_type IN ('text','icon')),
  custom_text TEXT,
  icon_id TEXT,
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(tenant_id,copy_id,location_id),
  FOREIGN KEY(tenant_id,copy_id,global_flag,value_type) REFERENCES app_copy(tenant_id,id,is_global,value_type) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
  CHECK(
    (value_type='text' AND custom_text IS NOT NULL AND icon_id IS NULL)
    OR (value_type='icon' AND custom_text IS NULL AND icon_id IS NOT NULL)
  )
);

CREATE TABLE activities (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  full_name TEXT,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_headline TEXT,
  benefit_body TEXT,
  marketing_headline TEXT,
  marketing_subheadline TEXT,
  image_name TEXT,
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, slug),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE activity_locations (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json) AND json_type(overrides_json)='object'),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, activity_id, location_id),
  FOREIGN KEY(tenant_id, activity_id) REFERENCES activities(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id)
);

CREATE TABLE "outlets" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  name TEXT NOT NULL,
  outlet_name TEXT,
  short_name TEXT,
  slug TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  outlet_type_id TEXT,
  short_description TEXT,
  long_description TEXT,
  hours_of_operation TEXT,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  latitude REAL,
  longitude REAL,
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
  UNIQUE(tenant_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, outlet_type_id) REFERENCES outlet_types(tenant_id, id),
  FOREIGN KEY(tenant_id, image_media_asset_id) REFERENCES media_assets(tenant_id, id)
);

CREATE TABLE "events" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  title TEXT NOT NULL,
  slug TEXT,
  short_description TEXT,
  long_description TEXT,
  description TEXT,
  read_more_url TEXT,
  adults_only_21 INTEGER CHECK(adults_only_21 IN (0,1)),
  venue_type TEXT NOT NULL DEFAULT 'unknown' CHECK(venue_type IN ('onsite','offsite','custom','unknown')),
  venue_outlet_id TEXT,
  venue_building_id TEXT,
  venue_name TEXT,
  venue TEXT,
  venue_address TEXT,
  onsite_location_id TEXT GENERATED ALWAYS AS (CASE WHEN venue_type='onsite' THEN location_id END) VIRTUAL,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  starts_at TEXT NOT NULL CHECK(julianday(starts_at) IS NOT NULL),
  ends_at TEXT CHECK(ends_at IS NULL OR (julianday(ends_at) IS NOT NULL AND julianday(ends_at)>=julianday(starts_at))),
  recurrence_type TEXT NOT NULL DEFAULT 'one_time' CHECK(recurrence_type IN ('one_time','daily','weekly','monthly')),
  repeat_every INTEGER NOT NULL DEFAULT 1 CHECK(repeat_every>0),
  recurrence_end_at TEXT CHECK(recurrence_end_at IS NULL OR (julianday(recurrence_end_at) IS NOT NULL AND julianday(recurrence_end_at)>=julianday(starts_at))),
  recurrence_rule TEXT,
  capacity INTEGER CHECK(capacity IS NULL OR capacity>=0),
  display_flag INTEGER NOT NULL DEFAULT 1 CHECK(display_flag IN (0,1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  media_asset_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  mutation_version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))), source TEXT CHECK(source IS NULL OR length(trim(source)) > 0), external_key TEXT CHECK(
  (source IS NULL AND external_key IS NULL)
  OR (source IS NOT NULL AND external_key IS NOT NULL AND length(trim(external_key)) > 0)
), is_locked INTEGER NOT NULL DEFAULT 0 CHECK(is_locked IN (0,1)), latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90), longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180), distance_miles REAL CHECK(distance_miles IS NULL OR distance_miles >= 0), proximity_tier TEXT CHECK(
  proximity_tier IS NULL OR proximity_tier IN ('On-Property', 'Short Drive', 'Regional Day Trip')
), source_image_url TEXT, venue_id TEXT REFERENCES event_venues(id) ON DELETE RESTRICT, event_status TEXT NOT NULL DEFAULT 'scheduled'
  CHECK(event_status IN ('scheduled', 'postponed', 'sold_out', 'canceled')),
  UNIQUE(tenant_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, venue_outlet_id) REFERENCES outlets(tenant_id, id),
  FOREIGN KEY(tenant_id, venue_building_id) REFERENCES buildings(tenant_id, id),
  FOREIGN KEY(tenant_id, onsite_location_id, venue_outlet_id) REFERENCES outlets(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id, onsite_location_id, venue_building_id) REFERENCES buildings(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id, media_asset_id) REFERENCES media_assets(tenant_id, id),
  CHECK((venue_type='onsite' AND location_id IS NOT NULL AND (venue_outlet_id IS NOT NULL)+(venue_building_id IS NOT NULL)=1 AND venue_name IS NULL)
     OR (venue_type='offsite' AND venue_building_id IS NULL AND (venue_outlet_id IS NOT NULL)+(venue_name IS NOT NULL)=1)
     OR (venue_type='custom' AND venue_name IS NOT NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)
     OR (venue_type='unknown' AND venue_name IS NULL AND venue_outlet_id IS NULL AND venue_building_id IS NULL)),
  CHECK(recurrence_type<>'one_time' OR (repeat_every=1 AND recurrence_end_at IS NULL))
);

CREATE TABLE event_recurrence_weekdays (
  tenant_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, event_id, weekday),
  FOREIGN KEY(tenant_id, event_id) REFERENCES events(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE guest_contacts (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  email_ciphertext BLOB NOT NULL CHECK(length(email_ciphertext) > 16),
  email_nonce BLOB NOT NULL CHECK(length(email_nonce) = 12),
  encryption_key_version TEXT NOT NULL,
  email_hmac BLOB NOT NULL CHECK(length(email_hmac) = 32),
  hmac_key_version TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, hmac_key_version, email_hmac),
  UNIQUE(encryption_key_version, email_nonce),
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TABLE "guest_sessions" (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  anonymous_id TEXT NOT NULL,
  consent_status TEXT NOT NULL DEFAULT 'unknown',
  contact_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id),
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TABLE email_captures (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, session_id) REFERENCES guest_sessions(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE saved_room_matches (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  contact_id TEXT,
  room_category_id TEXT,
  check_in TEXT NOT NULL CHECK(date(check_in) IS NOT NULL AND check_in = date(check_in)),
  check_out TEXT NOT NULL CHECK(date(check_out) IS NOT NULL AND check_out = date(check_out) AND check_out > check_in),
  adults INTEGER NOT NULL DEFAULT 2 CHECK(adults >= 1),
  children INTEGER NOT NULL DEFAULT 0 CHECK(children >= 0),
  party_type TEXT NOT NULL DEFAULT 'partner' CHECK(party_type IN ('partner','friends','family','solo')),
  dog INTEGER NOT NULL DEFAULT 0 CHECK(dog IN (0,1)),
  algorithm_version TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, location_id, session_id) REFERENCES guest_sessions(tenant_id, location_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id) ON DELETE SET NULL,
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TABLE guest_consent_events (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  session_id TEXT,
  purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email', 'booking_recovery', 'marketing', 'analytics')),
  decision TEXT NOT NULL CHECK(decision IN ('granted', 'withdrawn', 'denied')),
  notice_version TEXT NOT NULL,
  source TEXT NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, session_id) REFERENCES guest_sessions(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE "recovery_campaigns" (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  template_key TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'booking_recovery' CHECK(purpose IN ('saved_match_email', 'booking_recovery', 'marketing')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'paused', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id)
);

CREATE TABLE booking_carts (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'abandoned', 'recovered', 'completed', 'expired')),
  last_step TEXT,
  check_in TEXT,
  check_out TEXT,
  adults INTEGER CHECK(adults IS NULL OR adults >= 1),
  children INTEGER CHECK(children IS NULL OR children >= 0),
  locale TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_term TEXT,
  utm_content TEXT,
  gclid TEXT,
  fbclid TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  mutation_version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, id),
  UNIQUE(tenant_id, location_id, session_id, id),
  FOREIGN KEY(tenant_id, location_id, session_id) REFERENCES guest_sessions(tenant_id, location_id, id) ON DELETE CASCADE,
  CHECK(check_in IS NULL OR (date(check_in) IS NOT NULL AND check_in = date(check_in))),
  CHECK(check_out IS NULL OR (date(check_out) IS NOT NULL AND check_out = date(check_out) AND (check_in IS NULL OR check_out > check_in))),
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TABLE booking_cart_rooms (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position >= 1),
  mews_room_category_id TEXT NOT NULL,
  mews_rate_id TEXT,
  adults INTEGER NOT NULL CHECK(adults >= 1),
  children INTEGER NOT NULL DEFAULT 0 CHECK(children >= 0),
  PRIMARY KEY(tenant_id, cart_id, position),
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE booking_cart_extras (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  mews_product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  PRIMARY KEY(tenant_id, cart_id, mews_product_id),
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE booking_recovery_tokens (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  token_hash BLOB NOT NULL UNIQUE CHECK(length(token_hash) = 32),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  redemption_id TEXT,
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE,
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TABLE booking_reservation_links (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  reservation_group_ciphertext BLOB NOT NULL CHECK(length(reservation_group_ciphertext) > 16),
  nonce BLOB NOT NULL CHECK(length(nonce) = 12),
  key_version TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, cart_id),
  UNIQUE(key_version, nonce),
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE,
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TABLE guest_email_deliveries (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  match_id TEXT,
  cart_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'simulated', 'sent', 'failed', 'cancelled')),
  idempotency_key TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  sent_at TEXT,
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  expires_at TEXT NOT NULL,
  claim_token TEXT,
  claimed_at TEXT,
  lease_expires_at TEXT,
  last_error_code TEXT,
  UNIQUE(tenant_id, idempotency_key),
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id),
  FOREIGN KEY(tenant_id, campaign_id) REFERENCES recovery_campaigns(tenant_id, id),
  FOREIGN KEY(tenant_id, match_id) REFERENCES saved_room_matches(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE,
  CHECK((match_id IS NOT NULL) + (cart_id IS NOT NULL) <= 1)
);

CREATE TABLE instagram_posts (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name))>0),
  slug TEXT NOT NULL CHECK(length(trim(slug))>0),
  media_type TEXT NOT NULL CHECK(media_type IN ('post','reel','unknown')),
  caption TEXT,
  caption_rich_text TEXT,
  instagram_url TEXT NOT NULL CHECK(length(trim(instagram_url))>0),
  image_asset_id TEXT,
  image_url TEXT,
  shortcode TEXT NOT NULL CHECK(length(trim(shortcode))>0),
  instagram_username TEXT NOT NULL CHECK(length(trim(instagram_username))>0),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order>=0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, slug),
  UNIQUE(tenant_id, location_id, shortcode),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, image_asset_id) REFERENCES media_assets(tenant_id, id),
  CHECK(published_at IS NULL OR julianday(published_at) IS NOT NULL),
  -- Bi-directional published_at <-> status invariant:
  -- 1. If published, must have a valid published_at timestamp
  CHECK(status<>'published' OR published_at IS NOT NULL),
  -- 2. If NOT published (draft/archived), published_at must be NULL
  CHECK(status='published' OR published_at IS NULL)
);

CREATE TABLE "analytics_daily" (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT ''
    CHECK (currency = '' OR (length(currency) = 3 AND currency GLOB '[A-Z][A-Z][A-Z]')),
  value REAL NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, location_id, day, metric, currency),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

CREATE TABLE sys_content_categories (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE system_roles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);

CREATE TABLE system_permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);

CREATE TABLE system_users (
  id TEXT PRIMARY KEY,
  auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access' CHECK(auth_provider='cloudflare_access'),
  external_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT,
  role_id TEXT NOT NULL REFERENCES system_roles(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE system_user_tenant_access (
  id TEXT PRIMARY KEY,
  system_user_id TEXT NOT NULL REFERENCES system_users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  access_mode TEXT NOT NULL DEFAULT 'read' CHECK(access_mode IN ('read','delegated')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(system_user_id,tenant_id)
);

CREATE TABLE system_user_tenant_permissions (
  access_id TEXT NOT NULL REFERENCES system_user_tenant_access(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES system_permissions(id),
  PRIMARY KEY(access_id,permission_id)
);

CREATE TABLE tenant_hostnames (
  hostname TEXT PRIMARY KEY NOT NULL COLLATE NOCASE
    CHECK (length(hostname) BETWEEN 1 AND 253
      AND hostname = lower(hostname) COLLATE BINARY
      AND hostname NOT GLOB '*[^a-z0-9.-]*'
      AND hostname NOT LIKE '.%' AND hostname NOT LIKE '%.'
      AND hostname NOT LIKE '%..%'
      AND hostname NOT LIKE '-%' AND hostname NOT LIKE '%-'
      AND hostname NOT LIKE '%.-%' AND hostname NOT LIKE '%-.%'),
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE custom_themes (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
  tenant_id TEXT REFERENCES tenants(id) ON DELETE RESTRICT,
  theme_key TEXT NOT NULL CHECK (length(trim(theme_key)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  draft_version INTEGER CHECK (draft_version IS NULL OR (typeof(draft_version)='integer' AND draft_version > 0)),
  published_version INTEGER CHECK (published_version IS NULL OR (typeof(published_version)='integer' AND published_version > 0)),
  published_at TEXT,
  created_by TEXT NOT NULL CHECK (length(trim(created_by)) > 0),
  updated_by TEXT NOT NULL CHECK (length(trim(updated_by)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((tenant_id IS NULL AND theme_key='default') OR
         (tenant_id IS NOT NULL AND theme_key<>'default')),
  CHECK ((published_version IS NULL AND published_at IS NULL) OR
         (published_version IS NOT NULL AND published_at IS NOT NULL AND datetime(published_at) IS NOT NULL)),
  CHECK (draft_version IS NULL OR published_version IS NULL OR draft_version > published_version),
  FOREIGN KEY (id,draft_version) REFERENCES custom_theme_revisions(theme_id,version) ON DELETE RESTRICT,
  FOREIGN KEY (id,published_version) REFERENCES custom_theme_revisions(theme_id,version) ON DELETE RESTRICT
);

CREATE TABLE custom_theme_revisions (
  theme_id TEXT NOT NULL REFERENCES custom_themes(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (typeof(version)='integer' AND version > 0),
  light_tokens_json TEXT NOT NULL CHECK (json_valid(light_tokens_json) AND json_type(light_tokens_json)='object'),
  dark_tokens_json TEXT NOT NULL CHECK (json_valid(dark_tokens_json) AND json_type(dark_tokens_json)='object'),
  dimensions_json TEXT NOT NULL CHECK (json_valid(dimensions_json) AND json_type(dimensions_json)='object'),
  actor TEXT NOT NULL CHECK (length(trim(actor)) > 0),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (theme_id,version)
);

CREATE TABLE squarespace_room_products (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
  mews_sku TEXT NOT NULL CHECK (length(trim(mews_sku)) > 0),
  squarespace_product_id TEXT NOT NULL CHECK (length(trim(squarespace_product_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, room_type_id),
  -- The mapping key is the immutable Mews room category id; a SKU can map to at
  -- most one room type per tenant, and one product can hold images for at most
  -- one room type per tenant. Both directions are unique so a mis-keyed backfill
  -- row cannot silently steal another room's product.
  UNIQUE (tenant_id, mews_sku),
  UNIQUE (tenant_id, squarespace_product_id)
);

CREATE TABLE squarespace_pending_images (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  pending_image_id TEXT NOT NULL CHECK (length(trim(pending_image_id)) > 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  squarespace_product_id TEXT NOT NULL CHECK (length(trim(squarespace_product_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, pending_image_id)
);

CREATE TABLE sys_app_copy_groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE CHECK(length(trim(name)) > 0),
  description TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order >= 0)
, setting_key TEXT REFERENCES sys_app_settings(setting_key));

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

CREATE TABLE event_venues (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  venue_name TEXT NOT NULL CHECK(length(trim(venue_name)) > 0),
  venue_address TEXT CHECK(venue_address IS NULL OR length(trim(venue_address)) > 0),
  latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
  distance_miles REAL CHECK(distance_miles IS NULL OR distance_miles >= 0),
  proximity_tier TEXT CHECK(proximity_tier IS NULL OR proximity_tier IN ('On-Property', 'Short Drive', 'Regional Day Trip')),
  google_place_id TEXT CHECK(google_place_id IS NULL OR length(trim(google_place_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  CHECK((latitude IS NULL) = (longitude IS NULL))
);

CREATE TABLE ref_event_status (
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 code TEXT NOT NULL,
 name TEXT NOT NULL,
 sort_order INTEGER NOT NULL DEFAULT 0,
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,code),
 UNIQUE(tenant_id,name)
 );

CREATE TABLE ref_status (
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 code TEXT NOT NULL,
 name TEXT NOT NULL,
 sort_order INTEGER NOT NULL DEFAULT 0,
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,code),
 UNIQUE(tenant_id,name)
 );

CREATE TABLE ref_recurrence_type (
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 code TEXT NOT NULL,
 name TEXT NOT NULL,
 sort_order INTEGER NOT NULL DEFAULT 0,
 is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(tenant_id,code),
 UNIQUE(tenant_id,name)
 );

CREATE INDEX [idx_amenities_features_tenant_sort]
ON [amenities_features] (
  [tenant_id] ASC,
  [sort_order] ASC,
  [id] ASC
);

CREATE INDEX idx_amenity_feature_locations_location ON amenity_feature_locations(tenant_id,location_id,"amenity_feature_id");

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

CREATE INDEX idx_icon_links_target ON "icon_links"(tenant_id,target_table,target_id);

CREATE INDEX idx_icon_locations_location ON "icon_locations"(tenant_id,location_id,icon_id);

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

CREATE INDEX [idx_room_type_amenities_amenities_features]
ON [room_type_amenities] (
  [amenity_id] ASC
);

CREATE INDEX idx_room_type_amenities_room_order
  ON room_type_amenities (room_type_id, display_order);

CREATE INDEX idx_room_type_beds_by_type
  ON room_type_beds (tenant_id, bed_type_id, room_type_id);

CREATE INDEX idx_room_type_reviews_room
  ON room_type_reviews (tenant_id,room_type_id);

CREATE INDEX idx_room_types_scope_sort
  ON "room_types" (tenant_id, location_id, sort_order, id);

CREATE UNIQUE INDEX idx_room_types_tenant_id
  ON "room_types" (tenant_id, id);

CREATE INDEX idx_schema_fields_display_order
  ON schema_fields (tenant_id, table_name, sort_order, field_name);

CREATE INDEX idx_user_locations_location ON user_locations(tenant_id,location_id,user_id);

CREATE INDEX idx_users_tenant_status_role ON users(tenant_id,status,role,email);

CREATE UNIQUE INDEX idx_rate_card_themes_default ON rate_card_themes(tenant_id) WHERE is_default_theme=1;

CREATE INDEX idx_mews_mappings_internal ON mews_mappings(tenant_id,location_id,type,internal_id);

CREATE INDEX idx_mews_mappings_lookup ON mews_mappings(tenant_id,location_id,type,mapping_status);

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

CREATE INDEX idx_app_settings_locations_location ON "app_settings_locations"(tenant_id,location_id,setting_id);

CREATE INDEX idx_photo_hotspot_mapping_revisions_asset
  ON photo_hotspot_mapping_revisions (tenant_id, media_asset_id, to_version_id);

CREATE INDEX idx_photo_hotspot_mapping_revisions_mapping
  ON photo_hotspot_mapping_revisions (tenant_id, mapping_id, created_at DESC);

CREATE INDEX idx_photo_hotspot_mappings_duplicate
  ON photo_hotspot_mappings (tenant_id, duplicate_of);

CREATE INDEX idx_photo_hotspot_mappings_tenant_amenity
  ON photo_hotspot_mappings (tenant_id, amenity_id);

CREATE INDEX idx_photo_hotspot_mappings_tenant_media
  ON photo_hotspot_mappings (tenant_id, media_asset_id, placement_id, status, display_order);

CREATE INDEX idx_photo_hotspot_mappings_tenant_review
  ON photo_hotspot_mappings (tenant_id, review_state, status);

CREATE INDEX idx_media_assets_metadata_tenant_status
  ON "media_assets_metadata" (tenant_id, status);

CREATE UNIQUE INDEX idx_content_items_scope_kind
  ON content_items (tenant_id,location_id,id,kind);

CREATE UNIQUE INDEX idx_rates_tenant_id ON "rates" (tenant_id, id);

CREATE INDEX idx_room_type_publications_status
  ON "room_type_publications" (tenant_id, status);

CREATE UNIQUE INDEX idx_room_types_tenant_location_id ON room_types(tenant_id,location_id,id);

CREATE UNIQUE INDEX idx_buildings_tenant_location_id ON buildings(tenant_id,location_id,id);

CREATE INDEX idx_room_type_group_memberships_group ON room_type_group_memberships(tenant_id,location_id,group_id);

CREATE INDEX idx_rooms_room_type ON rooms(tenant_id,location_id,room_type_id);

CREATE INDEX idx_room_components_component ON room_components(tenant_id,location_id,component_room_id);

CREATE INDEX idx_media_source_references_asset ON media_source_references(tenant_id,candidate_media_asset_id);

CREATE INDEX idx_media_source_references_file ON media_source_references(tenant_id,source_file_id);

CREATE INDEX idx_photo_hotspot_import_queue_asset ON photo_hotspot_import_queue(tenant_id,candidate_media_asset_id);

CREATE INDEX idx_ref_themes_font_pair ON ref_themes(tenant_id,font_pair_code);

CREATE INDEX idx_ref_themes_button_color ON ref_themes(tenant_id,button_color_code);

CREATE INDEX idx_ref_themes_text_color ON ref_themes(tenant_id,text_color_code);

CREATE INDEX idx_ref_themes_card_fill_color ON ref_themes(tenant_id,card_fill_color_code);

CREATE INDEX idx_ref_font_pairs_primary ON ref_font_pairs(tenant_id,primary_font_code);

CREATE INDEX idx_ref_font_pairs_secondary ON ref_font_pairs(tenant_id,secondary_font_code);

CREATE UNIQUE INDEX idx_buildings_tenant_id
  ON buildings (tenant_id, id);

CREATE INDEX idx_match_feature_amenities_amenity ON match_feature_amenities(tenant_id,amenity_id);

CREATE INDEX idx_room_match_features_feature ON room_match_features(tenant_id,feature_key);

CREATE INDEX idx_room_match_interest_scores_interest_id ON room_match_interest_scores(tenant_id,interest_id);

CREATE INDEX idx_media_revisions_asset
  ON media_revisions (tenant_id, media_asset_id, created_at DESC);

CREATE INDEX idx_media_revisions_tenant_action
  ON media_revisions (tenant_id, action, created_at DESC);

CREATE UNIQUE INDEX idx_rate_cards_default_theme ON rate_cards(tenant_id) WHERE is_default_theme=1;

CREATE UNIQUE INDEX idx_rate_cards_default_card ON rate_cards(tenant_id) WHERE default_card=1;

CREATE INDEX idx_rate_cards_theme ON rate_cards(tenant_id, theme_id);

CREATE INDEX idx_rate_card_assignments_card ON rate_card_assignments(tenant_id, card_id);

CREATE INDEX idx_extras_status_sort ON extras (tenant_id, status, sort_order, id);

CREATE UNIQUE INDEX idx_extras_tenant_id ON extras (tenant_id, id);

CREATE INDEX idx_extras_tenant_mews_product ON extras (tenant_id, mews_product_id)
  WHERE mews_product_id IS NOT NULL;

CREATE INDEX idx_location_extras_tenant_extra ON location_extras (tenant_id, extra_id);

CREATE INDEX idx_location_extras_tenant_location ON location_extras (tenant_id, location_id);

CREATE INDEX idx_upgrades_tenant_status_created ON upgrades (tenant_id, status, created_at);

CREATE INDEX idx_upgrades_tenant_status_priority ON upgrades (tenant_id, status, priority DESC, id);

CREATE INDEX idx_upgrades_tenant_location ON upgrades (tenant_id, location_id);

CREATE INDEX idx_policies_type ON policies(tenant_id,type_id,active,sort_order);

CREATE INDEX idx_policies_icon ON policies(tenant_id,icon_id);

CREATE UNIQUE INDEX idx_policy_assignments_global ON policy_assignments(tenant_id,policy_id) WHERE is_global=1;

CREATE INDEX idx_policy_assignments_location ON policy_assignments(tenant_id,location_id,enabled,override_priority DESC,display_order);

CREATE INDEX idx_policy_assignments_policy ON policy_assignments(tenant_id,policy_id,policy_type_id);

CREATE UNIQUE INDEX idx_policy_assignments_property ON policy_assignments(tenant_id,policy_id,location_id) WHERE location_id IS NOT NULL;

CREATE UNIQUE INDEX idx_policy_assignments_rate ON policy_assignments(tenant_id,policy_id,rate_id) WHERE rate_id IS NOT NULL;

CREATE INDEX idx_policy_assignments_rate_lookup ON policy_assignments(tenant_id,rate_id,enabled,override_priority DESC,display_order);

CREATE INDEX idx_policy_assignments_room ON policy_assignments(tenant_id,room_type_id,enabled,override_priority DESC,display_order);

CREATE UNIQUE INDEX idx_policy_assignments_room_type ON policy_assignments(tenant_id,policy_id,room_type_id) WHERE room_type_id IS NOT NULL;

CREATE INDEX idx_policy_availability_locations_location ON policy_availability_locations(tenant_id,location_id);

CREATE INDEX idx_editorial_entity_links_item ON editorial_entity_links (tenant_id, content_item_id);

CREATE INDEX idx_editorial_entity_links_owner ON editorial_entity_links (tenant_id, kind, content_item_id);

CREATE UNIQUE INDEX idx_eel_location_profile_owner ON editorial_entity_links (tenant_id, location_id)
  WHERE kind='location_profile' AND location_id IS NOT NULL;

CREATE UNIQUE INDEX idx_eel_building_content_owner ON editorial_entity_links (tenant_id, building_id)
  WHERE kind='building_content' AND building_id IS NOT NULL;

CREATE INDEX ix_fk_ref_geo_rule_regions_tenant_id_rate_id_mode ON ref_geo_rule_regions(tenant_id,rate_id,mode);

CREATE INDEX ix_fk_ref_geo_rule_regions_region_id ON ref_geo_rule_regions(region_id);

CREATE INDEX idx_app_copy_locations_location
  ON app_copy_locations (tenant_id, location_id);

CREATE INDEX idx_activity_locations_location
  ON activity_locations(tenant_id, location_id);

CREATE UNIQUE INDEX idx_outlets_tenant_id
  ON outlets (tenant_id, id);

CREATE UNIQUE INDEX idx_outlets_tenant_location_id
  ON outlets (tenant_id, location_id, id);

CREATE UNIQUE INDEX idx_outlets_tenant_slug
  ON outlets (tenant_id, slug);

CREATE UNIQUE INDEX idx_events_tenant_id
  ON events (tenant_id, id);

CREATE UNIQUE INDEX idx_events_tenant_slug
  ON events (tenant_id, slug);

CREATE INDEX idx_events_tenant_location_schedule
  ON events (tenant_id, location_id, display_flag, starts_at);

CREATE INDEX idx_cow163_active_global_admins
ON users (tenant_id)
WHERE is_global = 1 AND role = 'admin' AND status = 'active';

CREATE INDEX ix_fk_guest_sessions_tenant_id_contact_id
  ON guest_sessions(tenant_id, contact_id);

CREATE INDEX ix_fk_email_captures_tenant_id_contact_id
  ON email_captures(tenant_id, contact_id);

CREATE INDEX ix_fk_email_captures_tenant_id_session_id
  ON email_captures(tenant_id, session_id);

CREATE INDEX ix_fk_saved_room_matches_tenant_id_contact_id
  ON saved_room_matches(tenant_id, contact_id);

CREATE INDEX ix_fk_saved_room_matches_tenant_location_session
  ON saved_room_matches(tenant_id, location_id, session_id);

CREATE INDEX idx_guest_consent_latest
  ON guest_consent_events(tenant_id, contact_id, purpose, occurred_at DESC, id);

CREATE INDEX ix_fk_guest_consent_events_tenant_id_session_id
  ON guest_consent_events(tenant_id, session_id);

CREATE INDEX ix_fk_booking_recovery_tokens_tenant_id_cart_id
  ON booking_recovery_tokens(tenant_id, cart_id);

CREATE INDEX ix_fk_guest_email_deliveries_tenant_id_campaign_id
  ON guest_email_deliveries(tenant_id, campaign_id);

CREATE INDEX ix_fk_guest_email_deliveries_tenant_id_cart_id
  ON guest_email_deliveries(tenant_id, cart_id);

CREATE INDEX ix_fk_guest_email_deliveries_tenant_id_contact_id
  ON guest_email_deliveries(tenant_id, contact_id);

CREATE INDEX ix_fk_guest_email_deliveries_tenant_id_match_id
  ON guest_email_deliveries(tenant_id, match_id);

CREATE INDEX ix_instagram_posts_feed
  ON instagram_posts(tenant_id, location_id, status, sort_order);

CREATE INDEX ix_instagram_posts_image
  ON instagram_posts(tenant_id, image_asset_id)
  WHERE image_asset_id IS NOT NULL;

CREATE INDEX idx_analytics_daily_reporting
  ON analytics_daily(tenant_id, location_id, day, metric, currency);

CREATE INDEX idx_analytics_events_funnel
  ON analytics_events(tenant_id, created_at, event_type, location_id, session_id);

CREATE INDEX idx_icons_by_category ON icons(tenant_id,category_id,is_global,status,name);

CREATE INDEX idx_system_user_tenant_access_tenant ON system_user_tenant_access(tenant_id,system_user_id);

CREATE INDEX idx_system_users_role_status ON system_users(role_id,status);

CREATE INDEX idx_tenant_hostnames_tenant ON tenant_hostnames(tenant_id);

CREATE UNIQUE INDEX idx_custom_themes_one_per_tenant
  ON custom_themes(tenant_id) WHERE tenant_id IS NOT NULL;

CREATE UNIQUE INDEX idx_custom_themes_one_default
  ON custom_themes(theme_key) WHERE tenant_id IS NULL;

CREATE INDEX idx_squarespace_pending_images_expires
  ON squarespace_pending_images(expires_at);

CREATE INDEX idx_sys_app_copy_group_order
  ON sys_app_copy(group_id, sort_order, copy_key);

CREATE INDEX idx_sys_app_copy_groups_setting_key ON sys_app_copy_groups(setting_key);

CREATE UNIQUE INDEX idx_events_external_identity ON events(tenant_id,source,external_key)
WHERE source IS NOT NULL AND external_key IS NOT NULL;

CREATE INDEX idx_events_source_image_url ON events(source_image_url) WHERE source_image_url IS NOT NULL;

CREATE UNIQUE INDEX idx_event_venues_google_place
  ON event_venues(tenant_id, location_id, google_place_id)
  WHERE google_place_id IS NOT NULL;

CREATE INDEX idx_event_venues_property_name
  ON event_venues(tenant_id, location_id, venue_name COLLATE NOCASE);

CREATE INDEX idx_events_venue_id ON events(venue_id) WHERE venue_id IS NOT NULL;

INSERT INTO "amenity_registry_revisions" ("id","revision") VALUES (1,0);

INSERT INTO "tenants" ("id","slug","name","created_at") VALUES ('revrebel','revrebel','REVREBEL','2026-12-27 13:08:37');

INSERT INTO "amenity_feature_categories" ("tenant_id","id","name","description","sort_order","active") VALUES ('revrebel','property','Property',NULL,10,1);

INSERT INTO "amenity_feature_categories" ("tenant_id","id","name","description","sort_order","active") VALUES ('revrebel','rooms','Rooms',NULL,20,1);

INSERT INTO "amenity_feature_categories" ("tenant_id","id","name","description","sort_order","active") VALUES ('revrebel','outlet','Outlet',NULL,30,1);

INSERT INTO "amenity_feature_categories" ("tenant_id","id","name","description","sort_order","active") VALUES ('revrebel','location','Location',NULL,40,1);

INSERT INTO "amenity_feature_categories" ("tenant_id","id","name","description","sort_order","active") VALUES ('revrebel','other','Other',NULL,50,1);

INSERT INTO "amenity_feature_types" ("tenant_id","id","name","help_description","examples","sort_order","active") VALUES ('revrebel','feature','Feature','A physical detail or built-in specification of a specific unit or room.','Radiant heated bathroom floors; river stone fireplace; copper clawfoot tub; double-pane windows; en-suite bathroom.',10,1);

INSERT INTO "amenity_feature_types" ("tenant_id","id","name","help_description","examples","sort_order","active") VALUES ('revrebel','amenity','Amenity','A shared facility, lifestyle perk, or guest service provided by the property or hotel.','Outdoor cedar soaking tub; wood-burning sauna; vintage bowling alley; 24/7 concierge; fitness center.',20,1);

INSERT INTO "amenity_feature_types" ("tenant_id","id","name","help_description","examples","sort_order","active") VALUES ('revrebel','accessibility','Accessibility',NULL,NULL,30,1);

INSERT INTO "amenity_feature_types" ("tenant_id","id","name","help_description","examples","sort_order","active") VALUES ('revrebel','wellness','Wellness',NULL,NULL,40,1);

INSERT INTO "amenity_feature_types" ("tenant_id","id","name","help_description","examples","sort_order","active") VALUES ('revrebel','nature_environment','Nature / Environment',NULL,NULL,50,1);

INSERT INTO "schema_tables" ("tenant_id","table_name","display_name","description","updated_at") VALUES ('revrebel','tenant_hostnames','Tenant Hostnames','Verified hostname to tenant routing mappings.','2026-12-27 13:08:44');

INSERT INTO "schema_tables" ("tenant_id","table_name","display_name","description","updated_at") VALUES ('revrebel','custom_themes','Custom Themes','System-managed theme identities and current revision pointers.','2026-12-27 13:08:44');

INSERT INTO "schema_tables" ("tenant_id","table_name","display_name","description","updated_at") VALUES ('revrebel','custom_theme_revisions','Custom Theme Revisions','Versioned theme snapshots used for drafts, publication and rollback.','2026-12-27 13:08:44');

INSERT INTO "schema_tables" ("tenant_id","table_name","display_name","description","updated_at") VALUES ('revrebel','squarespace_room_products','Squarespace Room Products','Maps each room type to its hidden Squarespace SERVICE product (image container) via the Mews SKU.','2026-12-27 13:08:44');

INSERT INTO "schema_tables" ("tenant_id","table_name","display_name","description","updated_at") VALUES ('revrebel','squarespace_pending_images','Squarespace Pending Images','Temporary bindings of provider pending image IDs to file content hashes for safe retry.','2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','tenant_hostnames','hostname','Hostname',NULL,NULL,10,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','tenant_hostnames','tenant_id','Tenant',NULL,NULL,20,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','tenant_hostnames','created_at','Created At',NULL,NULL,30,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','tenant_hostnames','updated_at','Updated At',NULL,NULL,40,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','id','Theme ID',NULL,NULL,10,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','tenant_id','Tenant (null for default)',NULL,NULL,20,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','theme_key','Theme Key',NULL,NULL,30,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','name','Theme Name',NULL,NULL,40,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','draft_version','Draft Version',NULL,NULL,50,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','published_version','Published Version',NULL,NULL,60,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','published_at','Published At',NULL,NULL,70,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','created_by','Created By',NULL,NULL,80,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','updated_by','Updated By',NULL,NULL,90,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','created_at','Created At',NULL,NULL,100,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_themes','updated_at','Updated At',NULL,NULL,110,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','theme_id','Theme ID',NULL,NULL,10,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','version','Version',NULL,NULL,20,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','light_tokens_json','Light Tokens',NULL,NULL,30,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','dark_tokens_json','Dark Tokens',NULL,NULL,40,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','dimensions_json','Dimensions',NULL,NULL,50,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','actor','Actor',NULL,NULL,60,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','note','Note',NULL,NULL,70,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','custom_theme_revisions','created_at','Created At',NULL,NULL,80,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_room_products','room_type_id','Room Type',NULL,NULL,10,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_room_products','mews_sku','Mews SKU',NULL,NULL,20,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_room_products','squarespace_product_id','Squarespace Product',NULL,NULL,30,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_room_products','created_at','Created At',NULL,NULL,40,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_room_products','updated_at','Updated At',NULL,NULL,50,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_pending_images','pending_image_id','Pending Image ID',NULL,NULL,10,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_pending_images','sha256','SHA-256',NULL,NULL,20,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_pending_images','squarespace_product_id','Squarespace Product',NULL,NULL,30,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_pending_images','created_at','Created At',NULL,NULL,40,'2026-12-27 13:08:44');

INSERT INTO "schema_fields" ("tenant_id","table_name","field_name","label","description","tooltip","sort_order","updated_at") VALUES ('revrebel','squarespace_pending_images','expires_at','Expires At',NULL,NULL,50,'2026-12-27 13:08:44');

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('visual-rate-product-card:revrebel','revrebel','booking.visual_rate_product_card','Rates','Visual Rate Product Card','Enable visual rate product cards for all locations.','boolean','false',NULL,1,1,NULL,NULL,'2026-12-27 13:08:38','2026-12-27 13:08:38',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('configurable-rate-cards:revrebel','revrebel','booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',NULL,1,1,NULL,NULL,'2026-12-27 13:08:38','2026-12-27 13:08:38',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('rate-geo-targeting:revrebel','revrebel','booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products.','boolean','false',NULL,1,0,NULL,NULL,'2026-12-27 13:08:38','2026-12-27 13:08:38',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('member-rates:revrebel','revrebel','booking.member_rates','Rates','Member Rates','Enable member rate products for all locations.','boolean','false',NULL,1,1,NULL,NULL,'2026-12-27 13:08:39','2026-12-27 13:08:39',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('02f16cb37d0640cb48bca0cd5bc2f6a9','revrebel','images.storage_provider','images','Image storage provider',NULL,'string','"none"','"none"',1,1,NULL,NULL,'2026-12-27 13:08:44','2026-12-27 13:08:44',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('385b52adcd9f401b9d3cc2379901dd2e','revrebel','images.provider','images','Image delivery provider',NULL,'string','"none"','"none"',1,1,NULL,NULL,'2026-12-27 13:08:44','2026-12-27 13:08:44',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('53b51b378cc07fa8898f61330cb4adc5','revrebel','images.quality','images','Image quality',NULL,'number','80','80',1,1,NULL,NULL,'2026-12-27 13:08:44','2026-12-27 13:08:44',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('33fe9a3cc9bea7093f52f9c6ad4b6a95','revrebel','images.widths','images','Responsive image widths',NULL,'json','[300,500,750,1000,1500]','[300,500,750,1000,1500]',1,1,NULL,NULL,'2026-12-27 13:08:44','2026-12-27 13:08:44',NULL,NULL,NULL);

INSERT INTO "app_settings" ("id","tenant_id","setting_key","group_name","portal_name","description","value_type","default_value","value","enabled","is_global","target_table","target_id","created_at","updated_at","amenities_features_id","amenities_features_name","icon_id") VALUES ('bcd64ef0871903dbe79f78a1c64bb3e8','revrebel','images.cloudinary_cloud_name','images','Cloudinary cloud name',NULL,'string','""','""',1,1,NULL,NULL,'2026-12-27 13:08:44','2026-12-27 13:08:44',NULL,NULL,NULL);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('rate','Rate',10);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('room_type','Room Type',20);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('space','Space',30);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('extra','Extra',40);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('policy','Policy',50);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('amenity','Amenity',60);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('feature','Feature',70);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('location','Location',80);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('outlet','Outlet',90);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('availability_block','Availability Block',100);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('company_contract','Company Contract',110);

INSERT INTO "mews_data_collection" ("id","name","sort_order") VALUES ('voucher','Voucher',120);

INSERT INTO "sys_border_styles" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:41','none','None',10);

INSERT INTO "sys_border_styles" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:41','single','Single',20);

INSERT INTO "sys_border_styles" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:41','double','Double',30);

INSERT INTO "sys_button_styles" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:41','filled','Filled',10);

INSERT INTO "sys_button_styles" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:41','outline','Outline',20);

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('arial','Arial','Arial, sans-serif',10,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('verdana','Verdana','Verdana, sans-serif',20,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('tahoma','Tahoma','Tahoma, sans-serif',30,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('georgia','Georgia','Georgia, serif',40,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('times_new_roman','Times New Roman','''Times New Roman'', serif',50,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('trebuchet_ms','Trebuchet MS','''Trebuchet MS'', sans-serif',60,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('courier_new','Courier New','''Courier New'', monospace',70,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('system_ui','System UI','system-ui, sans-serif',80,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('sans_serif','Sans Serif','sans-serif',90,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('serif','Serif','serif',100,'2026-12-27 13:08:41');

INSERT INTO "sys_websafe_fonts" ("code","name","css_family","sort_order","updated_at") VALUES ('monospace','Monospace','monospace',110,'2026-12-27 13:08:41');

INSERT INTO "sys_overlay_positions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','low','Low',10);

INSERT INTO "sys_overlay_positions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','normal','Normal',20);

INSERT INTO "sys_overlay_positions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','high','High',30);

INSERT INTO "sys_policy_types" ("updated_at","code","name","description","sort_order","active") VALUES ('2026-12-27 13:08:42','property','Property',NULL,10,1);

INSERT INTO "sys_policy_types" ("updated_at","code","name","description","sort_order","active") VALUES ('2026-12-27 13:08:42','room_type','Room Type',NULL,20,1);

INSERT INTO "sys_policy_types" ("updated_at","code","name","description","sort_order","active") VALUES ('2026-12-27 13:08:42','rate','Rate',NULL,30,1);

INSERT INTO "sys_time_units" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','hours','Hours',10);

INSERT INTO "sys_time_units" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','days','Days',20);

INSERT INTO "sys_geo_regions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','europe','Europe',10);

INSERT INTO "sys_geo_regions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','asia','Asia',20);

INSERT INTO "sys_geo_regions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','mexico','Mexico',30);

INSERT INTO "sys_geo_regions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','canada','Canada',40);

INSERT INTO "sys_geo_regions" ("updated_at","code","name","sort_order") VALUES ('2026-12-27 13:08:42','united_states','United States',50);

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','all','Worldwide',1,1,1,'rate-geo-targeting:revrebel','All');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','north_america','Mega Region',0,1,1,'rate-geo-targeting:revrebel','North America');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','international','Mega Region',0,1,1,'rate-geo-targeting:revrebel','International');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','canada','Region',0,1,1,'rate-geo-targeting:revrebel','Canada');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','united_states','Region',1,1,0,'rate-geo-targeting:revrebel','United States');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','mexico','Region',0,1,1,'rate-geo-targeting:revrebel','Mexico');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','europe','Region',0,0,1,'rate-geo-targeting:revrebel','Europe');

INSERT INTO "rate_geo_target_lineage" ("tenant_id","slug_name","geo_group","is_domestic","is_north_america","is_international","app_setting_id","portal_name") VALUES ('revrebel','asia','Region',0,0,1,'rate-geo-targeting:revrebel','Asia');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('other','other','Other','Assets that do not fit another system category.',1,50,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('property','property','Property','Property-wide identity, information and visual assets.',1,10,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('rooms','rooms','Rooms','Guest rooms, suites and room-related assets.',1,20,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('outlet','outlet','Outlet','Food, beverage and other outlet assets.',1,30,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('location','location','Location','Property locations, buildings and place-specific assets.',1,40,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('policy','policy','Policy','Policy and guest restriction content assets.',1,50,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "sys_content_categories" ("id","code","name","description","active","sort_order","created_at","updated_at") VALUES ('socials','socials','Socials','Social channel content assets.',1,60,'2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "system_roles" ("id","code","name","description","active") VALUES ('system_admin','system_admin','System Administrator','Unrestricted REVREBEL platform administration.',1);

INSERT INTO "system_roles" ("id","code","name","description","active") VALUES ('system_support','system_support','REVREBEL Support','Tenant-scoped internal support with delegated permissions.',1);

INSERT INTO "system_permissions" ("id","code","name","description","active") VALUES ('tenant.read','tenant.read','Read tenant','View tenant configuration and records.',1);

INSERT INTO "system_permissions" ("id","code","name","description","active") VALUES ('tenant.write','tenant.write','Edit tenant','Modify tenant configuration and records.',1);

INSERT INTO "system_permissions" ("id","code","name","description","active") VALUES ('users.manage','users.manage','Manage users','Manage tenant user access.',1);

INSERT INTO "system_permissions" ("id","code","name","description","active") VALUES ('content.publish','content.publish','Publish content','Publish tenant content.',1);

INSERT INTO "system_permissions" ("id","code","name","description","active") VALUES ('audit.read','audit.read','Read audit logs','View tenant audit history.',1);

INSERT INTO "custom_themes" ("id","tenant_id","theme_key","name","draft_version","published_version","published_at","created_by","updated_by","created_at","updated_at") VALUES ('theme_default',NULL,'default','Standard Theme',NULL,NULL,NULL,'system','system','2026-12-27 13:08:44','2026-12-27 13:08:44');

INSERT INTO "custom_theme_revisions" ("theme_id","version","light_tokens_json","dark_tokens_json","dimensions_json","actor","note","created_at") VALUES ('theme_default',1,'{"--background":"oklch(0.8611 0.0101 87.4781)","--foreground":"oklch(0.3569 0.0491 155.2226)","--card":"oklch(0.9460 0.0041 91.4475)","--card-foreground":"oklch(0.3569 0.0491 155.2226)","--popover":"oklch(0.9584 0.0029 84.5591)","--popover-foreground":"oklch(0.3569 0.0491 155.2226)","--primary":"oklch(0.3569 0.0491 155.2226)","--primary-foreground":"oklch(0.9311 0.0112 89.7258)","--secondary":"oklch(0.3351 0.0102 139.4366)","--secondary-foreground":"oklch(0.9311 0.0112 89.7258)","--muted":"oklch(0.8611 0.0101 87.4781)","--muted-foreground":"oklch(0.4638 0.0396 156.4351)","--accent":"oklch(0.6974 0.0223 156.5999)","--accent-foreground":"oklch(0.9311 0.0112 89.7258)","--destructive":"oklch(0.3513 0.0409 33.0150)","--destructive-foreground":"oklch(0.9851 0 0)","--border":"oklch(0.3569 0.0491 155.2226)","--input":"oklch(0.9584 0.0029 84.5591)","--ring":"oklch(0.9859 0.0011 17.1780)","--chart-1":"oklch(0.8978 0.1586 95.7864)","--chart-2":"oklch(0.8063 0.0853 19.9987)","--chart-3":"oklch(0.6111 0.1696 30.0440)","--chart-4":"oklch(0.4917 0.0748 217.8240)","--chart-5":"oklch(0.3513 0.0409 33.0150)","--sidebar":"oklch(0.8893 0.0075 80.7199)","--sidebar-foreground":"oklch(0.3569 0.0491 155.2226)","--sidebar-primary":"oklch(0.3569 0.0491 155.2226)","--sidebar-primary-foreground":"oklch(0.9311 0.0112 89.7258)","--sidebar-accent":"oklch(0.9163 0.0058 84.5672)","--sidebar-accent-foreground":"oklch(0.3569 0.0491 155.2226)","--sidebar-border":"oklch(0.3569 0.0491 155.2226)","--sidebar-ring":"oklch(0.9726 0.0026 106.4485)","--font-display":"Uchen, ui-serif, serif","--font-sans":"Uchen, ui-serif, serif","--font-serif":"JetBrains Mono, ui-monospace, monospace","--font-mono":"JetBrains Mono, monospace","--tracking-normal":"0.02em","--radius":"0rem","--spacing":"0.25rem","--shadow-x":"0px","--shadow-y":"1px","--shadow-blur":"0px","--shadow-spread":"1px","--shadow-opacity":"0.1","--shadow-color":"#000000","--shadow-2xs":"0px 1px 0px 1px hsl(0 0% 0% / 0.05)","--shadow-xs":"0px 1px 0px 1px hsl(0 0% 0% / 0.05)","--shadow-sm":"0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 1px 2px 0px hsl(0 0% 0% / 0.10)","--shadow":"0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 1px 2px 0px hsl(0 0% 0% / 0.10)","--shadow-md":"0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 2px 4px 0px hsl(0 0% 0% / 0.10)","--shadow-lg":"0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 4px 6px 0px hsl(0 0% 0% / 0.10)","--shadow-xl":"0px 1px 0px 1px hsl(0 0% 0% / 0.10), 0px 8px 10px 0px hsl(0 0% 0% / 0.10)","--shadow-2xl":"0px 1px 0px 1px hsl(0 0% 0% / 0.25)"}','{"--background":"oklch(0.1856 0.0158 157.0563)","--foreground":"oklch(0.9046 0.0116 84.5801)","--card":"oklch(0.5084 0.0077 159.8806)","--card-foreground":"oklch(0.9046 0.0116 84.5801)","--popover":"oklch(0.2439 0.0194 154.2441)","--popover-foreground":"oklch(0.9046 0.0116 84.5801)","--primary":"oklch(0.6974 0.0223 156.5999)","--primary-foreground":"oklch(0.1856 0.0158 157.0563)","--secondary":"oklch(0.2938 0.0190 148.1762)","--secondary-foreground":"oklch(0.9046 0.0116 84.5801)","--muted":"oklch(0.2589 0.0147 157.7789)","--muted-foreground":"oklch(0.8213 0.0035 145.5433)","--accent":"oklch(0.3202 0.0326 156.3369)","--accent-foreground":"oklch(0.9198 0.0116 84.5797)","--destructive":"oklch(0.5598 0.1098 33.0129)","--destructive-foreground":"oklch(0.9610 0.0083 91.4834)","--border":"oklch(0.4202 0.0348 155.4452)","--input":"oklch(0.2439 0.0194 154.2441)","--ring":"oklch(0.6974 0.0223 156.5999)","--chart-1":"oklch(0.8391 0.1444 95.5135)","--chart-2":"oklch(0.7602 0.0942 20.2998)","--chart-3":"oklch(0.6604 0.1548 30.3349)","--chart-4":"oklch(0.6211 0.0849 217.2652)","--chart-5":"oklch(0.5396 0.0794 33.3608)","--sidebar":"oklch(0.3326 0.0118 160.7044)","--sidebar-foreground":"oklch(0.9046 0.0116 84.5801)","--sidebar-primary":"oklch(0.6974 0.0223 156.5999)","--sidebar-primary-foreground":"oklch(0.1856 0.0158 157.0563)","--sidebar-accent":"oklch(0.2594 0.0214 153.1814)","--sidebar-accent-foreground":"oklch(0.9046 0.0116 84.5801)","--sidebar-border":"oklch(0.3603 0.0300 153.9430)","--sidebar-ring":"oklch(0.6974 0.0223 156.5999)","--font-display":"Uchen, ui-serif, serif","--font-sans":"Uchen, ui-serif, serif","--font-serif":"JetBrains Mono, ui-monospace, monospace","--font-mono":"JetBrains Mono, monospace","--radius":"0rem","--shadow-x":"0px","--shadow-y":"2px","--shadow-blur":"0px","--shadow-spread":"1px","--shadow-opacity":"0.45","--shadow-color":"#000000","--shadow-2xs":"0px 2px 0px 1px hsl(0 0% 0% / 0.23)","--shadow-xs":"0px 2px 0px 1px hsl(0 0% 0% / 0.23)","--shadow-sm":"0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 1px 2px 0px hsl(0 0% 0% / 0.45)","--shadow":"0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 1px 2px 0px hsl(0 0% 0% / 0.45)","--shadow-md":"0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 2px 4px 0px hsl(0 0% 0% / 0.45)","--shadow-lg":"0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 4px 6px 0px hsl(0 0% 0% / 0.45)","--shadow-xl":"0px 2px 0px 1px hsl(0 0% 0% / 0.45), 0px 8px 10px 0px hsl(0 0% 0% / 0.45)","--shadow-2xl":"0px 2px 0px 1px hsl(0 0% 0% / 1.13)"}','{"height":"10","controlPy":"2","listHover":"2","padding":"9","cardRadius":"default","cardRadiusMultiplier":"1","border":"1px","buttonPadding":"4","buttonRadius":"default","buttonBorder":"1px","inputPadding":"3","inputRadius":"default","inputBorder":"1px"}','system','Initial standard theme','2026-12-27 13:08:44');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('amenities_features.new_icon_global_default','Icons','New uploads are global','Default scope for newly uploaded SVG icons in Amenities & Features.','boolean','true',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.member_rates','Rates','Member Rates','Enable member rate products for the selected location.','boolean','false',0,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products at the selected location.','boolean','false',0,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.enable_feature_section','Booking Engine','Enable Feature Section','Enables or disables the three feature highlight cards at the bottom of the date selection page. When enabled, personalize the main headline, description and icon for each card.','boolean','false',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.production_layout','Booking Engine','Production Layout','Select Card Layout or Photo Layout for the production booking engine. Allowed values: card, photo.','string','"card"',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.demo_layout','Booking Engine','Demo Layout','Select Card Layout or Photo Layout for the demo booking engine. Allowed values: card, photo.','string','"card"',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.enable_demo_engine','Booking Engine','Enable Demo Engine','Enables the demo booking engine at /booking/studio.','boolean','false',0,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('booking.enable_event_dates_quick_selection','Booking Engine','Enable Event Dates Quick Selection','Provides one-click shortcut chips for curated seasonal events, marketing packages or popular date ranges, bypassing manual calendar navigation across months. Positioned inside the calendar picker modal or overlay, directly beneath the dual-month calendar view and above the primary search summary bar.','boolean','false',0,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('images.storage_provider','images','Image storage provider',NULL,'string','"none"',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('images.provider','images','Image delivery provider',NULL,'string','"none"',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('images.quality','images','Image quality',NULL,'number','80',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('images.widths','images','Responsive image widths',NULL,'json','[300,500,750,1000,1500]',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('images.cloudinary_cloud_name','images','Cloudinary cloud name',NULL,'string','""',1,'2026-12-27 13:08:45');

INSERT INTO "sys_app_settings" ("setting_key","group_name","portal_name","description","value_type","default_value","is_global","updated_at") VALUES ('events.auto_publish','Events','Auto Publish Events','Choose whether newly synchronized events are published automatically or saved as drafts.','boolean','false',1,'2026-12-27 13:08:45');

INSERT INTO "ref_event_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','scheduled','Scheduled',10,1,'2026-12-27 13:08:46');

INSERT INTO "ref_event_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','postponed','Postponed',20,1,'2026-12-27 13:08:46');

INSERT INTO "ref_event_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','sold_out','Sold Out',30,1,'2026-12-27 13:08:46');

INSERT INTO "ref_event_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','canceled','Canceled',40,1,'2026-12-27 13:08:46');

INSERT INTO "ref_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','draft','Draft',10,1,'2026-12-27 13:08:46');

INSERT INTO "ref_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','published','Published',20,1,'2026-12-27 13:08:46');

INSERT INTO "ref_status" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','archived','Archived',30,1,'2026-12-27 13:08:46');

INSERT INTO "ref_recurrence_type" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','one_time','One Time',10,1,'2026-12-27 13:08:46');

INSERT INTO "ref_recurrence_type" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','daily','Daily',20,1,'2026-12-27 13:08:46');

INSERT INTO "ref_recurrence_type" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','weekly','Weekly',30,1,'2026-12-27 13:08:46');

INSERT INTO "ref_recurrence_type" ("tenant_id","code","name","sort_order","is_system_owned","updated_at") VALUES ('revrebel','monthly','Monthly',40,1,'2026-12-27 13:08:46');

INSERT INTO "sys_app_copy_groups" ("id","name","description","sort_order","setting_key") VALUES ('feature-section','Feature Section','Customize the feature cards displayed on the booking engine home page.',10,'booking.enable_feature_section');

INSERT INTO "sys_app_copy_groups" ("id","name","description","sort_order","setting_key") VALUES ('policy-language','Policy Language','Customize guest-facing labels for payment schedules, refunds and cancellation policies.',20,NULL);

INSERT INTO "sys_app_copy_groups" ("id","name","description","sort_order","setting_key") VALUES ('general','General','General application copy.',100,NULL);

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.refundable_language','Policy Language','Refundable Language','Sets the main guest-facing heading shown on the policy/payment timeline for refundable bookings (e.g., "Full refund").','Full refund','text',NULL,0,10,'2026-12-27 13:08:42','policy-language','Refundable','Labels for fully refundable payments.',75,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.refundable_language_subtitle','Policy Language','Refundable Language Subtitle','Sets the supporting subtitle beneath the refundable policy heading on the payment timeline (e.g., "Cancel and get your deposit back").','Cancel and get your deposit back','text',NULL,0,20,'2026-12-27 13:08:42','policy-language','Refundable','Labels for fully refundable payments.',75,'subheadline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.partially_refundable_language','Policy Language','Partially Refundable Language','Sets the main guest-facing heading shown on the policy/payment timeline for partially refundable bookings (e.g., "Deposit kept").','Deposit kept','text',NULL,0,30,'2026-12-27 13:08:42','policy-language','Partially Refundable','Labels for cancellation with a partial refund.',75,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.partially_refundable_language_subtitle','Policy Language','Partially Refundable Language Subtitle','Sets the supporting subtitle shown beneath the partially refundable policy heading on the payment timeline (e.g., "Cancellation fee applies").','Cancellation fee applies','text',NULL,0,40,'2026-12-27 13:08:42','policy-language','Partially Refundable','Labels for cancellation with a partial refund.',75,'subheadline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.non_refundable_language','Policy Language','Non-Refundable Language','Sets the main guest-facing heading shown on the policy/payment timeline for non-refundable bookings (e.g., "Nothing back").','Nothing back','text',NULL,0,50,'2026-12-27 13:08:42','policy-language','Non-Refundable','Labels for non-refundable payments.',75,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.non_refundable_language_subtitle','Policy Language','Non-Refundable Language Subtitle','Sets the supporting subtitle shown beneath the non-refundable policy heading on the payment timeline (e.g., "Stay is fully paid and locked").','Stay is fully paid and locked','text',NULL,0,60,'2026-12-27 13:08:42','policy-language','Non-Refundable','Labels for non-refundable payments.',75,'subheadline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.at_time_of_booking','Policy Language','At Time of Booking','Sets the guest-facing label for the initial payment step at checkout in the policy/payment timeline (e.g., "Due today").','Due today','text',NULL,0,70,'2026-12-27 13:08:42','policy-language','At Time of Booking','Labels for the initial payment at booking.',75,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.at_time_of_booking_subtitle','Policy Language','At Time of Booking Subtitle','Sets the supporting subtitle beneath the "At Time of Booking" label explaining when the initial charge occurs (e.g., "Amount charged once confirmed").','Amount charged once confirmed','text',NULL,0,80,'2026-12-27 13:08:42','policy-language','At Time of Booking','Labels for the initial payment at booking.',75,'subheadline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.next_due_date','Policy Language','Next Due Date','Sets the guest-facing label for the upcoming balance payment milestone on the policy/payment timeline (e.g., "Final payment").','Final payment','text',NULL,0,90,'2026-12-27 13:08:42','policy-language','Next Due Date','Labels for the next scheduled payment.',75,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('policy_language.next_due_date_subtitle','Policy Language','Next Due Date Subtitle','Sets the supporting subtitle beneath the "Next Due Date" label describing the remaining balance (e.g., "Remaining amount due").','Remaining amount due','text',NULL,0,100,'2026-12-27 13:08:42','policy-language','Next Due Date','Labels for the next scheduled payment.',75,'subheadline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.headline_1','Feature Section','Feature Headline 1','Sets the headline displayed on the first feature card in the date selection step (e.g., "Disappear for a While").','Disappear for a While','text',NULL,0,110,'2026-12-27 13:08:42','feature-section','Feature 1','Customize the content displayed on feature card 1.',NULL,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.paragraph_1','Feature Section','Feature Paragraph 1','Sets the descriptive body copy displayed below the headline on the first date selection feature card.','Trade pavement for mountain air and the kind of quiet that makes you forget what day it is.','text',NULL,0,120,'2026-12-27 13:08:42','feature-section','Feature 1','Customize the content displayed on feature card 1.',NULL,'body');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.icon_1','Feature Section','Feature Icon 1','Selects or defines the icon displayed on the first feature card in the date selection step.','','icon','/assets/icons/icons-simple/hammock.svg',0,130,'2026-12-27 13:08:42','feature-section','Feature 1','Customize the content displayed on feature card 1.',NULL,'icon');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.headline_2','Feature Section','Feature Headline 2','Sets the headline displayed on the second feature card in the date selection step (e.g., "Soak It All In").','Soak It All In','text',NULL,0,210,'2026-12-27 13:08:42','feature-section','Feature 2','Customize the content displayed on feature card 2.',NULL,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.paragraph_2','Feature Section','Feature Paragraph 2','Sets the descriptive body copy displayed below the headline on the second date selection feature card.','Sauna, outdoor hangs, long baths and plenty of ways to slow the whole operation down.','text',NULL,0,220,'2026-12-27 13:08:42','feature-section','Feature 2','Customize the content displayed on feature card 2.',NULL,'body');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.icon_2','Feature Section','Feature Icon 2','Selects or defines the icon displayed on the second feature card in the date selection step.','','icon','/assets/icons/icons-simple/estonian_sauna.svg',0,230,'2026-12-27 13:08:42','feature-section','Feature 2','Customize the content displayed on feature card 2.',NULL,'icon');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.headline_3','Feature Section','Feature Headline 3','Sets the headline displayed on the third feature card in the date selection step (e.g., "Better Together").','Better Together','text',NULL,0,310,'2026-12-27 13:08:42','feature-section','Feature 3','Customize the content displayed on feature card 3.',NULL,'headline');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.paragraph_3','Feature Section','Feature Paragraph 3','Sets the descriptive body copy displayed below the headline on the third date selection feature card.','Dinner, drinks, fireside nights and whatever happens next. Cowboy is made for gathering.','text',NULL,0,320,'2026-12-27 13:08:42','feature-section','Feature 3','Customize the content displayed on feature card 3.',NULL,'body');

INSERT INTO "sys_app_copy" ("copy_key","group_name","portal_name","description","default_text","value_type","default_icon_path","is_global","sort_order","updated_at","group_id","subgroup","subgroup_description","max_characters","content_slot") VALUES ('feature_section.icon_3','Feature Section','Feature Icon 3','Selects or defines the icon displayed on the third feature card in the date selection step.','','icon','/assets/icons/icons-simple/campfire.svg',0,330,'2026-12-27 13:08:42','feature-section','Feature 3','Customize the content displayed on feature card 3.',NULL,'icon');

UPDATE custom_themes SET "draft_version"=NULL,"published_version"=1,"published_at"='2026-12-27 13:08:44' WHERE id='theme_default';

CREATE VIEW configurable_rate_cards AS
 SELECT
   c.id AS card_id,
   a.rate_id,
   r.tenant_id,
   r.location_id,
   r.name AS rate_name,
   r.rate_product_id,
   r.status AS rate_status,
   r.member_only,
   c.eyebrow AS card_eyebrow,
   c.headline AS card_headline,
   c.description AS card_description,
   c.cta_label AS card_cta_label,
   r.eyebrow AS rate_eyebrow,
   r.headline AS rate_headline,
   r.description AS rate_description,
   r.cta_label AS rate_cta_label,
   c.full_card_path,
   c.compact_card_path,
   c.horizontal_card_path,
   c.desktop_overlay_position_code,
   c.mobile_overlay_position_code,
   c.theme_id,
   COALESCE(c.theme_id, fallback.theme_id) AS effective_theme_id,
   c.is_default_theme,
   c.default_card
 FROM rate_card_assignments a
 JOIN rate_cards c ON c.tenant_id = a.tenant_id AND c.id = a.card_id
 JOIN rates r ON r.tenant_id = a.tenant_id AND r.id = a.rate_id
 JOIN app_settings s ON s.tenant_id = c.tenant_id
    AND s.setting_key = 'booking.configurable_rate_cards'
    AND s.enabled = 1 AND s.is_global = 1 AND s.value_type = 'boolean'
    AND json_extract(COALESCE(s.value, s.default_value), '$') IN (1, true, 'true')
 LEFT JOIN rate_cards fallback ON fallback.tenant_id = c.tenant_id AND fallback.is_default_theme = 1;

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
SELECT l.tenant_id,l.policy_id,l.location_id
FROM policy_availability_locations l
JOIN policies p ON p.tenant_id=l.tenant_id AND p.id=l.policy_id
WHERE p.availability_scope<>'location';

CREATE VIEW effective_app_copy AS
SELECT
  t.id AS tenant_id,
  s.copy_key, s.group_name, s.portal_name, s.description,
  s.default_text, s.default_icon_path, s.value_type, s.is_global, s.sort_order,
  a.id AS copy_id,
  -- Blank text inherits: it must not mask a lower-precedence override.
  CASE WHEN trim(a.custom_text) <> '' THEN a.custom_text ELSE s.default_text END AS effective_text,
  a.icon_id,
  CASE
    WHEN trim(a.custom_text) <> '' OR a.icon_id IS NOT NULL THEN 'tenant'
    ELSE 'system'
  END AS source
FROM tenants t
CROSS JOIN sys_app_copy s
LEFT JOIN app_copy a ON a.tenant_id = t.id AND a.copy_key = s.copy_key;

CREATE VIEW effective_app_copy_locations AS
SELECT
  l.tenant_id,
  l.id AS location_id,
  e.copy_key, e.group_name, e.portal_name, e.description,
  e.default_text, e.default_icon_path, e.value_type, e.is_global, e.sort_order,
  e.copy_id,
  CASE WHEN trim(o.custom_text) <> '' THEN o.custom_text ELSE e.effective_text END AS effective_text,
  COALESCE(o.icon_id, e.icon_id) AS icon_id,
  CASE
    WHEN trim(o.custom_text) <> '' OR o.icon_id IS NOT NULL THEN 'property'
    ELSE e.source
  END AS source
FROM locations l
JOIN effective_app_copy e ON e.tenant_id = l.tenant_id
LEFT JOIN app_copy_locations o
  ON o.tenant_id = l.tenant_id AND o.location_id = l.id
 AND o.copy_id = e.copy_id AND o.global_flag = 0;

CREATE VIEW event_recurrence_violations AS
  SELECT w.tenant_id, w.event_id, w.weekday
  FROM event_recurrence_weekdays w
  JOIN events e ON e.tenant_id = w.tenant_id AND e.id = w.event_id
  WHERE e.recurrence_type = 'one_time';

CREATE VIEW effective_custom_themes AS
SELECT t.id AS tenant_id, c.id AS theme_id, c.name, c.theme_key,
       c.tenant_id AS theme_tenant_id, r.version, r.light_tokens_json,
       r.dark_tokens_json, r.dimensions_json, c.published_at
FROM tenants t
JOIN custom_themes c ON c.id = COALESCE(
  (SELECT ct.id FROM custom_themes ct WHERE ct.tenant_id=t.id AND ct.published_version IS NOT NULL),
  (SELECT dt.id FROM custom_themes dt WHERE dt.tenant_id IS NULL AND dt.theme_key='default' AND dt.published_version IS NOT NULL)
)
JOIN custom_theme_revisions r ON r.theme_id=c.id AND r.version=c.published_version;

CREATE VIEW sys_app_copy_catalog AS
SELECT s.*, g.name AS group_display_name, g.description AS group_description,
       g.sort_order AS group_sort_order
FROM sys_app_copy s JOIN sys_app_copy_groups g ON g.id = s.group_id;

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

CREATE TRIGGER rate_card_theme_hex_insert BEFORE INSERT ON rate_card_themes
WHEN (NEW.button_color IS NOT NULL AND (length(NEW.button_color)<>7 OR substr(NEW.button_color,1,1)<>'#' OR substr(NEW.button_color,2) GLOB '*[^0-9A-Fa-f]*'))
 OR (NEW.text_color IS NOT NULL AND (length(NEW.text_color)<>7 OR substr(NEW.text_color,1,1)<>'#' OR substr(NEW.text_color,2) GLOB '*[^0-9A-Fa-f]*'))
BEGIN SELECT RAISE(ABORT,'rate_card_theme_invalid_hex_color'); END;

CREATE TRIGGER rate_card_theme_hex_update BEFORE UPDATE OF button_color,text_color ON rate_card_themes
WHEN (NEW.button_color IS NOT NULL AND (length(NEW.button_color)<>7 OR substr(NEW.button_color,1,1)<>'#' OR substr(NEW.button_color,2) GLOB '*[^0-9A-Fa-f]*'))
 OR (NEW.text_color IS NOT NULL AND (length(NEW.text_color)<>7 OR substr(NEW.text_color,1,1)<>'#' OR substr(NEW.text_color,2) GLOB '*[^0-9A-Fa-f]*'))
BEGIN SELECT RAISE(ABORT,'rate_card_theme_invalid_hex_color'); END;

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

CREATE TRIGGER tenant_visual_rate_product_card_default AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES ('visual-rate-product-card:'||NEW.id,NEW.id,'booking.visual_rate_product_card','Rates','Visual Rate Product Card',
 'Enable visual rate product cards for all locations.','boolean','false',NULL,1,1);
END;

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

CREATE TRIGGER tenant_member_rates_default AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES('member-rates:'||NEW.id,NEW.id,'booking.member_rates','Rates','Member Rates','Enable member rate products for all locations.','boolean','false',NULL,1,1);
END;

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

CREATE TRIGGER room_components_validate_insert BEFORE INSERT ON room_components WHEN
 NOT EXISTS(SELECT 1 FROM rooms WHERE tenant_id=NEW.tenant_id AND location_id=NEW.location_id AND id=NEW.room_id AND inventory_kind='component-room') OR EXISTS(
 WITH RECURSIVE descendants(id) AS (SELECT NEW.component_room_id UNION SELECT r.component_room_id FROM room_components r JOIN descendants d ON r.room_id=d.id WHERE r.tenant_id=NEW.tenant_id AND r.location_id=NEW.location_id)
 SELECT 1 FROM descendants WHERE id=NEW.room_id)
 BEGIN SELECT RAISE(ABORT,'invalid_room_component'); END;

CREATE TRIGGER room_components_immutable_update BEFORE UPDATE ON room_components BEGIN SELECT RAISE(ABORT,'replace_room_component_relationship'); END;

CREATE TRIGGER rooms_component_kind_update BEFORE UPDATE OF inventory_kind ON rooms WHEN NEW.inventory_kind<>'component-room' AND EXISTS(SELECT 1 FROM room_components WHERE tenant_id=OLD.tenant_id AND location_id=OLD.location_id AND room_id=OLD.id) BEGIN SELECT RAISE(ABORT,'room_has_components'); END;

CREATE TRIGGER room_type_reviews_source_insert BEFORE INSERT ON room_type_reviews WHEN NEW.review_source IS NOT NULL AND NOT EXISTS(SELECT 1 FROM review_sources WHERE tenant_id=NEW.tenant_id AND id=NEW.review_source) BEGIN SELECT RAISE(ABORT,'unknown_review_source'); END;

CREATE TRIGGER room_type_reviews_source_update BEFORE UPDATE OF tenant_id,review_source ON room_type_reviews WHEN NEW.review_source IS NOT NULL AND NOT EXISTS(SELECT 1 FROM review_sources WHERE tenant_id=NEW.tenant_id AND id=NEW.review_source) BEGIN SELECT RAISE(ABORT,'unknown_review_source'); END;

CREATE TRIGGER match_feature_amenities_require_amenity_insert BEFORE INSERT ON match_feature_amenities
WHEN (SELECT evaluation_mode FROM match_feature_definitions WHERE tenant_id=NEW.tenant_id AND feature_key=NEW.feature_key)<>'amenity'
BEGIN SELECT RAISE(ABORT,'match_feature_not_amenity'); END;

CREATE TRIGGER match_feature_amenities_require_amenity_update BEFORE UPDATE ON match_feature_amenities
WHEN (SELECT evaluation_mode FROM match_feature_definitions WHERE tenant_id=NEW.tenant_id AND feature_key=NEW.feature_key)<>'amenity'
BEGIN SELECT RAISE(ABORT,'match_feature_not_amenity'); END;

CREATE TRIGGER match_feature_definitions_keep_amenity_mode BEFORE UPDATE OF evaluation_mode ON match_feature_definitions
WHEN NEW.evaluation_mode<>'amenity' AND EXISTS(SELECT 1 FROM match_feature_amenities WHERE tenant_id=OLD.tenant_id AND feature_key=OLD.feature_key)
BEGIN SELECT RAISE(ABORT,'match_feature_has_amenity_mappings'); END;

CREATE TRIGGER room_match_interest_scores_configured_insert BEFORE INSERT ON room_match_interest_scores
WHEN (SELECT scoring_basis FROM match_interests WHERE tenant_id=NEW.tenant_id AND id=NEW.interest_id)<>'configured'
BEGIN SELECT RAISE(ABORT,'interest_not_configured'); END;

CREATE TRIGGER room_match_interest_scores_configured_update BEFORE UPDATE ON room_match_interest_scores
WHEN (SELECT scoring_basis FROM match_interests WHERE tenant_id=NEW.tenant_id AND id=NEW.interest_id)<>'configured'
BEGIN SELECT RAISE(ABORT,'interest_not_configured'); END;

CREATE TRIGGER match_interests_keep_configured_basis BEFORE UPDATE OF scoring_basis ON match_interests
WHEN NEW.scoring_basis<>'configured' AND EXISTS(SELECT 1 FROM room_match_interest_scores WHERE tenant_id=OLD.tenant_id AND interest_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'interest_has_scores'); END;

CREATE TRIGGER trg_cow150_media_placement_scope_insert
BEFORE INSERT ON media_placements
WHEN NEW.target_table IN ('locations', 'buildings')
BEGIN
  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'locations'
    AND NOT EXISTS (
      SELECT 1
        FROM locations l
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE l.id = NEW.target_id
         AND l.tenant_id = NEW.tenant_id
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS l.id)
    );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'buildings'
    AND NOT EXISTS (
      SELECT 1
        FROM buildings b
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE b.id = NEW.target_id
         AND b.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS b.location_id)
    );
END;

CREATE TRIGGER trg_cow150_media_placement_scope_update
BEFORE UPDATE OF tenant_id, media_asset_id, target_table, target_id, placement_type ON media_placements
WHEN NEW.target_table IN ('locations', 'buildings')
BEGIN
  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'locations'
    AND NOT EXISTS (
      SELECT 1
        FROM locations l
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE l.id = NEW.target_id
         AND l.tenant_id = NEW.tenant_id
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS l.id)
    );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE NEW.target_table = 'buildings'
    AND NOT EXISTS (
      SELECT 1
        FROM buildings b
        JOIN media_assets a
          ON a.id = NEW.media_asset_id AND a.tenant_id = NEW.tenant_id
       WHERE b.id = NEW.target_id
         AND b.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND a.kind = 'image'
         AND (a.location_id IS NULL OR a.location_id IS b.location_id)
    );
END;

CREATE TRIGGER trg_cow150_media_asset_scope_update
BEFORE UPDATE OF tenant_id, location_id, kind ON media_assets
BEGIN
  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN locations l
        ON p.target_table = 'locations'
       AND l.id = p.target_id AND l.tenant_id = p.tenant_id
     WHERE p.media_asset_id = OLD.id
       AND p.tenant_id = OLD.tenant_id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.kind <> 'image'
         OR (NEW.location_id IS NOT NULL AND NEW.location_id IS NOT l.id)
       )
  );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN buildings b
        ON p.target_table = 'buildings'
       AND b.id = p.target_id AND b.tenant_id = p.tenant_id
     WHERE p.media_asset_id = OLD.id
       AND p.tenant_id = OLD.tenant_id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.kind <> 'image'
         OR b.location_id IS NULL
         OR (NEW.location_id IS NOT NULL AND NEW.location_id IS NOT b.location_id)
       )
  );
END;

CREATE TRIGGER trg_cow150_active_media_placement_insert
BEFORE INSERT ON media_placements
BEGIN
  SELECT RAISE(ABORT, 'media_asset_retired')
  WHERE NOT EXISTS (
    SELECT 1 FROM media_assets a
    LEFT JOIN media_assets_metadata md
      ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
    WHERE a.id = NEW.media_asset_id
      AND a.tenant_id = NEW.tenant_id
      AND COALESCE(md.status, 'active') = 'active'
  );
END;

CREATE TRIGGER trg_cow150_active_media_placement_update
BEFORE UPDATE OF media_asset_id, tenant_id ON media_placements
BEGIN
  SELECT RAISE(ABORT, 'media_asset_retired')
  WHERE NOT EXISTS (
    SELECT 1 FROM media_assets a
    LEFT JOIN media_assets_metadata md
      ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
    WHERE a.id = NEW.media_asset_id
      AND a.tenant_id = NEW.tenant_id
      AND COALESCE(md.status, 'active') = 'active'
  );
END;

CREATE TRIGGER policies_icon_link_delete AFTER DELETE ON policies BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
END;

CREATE TRIGGER policies_icon_link_insert AFTER INSERT ON policies BEGIN
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER policies_icon_link_update AFTER UPDATE ON policies BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER policies_icon_validate_insert BEFORE INSERT ON policies
WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER policies_icon_validate_update BEFORE UPDATE OF icon_id ON policies
WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

CREATE TRIGGER policy_assignments_window_validate_insert BEFORE INSERT ON policy_assignments
WHEN (NEW.booking_start_time IS NOT NULL AND NEW.booking_start_date IS NULL)
  OR (NEW.booking_end_time IS NOT NULL AND NEW.booking_end_date IS NULL)
  OR (NEW.stay_start_time IS NOT NULL AND NEW.stay_start_date IS NULL)
  OR (NEW.stay_end_time IS NOT NULL AND NEW.stay_end_date IS NULL)
  OR (NEW.booking_start_date IS NOT NULL AND NEW.booking_end_date IS NOT NULL AND
      datetime(NEW.booking_start_date||' '||COALESCE(NEW.booking_start_time,'00:00')) >
      datetime(NEW.booking_end_date||' '||COALESCE(NEW.booking_end_time,'23:59')))
  OR (NEW.stay_start_date IS NOT NULL AND NEW.stay_end_date IS NOT NULL AND
      datetime(NEW.stay_start_date||' '||COALESCE(NEW.stay_start_time,'00:00')) >
      datetime(NEW.stay_end_date||' '||COALESCE(NEW.stay_end_time,'23:59')))
BEGIN SELECT RAISE(ABORT,'invalid_policy_assignment_window'); END;

CREATE TRIGGER policy_assignments_window_validate_update BEFORE UPDATE ON policy_assignments
WHEN (NEW.booking_start_time IS NOT NULL AND NEW.booking_start_date IS NULL)
  OR (NEW.booking_end_time IS NOT NULL AND NEW.booking_end_date IS NULL)
  OR (NEW.stay_start_time IS NOT NULL AND NEW.stay_start_date IS NULL)
  OR (NEW.stay_end_time IS NOT NULL AND NEW.stay_end_date IS NULL)
  OR (NEW.booking_start_date IS NOT NULL AND NEW.booking_end_date IS NOT NULL AND
      datetime(NEW.booking_start_date||' '||COALESCE(NEW.booking_start_time,'00:00')) >
      datetime(NEW.booking_end_date||' '||COALESCE(NEW.booking_end_time,'23:59')))
  OR (NEW.stay_start_date IS NOT NULL AND NEW.stay_end_date IS NOT NULL AND
      datetime(NEW.stay_start_date||' '||COALESCE(NEW.stay_start_time,'00:00')) >
      datetime(NEW.stay_end_date||' '||COALESCE(NEW.stay_end_time,'23:59')))
BEGIN SELECT RAISE(ABORT,'invalid_policy_assignment_window'); END;

CREATE TRIGGER policy_assignments_scope_validate_insert BEFORE INSERT ON policy_assignments
WHEN EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.policy_id AND p.availability_scope='location')
 AND (NEW.is_global=1 OR NOT EXISTS (
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=NEW.tenant_id AND l.policy_id=NEW.policy_id AND l.enabled=1
     AND l.location_id=COALESCE(NEW.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=NEW.tenant_id AND rt.id=NEW.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.rate_id))
 ))
BEGIN SELECT RAISE(ABORT,'policy_not_available_at_target_property'); END;

CREATE TRIGGER policy_assignments_scope_validate_update BEFORE UPDATE ON policy_assignments
WHEN EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.policy_id AND p.availability_scope='location')
 AND (NEW.is_global=1 OR NOT EXISTS (
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=NEW.tenant_id AND l.policy_id=NEW.policy_id AND l.enabled=1
     AND l.location_id=COALESCE(NEW.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=NEW.tenant_id AND rt.id=NEW.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.rate_id))
 ))
BEGIN SELECT RAISE(ABORT,'policy_not_available_at_target_property'); END;

CREATE TRIGGER policies_availability_scope_validate_update BEFORE UPDATE OF availability_scope ON policies
WHEN NEW.availability_scope='location' AND EXISTS (
  SELECT 1 FROM policy_assignments a
  WHERE a.tenant_id=NEW.tenant_id AND a.policy_id=NEW.id
    AND (a.is_global=1 OR NOT EXISTS (
      SELECT 1 FROM policy_availability_locations l
      WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
        AND l.location_id=COALESCE(a.location_id,
          (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
          (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))))
)
BEGIN SELECT RAISE(ABORT,'policy_assignments_require_availability'); END;

CREATE TRIGGER policy_availability_scope_insert BEFORE INSERT ON policy_availability_locations
WHEN NOT EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.policy_id AND p.availability_scope='location')
BEGIN SELECT RAISE(ABORT,'policy_not_location_scoped'); END;

CREATE TRIGGER policy_availability_scope_update BEFORE UPDATE OF enabled,location_id,policy_id ON policy_availability_locations
WHEN (NEW.enabled=0 OR NEW.location_id<>OLD.location_id OR NEW.policy_id<>OLD.policy_id)
 AND EXISTS (
   SELECT 1 FROM policy_assignments a
   WHERE a.tenant_id=OLD.tenant_id AND a.policy_id=OLD.policy_id AND a.enabled=1 AND a.is_global=0
     AND COALESCE(a.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))=OLD.location_id
     AND NOT EXISTS (
       SELECT 1 FROM policy_availability_locations l
       WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
         AND l.location_id=COALESCE(a.location_id,
           (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
           (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))
         AND NOT (l.tenant_id=OLD.tenant_id AND l.policy_id=OLD.policy_id AND l.location_id=OLD.location_id))
 )
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;

CREATE TRIGGER policy_availability_scope_delete BEFORE DELETE ON policy_availability_locations
WHEN EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.id=OLD.policy_id AND p.availability_scope='location')
 AND EXISTS (
   SELECT 1 FROM policy_assignments a
   WHERE a.tenant_id=OLD.tenant_id AND a.policy_id=OLD.policy_id AND a.enabled=1 AND a.is_global=0
     AND COALESCE(a.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))=OLD.location_id
     AND NOT EXISTS (
       SELECT 1 FROM policy_availability_locations l
       WHERE l.tenant_id=OLD.tenant_id AND l.policy_id=OLD.policy_id AND l.enabled=1
         AND l.location_id=OLD.location_id AND l.rowid<>OLD.rowid)
 )
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;

CREATE TRIGGER policy_assignments_priority_validate_insert BEFORE INSERT ON policy_assignments
WHEN NEW.enabled=1 AND EXISTS (
  SELECT 1 FROM policy_assignments o
  WHERE o.tenant_id=NEW.tenant_id AND o.enabled=1 AND o.id<>NEW.id
    AND o.override_priority=NEW.override_priority
    AND o.is_global=NEW.is_global
    AND COALESCE(o.location_id,'')=COALESCE(NEW.location_id,'')
    AND COALESCE(o.room_type_id,'')=COALESCE(NEW.room_type_id,'')
    AND COALESCE(o.rate_id,'')=COALESCE(NEW.rate_id,'')
    AND o.policy_id<>NEW.policy_id
    AND (o.booking_start_date IS NULL OR NEW.booking_end_date IS NULL OR o.booking_start_date<=NEW.booking_end_date)
    AND (NEW.booking_start_date IS NULL OR o.booking_end_date IS NULL OR NEW.booking_start_date<=o.booking_end_date)
    AND (o.stay_start_date IS NULL OR NEW.stay_end_date IS NULL OR o.stay_start_date<=NEW.stay_end_date)
    AND (NEW.stay_start_date IS NULL OR o.stay_end_date IS NULL OR NEW.stay_start_date<=o.stay_end_date)
)
BEGIN SELECT RAISE(ABORT,'ambiguous_policy_priority'); END;

CREATE TRIGGER policy_assignments_priority_validate_update BEFORE UPDATE ON policy_assignments
WHEN NEW.enabled=1 AND EXISTS (
  SELECT 1 FROM policy_assignments o
  WHERE o.tenant_id=NEW.tenant_id AND o.enabled=1 AND o.id<>NEW.id
    AND o.override_priority=NEW.override_priority
    AND o.is_global=NEW.is_global
    AND COALESCE(o.location_id,'')=COALESCE(NEW.location_id,'')
    AND COALESCE(o.room_type_id,'')=COALESCE(NEW.room_type_id,'')
    AND COALESCE(o.rate_id,'')=COALESCE(NEW.rate_id,'')
    AND o.policy_id<>NEW.policy_id
    AND (o.booking_start_date IS NULL OR NEW.booking_end_date IS NULL OR o.booking_start_date<=NEW.booking_end_date)
    AND (NEW.booking_start_date IS NULL OR o.booking_end_date IS NULL OR NEW.booking_start_date<=o.booking_end_date)
    AND (o.stay_start_date IS NULL OR NEW.stay_end_date IS NULL OR o.stay_start_date<=NEW.stay_end_date)
    AND (NEW.stay_start_date IS NULL OR o.stay_end_date IS NULL OR NEW.stay_start_date<=o.stay_end_date)
)
BEGIN SELECT RAISE(ABORT,'ambiguous_policy_priority'); END;

CREATE TRIGGER trg_eel_profile_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id <> NEW.location_id
  );
END;

CREATE TRIGGER trg_eel_profile_scope_update
BEFORE UPDATE OF kind, location_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id <> NEW.location_id
  );
END;

CREATE TRIGGER trg_eel_building_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    JOIN buildings b ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER trg_eel_building_scope_update
BEFORE UPDATE OF kind, building_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    JOIN buildings b ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER trg_content_item_location_scope_update
BEFORE UPDATE OF location_id ON content_items
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    WHERE eel.content_item_id = NEW.id AND eel.tenant_id = NEW.tenant_id
      AND eel.kind = 'location_profile' AND eel.location_id IS NOT NULL
      AND NEW.location_id IS NOT NULL AND NEW.location_id <> eel.location_id
  );
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    JOIN buildings b ON b.id = eel.building_id AND b.tenant_id = NEW.tenant_id
    WHERE eel.content_item_id = NEW.id AND eel.tenant_id = NEW.tenant_id
      AND eel.kind = 'building_content' AND eel.building_id IS NOT NULL
      AND NEW.location_id IS NOT NULL AND NEW.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER trg_building_location_scope_update
BEFORE UPDATE OF location_id, tenant_id ON buildings
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    JOIN content_items ci
      ON ci.id = eel.content_item_id AND ci.tenant_id = eel.tenant_id
    WHERE eel.building_id = NEW.id AND eel.tenant_id = OLD.tenant_id
      AND eel.kind = 'building_content'
      AND ci.location_id IS NOT NULL
      AND (ci.location_id IS NOT NEW.location_id OR NEW.tenant_id IS NOT OLD.tenant_id)
  );
END;

CREATE TRIGGER trg_cow150_eel_validate_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND NEW.location_id IS NULL)
     OR (NEW.kind = 'building_content' AND NEW.building_id IS NULL);

  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE NEW.kind = 'location_profile'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN locations l
          ON l.id = NEW.location_id AND l.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND ci.location_id IS l.id
    );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE NEW.kind = 'building_content'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN buildings b
          ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND ci.location_id IS b.location_id
    );
END;

CREATE TRIGGER trg_cow150_eel_validate_update
BEFORE UPDATE ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND NEW.location_id IS NULL)
     OR (NEW.kind = 'building_content' AND NEW.building_id IS NULL);

  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE NEW.kind = 'location_profile'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN locations l
          ON l.id = NEW.location_id AND l.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND ci.location_id IS l.id
    );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE NEW.kind = 'building_content'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN buildings b
          ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND ci.location_id IS b.location_id
    );
END;

CREATE TRIGGER trg_cow150_content_item_scope_update
BEFORE UPDATE OF location_id, tenant_id ON content_items
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'location_profile'
       AND (
         NEW.tenant_id IS NOT eel.tenant_id
         OR NEW.location_id IS NOT eel.location_id
       )
  );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
      JOIN buildings b
        ON b.id = eel.building_id AND b.tenant_id = eel.tenant_id
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'building_content'
       AND (
         NEW.tenant_id IS NOT eel.tenant_id
         OR b.location_id IS NULL
         OR NEW.location_id IS NOT b.location_id
       )
  );
END;

CREATE TRIGGER trg_cow150_building_scope_update
BEFORE UPDATE OF location_id, tenant_id ON buildings
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
      JOIN content_items ci
        ON ci.id = eel.content_item_id AND ci.tenant_id = eel.tenant_id
     WHERE eel.building_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'building_content'
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.location_id IS NULL
         OR ci.location_id IS NOT NEW.location_id
       )
  );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN media_assets a
        ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id
     WHERE p.tenant_id = OLD.tenant_id
       AND p.target_table = 'buildings'
       AND p.target_id = OLD.id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.location_id IS NULL
         OR a.kind <> 'image'
         OR (a.location_id IS NOT NULL AND a.location_id IS NOT NEW.location_id)
       )
  );
END;

CREATE TRIGGER trg_cow150_eel_item_kind_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE NOT EXISTS (
    SELECT 1
      FROM content_items ci
     WHERE ci.id = NEW.content_item_id
       AND ci.tenant_id = NEW.tenant_id
       AND ci.kind IS NEW.kind
  );
END;

CREATE TRIGGER trg_cow150_eel_item_kind_update
BEFORE UPDATE OF kind, content_item_id, tenant_id ON editorial_entity_links
WHEN OLD.kind IN ('location_profile', 'building_content')
  OR NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE NOT EXISTS (
    SELECT 1
      FROM content_items ci
     WHERE ci.id = NEW.content_item_id
       AND ci.tenant_id = NEW.tenant_id
       AND ci.kind IS NEW.kind
  );
END;

CREATE TRIGGER trg_cow150_content_item_kind_update
BEFORE UPDATE OF kind ON content_items
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND NEW.kind IS NOT eel.kind
  );
END;

CREATE TRIGGER trg_cow150_content_item_owner_required_insert
BEFORE INSERT ON content_items
WHEN NEW.status = 'published'
  AND NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE NOT EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = NEW.id
       AND eel.tenant_id = NEW.tenant_id
       AND eel.kind = NEW.kind
       AND (
         (NEW.kind = 'location_profile' AND eel.location_id IS NOT NULL AND eel.building_id IS NULL)
         OR
         (NEW.kind = 'building_content' AND eel.building_id IS NOT NULL AND eel.location_id IS NULL)
       )
  );
END;

CREATE TRIGGER trg_cow150_content_item_owner_required_publish
BEFORE UPDATE OF status, kind ON content_items
WHEN NEW.status = 'published'
  AND NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE NOT EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = NEW.id
       AND eel.tenant_id = NEW.tenant_id
       AND eel.kind = NEW.kind
       AND (
         (NEW.kind = 'location_profile' AND eel.location_id IS NOT NULL AND eel.building_id IS NULL)
         OR
         (NEW.kind = 'building_content' AND eel.building_id IS NOT NULL AND eel.location_id IS NULL)
       )
  );
END;

CREATE TRIGGER trg_cow150_published_owner_link_delete
BEFORE DELETE ON editorial_entity_links
WHEN OLD.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
     WHERE ci.id = OLD.content_item_id
       AND ci.tenant_id = OLD.tenant_id
       AND ci.status = 'published'
       AND ci.kind = OLD.kind
  );
END;

CREATE TRIGGER rate_geo_targeting_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.rate_geo_targeting' AND
 (NEW.is_global<>0 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_geo_targeting_boolean_required'); END;

CREATE TRIGGER rate_geo_targeting_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.rate_geo_targeting' OR NEW.setting_key='booking.rate_geo_targeting') AND
 (NEW.setting_key<>'booking.rate_geo_targeting' OR NEW.is_global<>0 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_geo_targeting_boolean_required'); END;

CREATE TRIGGER configurable_rate_cards_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.configurable_rate_cards' AND
 (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER configurable_rate_cards_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.configurable_rate_cards' OR NEW.setting_key='booking.configurable_rate_cards') AND
 (NEW.setting_key<>'booking.configurable_rate_cards' OR NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER tenant_rate_geo_defaults AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES
  ('configurable-rate-cards:'||NEW.id,NEW.id,'booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',NULL,1,1),
  ('rate-geo-targeting:'||NEW.id,NEW.id,'booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products.','boolean','false',NULL,1,0);
END;

CREATE TRIGGER app_copy_icon_link_delete AFTER DELETE ON app_copy BEGIN
  DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
END;

CREATE TRIGGER app_copy_icon_link_insert AFTER INSERT ON app_copy BEGIN
  INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
  SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_icon_link_update AFTER UPDATE ON app_copy BEGIN
  DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='app_copy' AND target_id=OLD.id;
  INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
  SELECT NEW.tenant_id,NEW.icon_id,'app_copy',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;

CREATE TRIGGER app_copy_typed_value_insert
BEFORE INSERT ON app_copy
WHEN (NEW.value_type='text' AND NEW.icon_id IS NOT NULL)
  OR (NEW.value_type='icon' AND NEW.custom_text IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'app_copy_value_type_mismatch');
END;

CREATE TRIGGER app_copy_typed_value_update
BEFORE UPDATE OF value_type, custom_text, icon_id ON app_copy
WHEN (NEW.value_type='text' AND NEW.icon_id IS NOT NULL)
  OR (NEW.value_type='icon' AND NEW.custom_text IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'app_copy_value_type_mismatch');
END;

CREATE TRIGGER app_copy_locations_icon_available_insert
BEFORE INSERT ON app_copy_locations
WHEN NEW.value_type='icon'
BEGIN
  SELECT RAISE(ABORT, 'icon_not_available')
  WHERE NOT EXISTS (
    SELECT 1 FROM icons i
    WHERE i.id = NEW.icon_id AND i.tenant_id = NEW.tenant_id AND i.status = 'active'
      AND (i.is_global = 1 OR EXISTS (
        SELECT 1 FROM icon_locations il
        WHERE il.tenant_id = i.tenant_id AND il.icon_id = i.id AND il.location_id = NEW.location_id
      ))
  );
END;

CREATE TRIGGER app_copy_locations_icon_available_update
BEFORE UPDATE OF icon_id, value_type, location_id ON app_copy_locations
WHEN NEW.value_type='icon'
BEGIN
  SELECT RAISE(ABORT, 'icon_not_available')
  WHERE NOT EXISTS (
    SELECT 1 FROM icons i
    WHERE i.id = NEW.icon_id AND i.tenant_id = NEW.tenant_id AND i.status = 'active'
      AND (i.is_global = 1 OR EXISTS (
        SELECT 1 FROM icon_locations il
        WHERE il.tenant_id = i.tenant_id AND il.icon_id = i.id AND il.location_id = NEW.location_id
      ))
  );
END;

CREATE TRIGGER events_rotate_mutation_version
AFTER UPDATE ON events
WHEN NEW.mutation_version = OLD.mutation_version
BEGIN
  UPDATE events SET mutation_version = lower(hex(randomblob(16)))
  WHERE id = NEW.id AND tenant_id = NEW.tenant_id;
END;

CREATE TRIGGER trg_cow163_global_editor_insert
BEFORE INSERT ON users
WHEN NEW.is_global = 1 AND NEW.role = 'editor'
BEGIN
  SELECT RAISE(ABORT, 'global_editor_forbidden');
END;

CREATE TRIGGER trg_cow163_global_editor_update
BEFORE UPDATE OF is_global, role ON users
WHEN NEW.is_global = 1 AND NEW.role = 'editor'
BEGIN
  SELECT RAISE(ABORT, 'global_editor_forbidden');
END;

CREATE TRIGGER trg_cow163_access_audit_actor_required
BEFORE INSERT ON audit_logs
WHEN NEW.action IN (
  'user_invited', 'user_role_changed', 'user_status_changed',
  'user_global_changed', 'user_locations_changed',
  'user_self_registered', 'user_directory_activated'
) AND (NEW.actor IS NULL OR NEW.actor = '')
BEGIN
  SELECT RAISE(ABORT, 'access_audit_actor_required');
END;

CREATE TRIGGER trg_cow163_keep_last_global_admin
BEFORE UPDATE OF role, status, is_global ON users
WHEN OLD.is_global = 1 AND OLD.role = 'admin' AND OLD.status = 'active'
 AND (NEW.role <> 'admin' OR NEW.status <> 'active' OR NEW.is_global <> 1)
BEGIN
  SELECT RAISE(ABORT, 'last_portfolio_admin')
  WHERE NOT EXISTS (
    SELECT 1 FROM users u
     WHERE u.tenant_id = OLD.tenant_id
       AND u.id <> OLD.id
       AND u.is_global = 1 AND u.role = 'admin' AND u.status = 'active'
  );
END;

CREATE TRIGGER booking_carts_rotate_mutation_version
AFTER UPDATE ON booking_carts
WHEN NEW.mutation_version = OLD.mutation_version
BEGIN
  UPDATE booking_carts SET mutation_version = lower(hex(randomblob(16)))
  WHERE id = NEW.id AND tenant_id = NEW.tenant_id;
END;

CREATE TRIGGER icons_category_required_insert
BEFORE INSERT ON icons WHEN NEW.category_id IS NULL
BEGIN SELECT RAISE(ABORT,'icon_category_required'); END;

CREATE TRIGGER icons_category_required_update
BEFORE UPDATE OF category_id ON icons WHEN NEW.category_id IS NULL
BEGIN SELECT RAISE(ABORT,'icon_category_required'); END;

CREATE TRIGGER icons_category_consistency_insert BEFORE INSERT ON icons
WHEN NOT EXISTS(SELECT 1 FROM sys_content_categories WHERE id=NEW.category_id AND code=NEW.category AND active=1)
BEGIN SELECT RAISE(ABORT,'invalid_icon_category'); END;

CREATE TRIGGER icons_category_consistency_update BEFORE UPDATE OF category,category_id ON icons
WHEN NOT EXISTS(SELECT 1 FROM sys_content_categories WHERE id=NEW.category_id AND code=NEW.category AND active=1)
BEGIN SELECT RAISE(ABORT,'invalid_icon_category'); END;

CREATE TRIGGER trg_tenant_image_settings_defaults AFTER INSERT ON tenants
BEGIN
  INSERT INTO app_settings (id, tenant_id, setting_key, group_name, portal_name, value_type, default_value, value, enabled, is_global)
  SELECT lower(hex(randomblob(16))), NEW.id, s.setting_key, s.group_name, s.portal_name, s.value_type,
         s.default_value, s.default_value, 1, 1
  FROM sys_app_settings s
  WHERE s.setting_key IN ('images.storage_provider', 'images.provider', 'images.quality',
                          'images.widths', 'images.cloudinary_cloud_name')
  ON CONFLICT(tenant_id, setting_key) DO NOTHING;
END;

CREATE TRIGGER trg_events_sync_initial_publication AFTER INSERT ON events
WHEN NEW.source IS NOT NULL AND NEW.is_locked = 0 AND NEW.status != 'archived'
BEGIN
  UPDATE events SET status = CASE WHEN EXISTS (
    SELECT 1 FROM app_settings WHERE tenant_id = NEW.tenant_id
      AND setting_key = 'events.auto_publish' AND enabled = 1 AND is_global = 1
      AND target_table IS NULL AND value_type = 'boolean' AND json_type(value) = 'true'
  ) THEN 'published' ELSE 'draft' END
  WHERE tenant_id = NEW.tenant_id AND id = NEW.id;
END;

CREATE TRIGGER trg_events_venue_scope_insert
BEFORE INSERT ON events
WHEN NEW.venue_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM event_venues v WHERE v.id = NEW.venue_id
    AND v.tenant_id = NEW.tenant_id AND v.location_id = NEW.location_id
)
BEGIN
  SELECT RAISE(ABORT, 'event_venue_scope_mismatch');
END;

CREATE TRIGGER trg_events_venue_scope_update
BEFORE UPDATE OF venue_id, tenant_id, location_id ON events
WHEN NEW.venue_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM event_venues v WHERE v.id = NEW.venue_id
    AND v.tenant_id = NEW.tenant_id AND v.location_id = NEW.location_id
)
BEGIN
  SELECT RAISE(ABORT, 'event_venue_scope_mismatch');
END;

CREATE TRIGGER trg_event_venues_scope_immutable
BEFORE UPDATE OF id, tenant_id, location_id ON event_venues
WHEN NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id OR NEW.location_id IS NOT OLD.location_id
BEGIN
  SELECT RAISE(ABORT, 'event_venue_identity_immutable');
END;
