-- d1-migration: apply-once
-- Consolidate rate feature switches and existing per-rate geography rules.
-- The old mode is a per-rate rule, not a Boolean. Preserve its value and
-- selected regions before retiring the two legacy geography tables.
INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
SELECT 'configurable-rate-cards:'||t.id,t.id,'booking.configurable_rate_cards','Rates',
 'Configurable Rate Cards','Enable configurable rate cards.','boolean','false',
 CASE g.configurable_rate_cards WHEN 1 THEN 'true' WHEN 0 THEN 'false' ELSE NULL END,1,1
FROM tenants t LEFT JOIN rate_card_global_settings g ON g.tenant_id=t.id;

INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
SELECT 'rate-geo-targeting:'||t.id,t.id,'booking.rate_geo_targeting','Rates',
 'Rate Geo Targeting','Enable geographic targeting for rate products.','boolean','false',
 CASE WHEN EXISTS(SELECT 1 FROM rate_card_geographic_settings g WHERE g.tenant_id=t.id AND g.mode<>'none') THEN 'true' ELSE NULL END,1,1
FROM tenants t;

INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global,target_table,target_id)
SELECT 'rate-geo-rule:'||g.tenant_id||':'||g.rate_id,g.tenant_id,
 'booking.rate_geo_targeting.rate.'||g.rate_id,'Rates','Rate Geographic Rule',
 'Geographic eligibility for this rate product.','json','{"mode":"none","regions":[]}',
 json_object('mode',g.mode,'regions',json((SELECT json_group_array(region) FROM
   (SELECT e.region FROM rate_card_eligible_regions e WHERE e.tenant_id=g.tenant_id AND e.rate_id=g.rate_id ORDER BY e.region)))),
 1,1,'rates',g.rate_id
FROM rate_card_geographic_settings g;

-- Replace the old assignment table with a tenant-scoped target catalog.
-- Existing selections, if present, are already retained in the JSON rules.
DROP TABLE rate_card_eligible_regions;
DROP TABLE rate_card_geographic_settings;
DROP TABLE rate_card_global_settings;

CREATE TABLE rate_geo_targets (
 tenant_id TEXT NOT NULL,
 slug_name TEXT NOT NULL CHECK(length(slug_name)>0 AND slug_name=lower(slug_name) AND slug_name NOT GLOB '*[^a-z0-9_]*'),
 geo_group TEXT NOT NULL CHECK(geo_group IN ('Region','Mega Region','Worldwide')),
 is_domestic INTEGER NOT NULL CHECK(is_domestic IN (0,1)),
 is_north_america INTEGER NOT NULL CHECK(is_north_america IN (0,1)),
 is_international INTEGER NOT NULL CHECK(is_international IN (0,1)),
 app_setting_id TEXT NOT NULL,
 portal_name TEXT NOT NULL CHECK(length(trim(portal_name))>0),
 PRIMARY KEY(tenant_id,slug_name),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id),
 FOREIGN KEY(tenant_id,app_setting_id) REFERENCES app_settings(tenant_id,id)
);
CREATE INDEX idx_rate_geo_targets_setting ON rate_geo_targets(tenant_id,app_setting_id);

WITH target(slug_name,geo_group,is_domestic,is_north_america,is_international,portal_name) AS (VALUES
 ('all','Worldwide',1,1,1,'All'),
 ('north_america','Mega Region',0,1,1,'North America'),
 ('international','Mega Region',0,1,1,'International'),
 ('canada','Region',0,1,1,'Canada'),
 ('united_states','Region',1,1,0,'United States'),
 ('mexico','Region',0,1,1,'Mexico'),
 ('europe','Region',0,0,1,'Europe'),
 ('asia','Region',0,0,1,'Asia')
)
INSERT INTO rate_geo_targets(tenant_id,slug_name,geo_group,is_domestic,is_north_america,is_international,app_setting_id,portal_name)
SELECT s.tenant_id,t.slug_name,t.geo_group,t.is_domestic,t.is_north_america,t.is_international,s.id,t.portal_name
FROM app_settings s CROSS JOIN target t WHERE s.setting_key='booking.rate_geo_targeting';

-- The global switches cannot be converted to a property-scoped or non-Boolean setting.
CREATE TRIGGER rate_geo_global_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards')
 AND (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER rate_geo_global_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards')
 OR NEW.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards'))
 AND ((OLD.setting_key IN ('booking.rate_geo_targeting','booking.configurable_rate_cards') AND NEW.setting_key<>OLD.setting_key)
 OR NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER rate_geo_target_setting_insert BEFORE INSERT ON rate_geo_targets
WHEN NOT EXISTS(SELECT 1 FROM app_settings s WHERE s.tenant_id=NEW.tenant_id AND s.id=NEW.app_setting_id AND s.setting_key='booking.rate_geo_targeting')
BEGIN SELECT RAISE(ABORT,'rate_geo_target_setting_required'); END;

CREATE TRIGGER rate_geo_target_setting_update BEFORE UPDATE OF tenant_id,app_setting_id ON rate_geo_targets
WHEN NOT EXISTS(SELECT 1 FROM app_settings s WHERE s.tenant_id=NEW.tenant_id AND s.id=NEW.app_setting_id AND s.setting_key='booking.rate_geo_targeting')
BEGIN SELECT RAISE(ABORT,'rate_geo_target_setting_required'); END;

CREATE TRIGGER tenant_rate_geo_defaults AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES ('configurable-rate-cards:'||NEW.id,NEW.id,'booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',NULL,1,1),
 ('rate-geo-targeting:'||NEW.id,NEW.id,'booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products.','boolean','false',NULL,1,1);
 INSERT INTO rate_geo_targets(tenant_id,slug_name,geo_group,is_domestic,is_north_america,is_international,app_setting_id,portal_name) VALUES
 (NEW.id,'all','Worldwide',1,1,1,'rate-geo-targeting:'||NEW.id,'All'),
 (NEW.id,'north_america','Mega Region',0,1,1,'rate-geo-targeting:'||NEW.id,'North America'),
 (NEW.id,'international','Mega Region',0,1,1,'rate-geo-targeting:'||NEW.id,'International'),
 (NEW.id,'canada','Region',0,1,1,'rate-geo-targeting:'||NEW.id,'Canada'),
 (NEW.id,'united_states','Region',1,1,0,'rate-geo-targeting:'||NEW.id,'United States'),
 (NEW.id,'mexico','Region',0,1,1,'rate-geo-targeting:'||NEW.id,'Mexico'),
 (NEW.id,'europe','Region',0,0,1,'rate-geo-targeting:'||NEW.id,'Europe'),
 (NEW.id,'asia','Region',0,0,1,'rate-geo-targeting:'||NEW.id,'Asia');
END;
