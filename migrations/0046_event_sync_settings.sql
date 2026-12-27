-- d1-migration: apply-once
-- d1-migration: transaction-required
INSERT INTO sys_app_settings
(setting_key, group_name, portal_name, description, value_type, default_value, is_global)
VALUES ('events.auto_publish', 'Events', 'Auto Publish Events',
'Choose whether newly synchronized events are published automatically or saved as drafts.',
'boolean', 'false', 1) ON CONFLICT(setting_key) DO NOTHING;

ALTER TABLE events ADD COLUMN source TEXT CHECK(source IS NULL OR length(trim(source)) > 0);
ALTER TABLE events ADD COLUMN external_key TEXT CHECK(
  (source IS NULL AND external_key IS NULL)
  OR (source IS NOT NULL AND external_key IS NOT NULL AND length(trim(external_key)) > 0)
);
ALTER TABLE events ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0 CHECK(is_locked IN (0,1));
ALTER TABLE events ADD COLUMN latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90);
ALTER TABLE events ADD COLUMN longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180);
ALTER TABLE events ADD COLUMN distance_miles REAL CHECK(distance_miles IS NULL OR distance_miles >= 0);
ALTER TABLE events ADD COLUMN proximity_tier TEXT CHECK(
  proximity_tier IS NULL OR proximity_tier IN ('On-Property', 'Short Drive', 'Regional Day Trip')
);
ALTER TABLE events ADD COLUMN source_image_url TEXT;
CREATE UNIQUE INDEX idx_events_external_identity ON events(tenant_id,source,external_key)
WHERE source IS NOT NULL AND external_key IS NOT NULL;
CREATE INDEX idx_events_source_image_url ON events(source_image_url) WHERE source_image_url IS NOT NULL;

-- Enforce the tenant's preference at the direct D1 ingestion boundary.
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
