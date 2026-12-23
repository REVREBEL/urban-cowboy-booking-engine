-- Neutral platform defaults; Squarespace is an Urban Cowboy tenant preference.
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
FROM tenants t CROSS JOIN settings s WHERE 1
ON CONFLICT(tenant_id,setting_key) DO NOTHING;
