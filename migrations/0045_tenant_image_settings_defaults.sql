-- Register neutral platform image defaults and provision missing tenant settings.
-- Existing values (including Urban Cowboy's Squarespace preference) remain untouched.
INSERT INTO sys_app_settings (setting_key, group_name, portal_name, value_type, default_value, is_global)
VALUES
  ('images.storage_provider', 'images', 'Image storage provider', 'string', '"none"', 1),
  ('images.provider', 'images', 'Image delivery provider', 'string', '"none"', 1),
  ('images.quality', 'images', 'Image quality', 'number', '80', 1),
  ('images.widths', 'images', 'Responsive image widths', 'json', '[300,500,750,1000,1500]', 1),
  ('images.cloudinary_cloud_name', 'images', 'Cloudinary cloud name', 'string', '""', 1)
ON CONFLICT(setting_key) DO NOTHING;

INSERT INTO app_settings (id, tenant_id, setting_key, group_name, portal_name, value_type, default_value, value, enabled, is_global)
SELECT lower(hex(randomblob(16))), t.id, s.setting_key, s.group_name, s.portal_name, s.value_type,
       s.default_value, s.default_value, 1, 1
FROM tenants t CROSS JOIN sys_app_settings s
WHERE s.setting_key IN ('images.storage_provider', 'images.provider', 'images.quality',
                        'images.widths', 'images.cloudinary_cloud_name')
ON CONFLICT(tenant_id, setting_key) DO NOTHING;

CREATE TRIGGER IF NOT EXISTS trg_tenant_image_settings_defaults AFTER INSERT ON tenants
BEGIN
  INSERT INTO app_settings (id, tenant_id, setting_key, group_name, portal_name, value_type, default_value, value, enabled, is_global)
  SELECT lower(hex(randomblob(16))), NEW.id, s.setting_key, s.group_name, s.portal_name, s.value_type,
         s.default_value, s.default_value, 1, 1
  FROM sys_app_settings s
  WHERE s.setting_key IN ('images.storage_provider', 'images.provider', 'images.quality',
                          'images.widths', 'images.cloudinary_cloud_name')
  ON CONFLICT(tenant_id, setting_key) DO NOTHING;
END;
