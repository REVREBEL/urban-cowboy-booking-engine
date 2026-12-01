-- d1-migration: apply-once
-- Extend existing themes without rebuilding the referenced table.
ALTER TABLE rate_card_themes RENAME COLUMN accent_color_2 TO accent_color;
ALTER TABLE rate_card_themes ADD COLUMN slug_name TEXT GENERATED ALWAYS AS (lower(replace(trim(name), ' ', '_'))) VIRTUAL;
ALTER TABLE rate_card_themes ADD COLUMN button_style TEXT NOT NULL DEFAULT 'Filled' CHECK (button_style IN ('Filled','Outline'));
ALTER TABLE rate_card_themes ADD COLUMN font_family_name TEXT;
ALTER TABLE rate_card_themes ADD COLUMN font_family_css_value TEXT;
ALTER TABLE rate_card_themes ADD COLUMN upload_font_family TEXT;
ALTER TABLE rate_card_themes ADD COLUMN fallback_font_names TEXT;
ALTER TABLE rate_card_themes ADD COLUMN fallback_font_css_value TEXT;
ALTER TABLE rate_card_themes ADD COLUMN upload_fallback_font TEXT;
ALTER TABLE rate_card_themes ADD COLUMN border_options TEXT NOT NULL DEFAULT 'None' CHECK (border_options IN ('None','Single Solid Line','Double Solid Line'));
ALTER TABLE rate_card_themes ADD COLUMN desktop_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK (desktop_overlay_position IN ('Low','Normal','High'));
ALTER TABLE rate_card_themes ADD COLUMN mobile_overlay_position TEXT NOT NULL DEFAULT 'Normal' CHECK (mobile_overlay_position IN ('Low','Normal','High'));
ALTER TABLE rate_card_themes ADD COLUMN is_default_theme INTEGER NOT NULL DEFAULT 0 CHECK (is_default_theme IN (0,1));

-- SQLite cannot add CHECK constraints to existing columns in-place.
-- Enforce #RRGGBB on inserts and updates, retaining NULL for imported themes.
CREATE TRIGGER rate_card_theme_hex_insert BEFORE INSERT ON rate_card_themes
WHEN (NEW.button_color IS NOT NULL AND (length(NEW.button_color)<>7 OR substr(NEW.button_color,1,1)<>'#' OR substr(NEW.button_color,2) GLOB '*[^0-9A-Fa-f]*'))
 OR (NEW.text_color IS NOT NULL AND (length(NEW.text_color)<>7 OR substr(NEW.text_color,1,1)<>'#' OR substr(NEW.text_color,2) GLOB '*[^0-9A-Fa-f]*'))
BEGIN SELECT RAISE(ABORT,'rate_card_theme_invalid_hex_color'); END;

CREATE TRIGGER rate_card_theme_hex_update BEFORE UPDATE OF button_color,text_color ON rate_card_themes
WHEN (NEW.button_color IS NOT NULL AND (length(NEW.button_color)<>7 OR substr(NEW.button_color,1,1)<>'#' OR substr(NEW.button_color,2) GLOB '*[^0-9A-Fa-f]*'))
 OR (NEW.text_color IS NOT NULL AND (length(NEW.text_color)<>7 OR substr(NEW.text_color,1,1)<>'#' OR substr(NEW.text_color,2) GLOB '*[^0-9A-Fa-f]*'))
BEGIN SELECT RAISE(ABORT,'rate_card_theme_invalid_hex_color'); END;

CREATE UNIQUE INDEX idx_rate_card_themes_default ON rate_card_themes(tenant_id) WHERE is_default_theme=1;

-- Fail closed if existing non-null colors are invalid instead of overwriting them.
UPDATE rate_card_themes SET button_color=button_color,text_color=text_color;

-- Global-only booking setting; disabled experience by default. Store the flag
-- separately from legacy rate_card_global_settings.configurable_rate_cards.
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

INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
SELECT 'visual-rate-product-card:'||id,id,'booking.visual_rate_product_card','Rates','Visual Rate Product Card',
 'Enable visual rate product cards for all locations.','boolean','false',NULL,1,1
FROM tenants
WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE tenant_id=tenants.id AND setting_key='booking.visual_rate_product_card');

CREATE TRIGGER tenant_visual_rate_product_card_default AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES ('visual-rate-product-card:'||NEW.id,NEW.id,'booking.visual_rate_product_card','Rates','Visual Rate Product Card',
 'Enable visual rate product cards for all locations.','boolean','false',NULL,1,1);
END;
