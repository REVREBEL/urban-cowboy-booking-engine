-- d1-migration: apply-once
-- COW-156 Themes and Typography Schema
-- Introduces sys_border_styles, sys_button_styles, sys_websafe_fonts,
-- ref_colors, ref_fonts, ref_font_pairs, and ref_themes.

CREATE TABLE IF NOT EXISTS sys_border_styles (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sys_button_styles (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sys_websafe_fonts (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  css_family TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ref_colors (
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

CREATE TABLE IF NOT EXISTS ref_fonts (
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

CREATE TABLE IF NOT EXISTS ref_font_pairs (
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

CREATE TABLE IF NOT EXISTS ref_themes (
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

CREATE INDEX IF NOT EXISTS idx_ref_themes_font_pair ON ref_themes(tenant_id,font_pair_code);
CREATE INDEX IF NOT EXISTS idx_ref_themes_button_color ON ref_themes(tenant_id,button_color_code);
CREATE INDEX IF NOT EXISTS idx_ref_themes_text_color ON ref_themes(tenant_id,text_color_code);
CREATE INDEX IF NOT EXISTS idx_ref_themes_card_fill_color ON ref_themes(tenant_id,card_fill_color_code);
CREATE INDEX IF NOT EXISTS idx_ref_font_pairs_primary ON ref_font_pairs(tenant_id,primary_font_code);
CREATE INDEX IF NOT EXISTS idx_ref_font_pairs_secondary ON ref_font_pairs(tenant_id,secondary_font_code);

-- Global reference seeds
INSERT OR IGNORE INTO sys_border_styles(code, name, sort_order) VALUES
  ('none', 'None', 10),
  ('single', 'Single', 20),
  ('double', 'Double', 30);

INSERT OR IGNORE INTO sys_button_styles(code, name, sort_order) VALUES
  ('filled', 'Filled', 10),
  ('outline', 'Outline', 20);

INSERT OR IGNORE INTO sys_websafe_fonts(code, name, css_family, sort_order) VALUES
  ('arial', 'Arial', 'Arial, sans-serif', 10),
  ('verdana', 'Verdana', 'Verdana, sans-serif', 20),
  ('tahoma', 'Tahoma', 'Tahoma, sans-serif', 30),
  ('georgia', 'Georgia', 'Georgia, serif', 40),
  ('times_new_roman', 'Times New Roman', '''Times New Roman'', serif', 50),
  ('trebuchet_ms', 'Trebuchet MS', '''Trebuchet MS'', sans-serif', 60),
  ('courier_new', 'Courier New', '''Courier New'', monospace', 70),
  ('system_ui', 'System UI', 'system-ui, sans-serif', 80),
  ('sans_serif', 'Sans Serif', 'sans-serif', 90),
  ('serif', 'Serif', 'serif', 100),
  ('monospace', 'Monospace', 'monospace', 110);

