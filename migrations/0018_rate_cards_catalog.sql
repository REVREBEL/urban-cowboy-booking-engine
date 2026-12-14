-- d1-migration: apply-once
-- COW-155: Reusable Rate Cards Merchandising Catalog and Pricing Overlay Vocabulary per DB-07

CREATE TABLE IF NOT EXISTS sys_overlay_positions (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO sys_overlay_positions (code, name, sort_order) VALUES
  ('low', 'Low', 10),
  ('normal', 'Normal', 20),
  ('high', 'High', 30);

CREATE TABLE IF NOT EXISTS rate_cards (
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

CREATE TABLE IF NOT EXISTS rate_card_assignments (
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, rate_id),
  FOREIGN KEY(tenant_id, rate_id) REFERENCES rates(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, card_id) REFERENCES rate_cards(tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_cards_default_theme ON rate_cards(tenant_id) WHERE is_default_theme=1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_cards_default_card ON rate_cards(tenant_id) WHERE default_card=1;
CREATE INDEX IF NOT EXISTS idx_rate_cards_theme ON rate_cards(tenant_id, theme_id);
CREATE INDEX IF NOT EXISTS idx_rate_card_assignments_card ON rate_card_assignments(tenant_id, card_id);

CREATE VIEW IF NOT EXISTS configurable_rate_cards AS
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

-- Backfill from rate_card_configuration if existing rates match
INSERT OR IGNORE INTO rate_cards (
  tenant_id, id, name, theme_id, default_card,
  desktop_overlay_position_code, mobile_overlay_position_code,
  eyebrow, headline, description, cta_label
)
SELECT
  rcc.tenant_id,
  rcc.rate_id,
  COALESCE(r.name, rcc.rate_id),
  CASE WHEN EXISTS (SELECT 1 FROM ref_themes rt WHERE rt.tenant_id = rcc.tenant_id AND rt.code = rcc.theme_id)
       THEN rcc.theme_id ELSE NULL END,
  CASE WHEN rcc.default_card = 1 AND ROW_NUMBER() OVER (
    PARTITION BY rcc.tenant_id
    ORDER BY CASE WHEN rcc.default_card = 1 THEN 0 ELSE 1 END, rcc.rowid ASC
  ) = 1 THEN 1 ELSE 0 END,
  CASE WHEN lower(rcc.desktop_overlay_position) IN ('low', 'normal', 'high')
       THEN lower(rcc.desktop_overlay_position) ELSE 'normal' END,
  CASE WHEN lower(rcc.mobile_overlay_position) IN ('low', 'normal', 'high')
       THEN lower(rcc.mobile_overlay_position) ELSE 'normal' END,
  r.eyebrow,
  r.headline,
  r.description,
  r.cta_label
FROM rate_card_configuration rcc
LEFT JOIN rates r ON r.tenant_id = rcc.tenant_id AND r.id = rcc.rate_id;

INSERT OR IGNORE INTO rate_card_assignments (tenant_id, rate_id, card_id)
SELECT rcc.tenant_id, rcc.rate_id, rcc.rate_id
FROM rate_card_configuration rcc
JOIN rates r ON r.tenant_id = rcc.tenant_id AND r.id = rcc.rate_id
JOIN rate_cards rc ON rc.tenant_id = rcc.tenant_id AND rc.id = rcc.rate_id;
