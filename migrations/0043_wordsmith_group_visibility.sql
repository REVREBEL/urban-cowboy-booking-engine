-- d1-migration: apply-once
-- d1-migration: transaction-required
CREATE TABLE IF NOT EXISTS sys_app_settings (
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

INSERT INTO sys_app_settings (setting_key,group_name,portal_name,description,value_type,default_value,is_global) VALUES
('amenities_features.new_icon_global_default','Icons','New uploads are global','Default scope for newly uploaded SVG icons in Amenities & Features.','boolean','true',1),
('booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',1),
('booking.member_rates','Rates','Member Rates','Enable member rate products for the selected location.','boolean','false',0),
('booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products at the selected location.','boolean','false',0),
('booking.enable_feature_section','Booking Engine','Enable Feature Section','Enables or disables the three feature highlight cards at the bottom of the date selection page. When enabled, personalize the main headline, description and icon for each card.','boolean','false',1),
('booking.production_layout','Booking Engine','Production Layout','Select Card Layout or Photo Layout for the production booking engine. Allowed values: card, photo.','string','"card"',1),
('booking.demo_layout','Booking Engine','Demo Layout','Select Card Layout or Photo Layout for the demo booking engine. Allowed values: card, photo.','string','"card"',1),
('booking.enable_demo_engine','Booking Engine','Enable Demo Engine','Enables the demo booking engine at /booking/studio.','boolean','false',0),
('booking.enable_event_dates_quick_selection','Booking Engine','Enable Event Dates Quick Selection','Provides one-click shortcut chips for curated seasonal events, marketing packages or popular date ranges, bypassing manual calendar navigation across months. Positioned inside the calendar picker modal or overlay, directly beneath the dual-month calendar view and above the primary search summary bar.','boolean','false',0)
ON CONFLICT(setting_key) DO NOTHING;

ALTER TABLE sys_app_copy_groups ADD COLUMN setting_key TEXT REFERENCES sys_app_settings(setting_key);
UPDATE sys_app_copy_groups SET setting_key = 'booking.enable_feature_section' WHERE id = 'feature-section';
CREATE INDEX idx_sys_app_copy_groups_setting_key ON sys_app_copy_groups(setting_key);
