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
  PRIMARY KEY(tenant_id, rate_id),
  FOREIGN KEY(tenant_id, rate_id) REFERENCES rates(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, theme_id) REFERENCES ref_themes(tenant_id, code),
  FOREIGN KEY(desktop_overlay_position_code) REFERENCES sys_overlay_positions(code),
  FOREIGN KEY(mobile_overlay_position_code) REFERENCES sys_overlay_positions(code),
  CHECK(is_default_theme=0 OR theme_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_cards_default_theme ON rate_cards(tenant_id) WHERE is_default_theme=1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_cards_default_card ON rate_cards(tenant_id) WHERE default_card=1;
CREATE INDEX IF NOT EXISTS idx_rate_cards_theme ON rate_cards(tenant_id, theme_id);

CREATE VIEW IF NOT EXISTS configurable_rate_cards AS
 SELECT c.*, r.location_id,
        COALESCE(c.theme_id, fallback.theme_id) AS effective_theme_id
 FROM rate_cards c
 JOIN rates r ON r.tenant_id=c.tenant_id AND r.id=c.rate_id
 JOIN app_settings s ON s.tenant_id=c.tenant_id
    AND s.setting_key='booking.configurable_rate_cards'
    AND s.enabled=1 AND s.is_global=1 AND s.value_type='boolean'
    AND json_extract(COALESCE(s.value, s.default_value),'$') IN (1, true, 'true')
 LEFT JOIN rate_cards fallback ON fallback.tenant_id=c.tenant_id AND fallback.is_default_theme=1;

-- Backfill from rate_card_configuration if existing rates match
INSERT OR IGNORE INTO rate_cards (
  tenant_id, rate_id, theme_id, default_card,
  desktop_overlay_position_code, mobile_overlay_position_code,
  eyebrow, headline, description, cta_label
)
SELECT
  rcc.tenant_id,
  rcc.rate_id,
  CASE WHEN EXISTS (SELECT 1 FROM ref_themes rt WHERE rt.tenant_id = rcc.tenant_id AND rt.code = rcc.theme_id)
       THEN rcc.theme_id ELSE NULL END,
  rcc.default_card,
  COALESCE(lower(rcc.desktop_overlay_position), 'normal'),
  COALESCE(lower(rcc.mobile_overlay_position), 'normal'),
  r.eyebrow,
  r.headline,
  r.description,
  r.cta_label
FROM rate_card_configuration rcc
JOIN rates r ON r.tenant_id = rcc.tenant_id AND r.id = rcc.rate_id;
