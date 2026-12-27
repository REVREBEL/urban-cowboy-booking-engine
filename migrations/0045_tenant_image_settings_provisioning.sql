-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-207: provision the five tenant-global image settings for every tenant.
--
-- 0036 seeded the tenants that existed when it ran. Tenants created later had
-- no rows at all, so the upload endpoint failed closed with
-- `storage_provider_none` and the settings surface had nothing to edit. This
-- mirrors the other tenant-default triggers (rate geo targets, member rates):
-- a new tenant gets neutral platform defaults (storage and delivery "none",
-- quality 80, standard widths, empty Cloudinary cloud name). Squarespace is an
-- Urban Cowboy tenant preference (same special case as 0036), not an implicit
-- default, so a tenant that slug is 'urban-cowboy' gets "squarespace" for
-- images.storage_provider and images.provider.

CREATE TRIGGER IF NOT EXISTS tenant_image_settings_defaults AFTER INSERT ON tenants
BEGIN
  INSERT INTO app_settings (id,tenant_id,setting_key,group_name,portal_name,value_type,default_value,value,enabled,is_global)
  VALUES
    (lower(hex(randomblob(16))),NEW.id,'images.storage_provider','images','Image storage provider','string','"none"', CASE WHEN NEW.slug='urban-cowboy' THEN '"squarespace"' ELSE '"none"' END,1,1),
    (lower(hex(randomblob(16))),NEW.id,'images.provider','images','Image delivery provider','string','"none"', CASE WHEN NEW.slug='urban-cowboy' THEN '"squarespace"' ELSE '"none"' END,1,1),
    (lower(hex(randomblob(16))),NEW.id,'images.quality','images','Image quality','number','80','80',1,1),
    (lower(hex(randomblob(16))),NEW.id,'images.widths','images','Responsive image widths','json','[300,500,750,1000,1500]','[300,500,750,1000,1500]',1,1),
    (lower(hex(randomblob(16))),NEW.id,'images.cloudinary_cloud_name','images','Cloudinary cloud name','string','""','""',1,1);
END;

-- Forward-only backfill for tenants created after 0036 that are missing rows.
-- Only missing (tenant_id, setting_key) pairs are inserted: existing overrides
-- (e.g. Urban Cowboy's "squarespace") are never modified.
WITH settings(setting_key, portal_name, value_type, default_value) AS (
  VALUES ('images.storage_provider','Image storage provider','string','"none"'),
         ('images.provider','Image delivery provider','string','"none"'),
         ('images.quality','Image quality','number','80'),
         ('images.widths','Responsive image widths','json','[300,500,750,1000,1500]'),
         ('images.cloudinary_cloud_name','Cloudinary cloud name','string','""')
)
INSERT INTO app_settings (id,tenant_id,setting_key,group_name,portal_name,value_type,default_value,value,enabled,is_global)
SELECT lower(hex(randomblob(16))),t.id,s.setting_key,'images',s.portal_name,s.value_type,s.default_value,
  CASE WHEN t.slug='urban-cowboy' AND s.setting_key IN ('images.storage_provider','images.provider') THEN '"squarespace"' ELSE s.default_value END,1,1
FROM tenants t CROSS JOIN settings s
WHERE NOT EXISTS (
  SELECT 1 FROM app_settings a WHERE a.tenant_id = t.id AND a.setting_key = s.setting_key
);
