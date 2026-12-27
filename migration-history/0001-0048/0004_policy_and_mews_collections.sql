-- d1-migration: apply-once
-- Shared timeline vocabulary. Keep source option IDs for import provenance.
CREATE TABLE policy_timeline (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL UNIQUE,
 sort_order INTEGER NOT NULL UNIQUE
);
INSERT INTO policy_timeline(id,name,sort_order) VALUES
 ('hours','Hours',10),('days','Days',20),('months','Months',30),('full_commitment','Full Commitment',40);

ALTER TABLE policies ADD COLUMN booking_start_date TEXT;
ALTER TABLE policies ADD COLUMN booking_start_time TEXT;
ALTER TABLE policies ADD COLUMN booking_end_date TEXT;
ALTER TABLE policies ADD COLUMN booking_end_time TEXT;
ALTER TABLE policies ADD COLUMN stay_start_date TEXT;
ALTER TABLE policies ADD COLUMN stay_start_time TEXT;
ALTER TABLE policies ADD COLUMN stay_end_date TEXT;
ALTER TABLE policies ADD COLUMN stay_end_time TEXT;
ALTER TABLE policies ADD COLUMN target_table TEXT;
ALTER TABLE policies ADD COLUMN target_id TEXT;
ALTER TABLE policies ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1));
ALTER TABLE policies ADD COLUMN is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1));
ALTER TABLE policies ADD COLUMN slug_name TEXT GENERATED ALWAYS AS (lower(replace(trim(name),' ','_'))) VIRTUAL;
-- Existing icon_id and type_id remain intact; policy_type exposes the same type.
ALTER TABLE policies ADD COLUMN policy_type TEXT GENERATED ALWAYS AS (type_id) VIRTUAL;
ALTER TABLE policies ADD COLUMN policy_id TEXT REFERENCES policies(id);
ALTER TABLE policies ADD COLUMN display_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE policies ADD COLUMN member_only INTEGER NOT NULL DEFAULT 0 CHECK(member_only IN (0,1));
ALTER TABLE policies ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
ALTER TABLE policies ADD COLUMN override_priority INTEGER NOT NULL DEFAULT 0;
ALTER TABLE policies ADD COLUMN cancellation_penalty_timeline_id TEXT REFERENCES policy_timeline(id);
ALTER TABLE policies ADD COLUMN cancellation_full_forfeit_timeline_id TEXT REFERENCES policy_timeline(id);

-- Preserve IDs, enabled state and existing ordering. Option mappings are from
-- the repository's Webflow cancellation-period metadata fixtures; leave any
-- unrecognized source option NULL rather than guessing its meaning.
UPDATE policies SET enabled=active,sort=sort_order,
 cancellation_penalty_timeline_id=CASE cancellation_penalty_period_source_id
  WHEN '96d9f63af466d3052a7b0ab42fc1132d' THEN 'hours'
  WHEN 'a9907e83d9c4b7a0dd29301f0f99eaeb' THEN 'days' END,
 cancellation_full_forfeit_timeline_id=CASE cancellation_full_forfeit_period_source_id
  WHEN 'a6e5acdee6ebd912a3a5fc622260402d' THEN 'hours'
  WHEN '430cad6b7405352504dbf34e0d49da7c' THEN 'days' END;

-- Keep each original policy ID on its first rate assignment. A policy shared
-- by multiple rates receives additional rows referencing the original policy.
UPDATE policies SET target_table='rates',
 target_id=(SELECT min(r.rate_id) FROM rate_policies r WHERE r.tenant_id=policies.tenant_id AND r.policy_id=policies.id),
 policy_id=id,
 display_order=(SELECT r.display_order FROM rate_policies r WHERE r.tenant_id=policies.tenant_id AND r.policy_id=policies.id
  ORDER BY r.rate_id LIMIT 1)
WHERE EXISTS(SELECT 1 FROM rate_policies r WHERE r.tenant_id=policies.tenant_id AND r.policy_id=policies.id);

INSERT INTO policies(id,tenant_id,type_id,name,short_name,short_description,long_description,image_name,image_path,active,sort_order,created_at,updated_at,
 cancellation_penalty_window,cancellation_penalty_period_source_id,cancellation_full_forfeit_window,cancellation_full_forfeit_period_source_id,
 amenities_features_id,amenities_features_name,icon_id,target_table,target_id,enabled,is_global,policy_id,display_order,member_only,sort,override_priority,
 cancellation_penalty_timeline_id,cancellation_full_forfeit_timeline_id)
SELECT 'rate-policy:'||hex(p.id)||':'||hex(r.rate_id),p.tenant_id,p.type_id,p.name,p.short_name,p.short_description,p.long_description,p.image_name,p.image_path,p.active,p.sort_order,p.created_at,p.updated_at,
 p.cancellation_penalty_window,p.cancellation_penalty_period_source_id,p.cancellation_full_forfeit_window,p.cancellation_full_forfeit_period_source_id,
 p.amenities_features_id,p.amenities_features_name,p.icon_id,'rates',r.rate_id,p.enabled,0,p.id,r.display_order,p.member_only,p.sort,p.override_priority,
 p.cancellation_penalty_timeline_id,p.cancellation_full_forfeit_timeline_id
FROM rate_policies r JOIN policies p ON p.tenant_id=r.tenant_id AND p.id=r.policy_id
WHERE r.rate_id<>p.target_id;
-- Before removing the legacy table, enforce a one-for-one migration.
INSERT INTO amenity_registry_assertions(valid)
SELECT NOT EXISTS(SELECT 1 FROM rate_policies r WHERE NOT EXISTS(
 SELECT 1 FROM policies p WHERE p.tenant_id=r.tenant_id AND p.policy_id=r.policy_id
 AND p.target_table='rates' AND p.target_id=r.rate_id AND p.display_order=r.display_order));
DELETE FROM amenity_registry_assertions;
DROP TABLE rate_policies;

CREATE INDEX idx_policies_target ON policies(tenant_id,target_table,target_id,enabled,override_priority DESC,display_order,sort);
CREATE INDEX idx_policies_slug ON policies(tenant_id,slug_name);
CREATE UNIQUE INDEX idx_policies_rate_assignment ON policies(tenant_id,policy_id,target_id) WHERE target_table='rates' AND policy_id IS NOT NULL;

CREATE TRIGGER policies_scope_insert BEFORE INSERT ON policies
WHEN (NEW.target_table IS NULL)<>(NEW.target_id IS NULL)
 OR (NEW.is_global=1 AND NEW.target_table IS NOT NULL)
 OR (NEW.target_table IS NOT NULL AND NEW.target_table NOT IN ('rates','room_types','locations'))
 OR (NEW.target_table='rates' AND (NEW.type_id<>'rate' OR NOT EXISTS(SELECT 1 FROM rates r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.target_id)))
 OR (NEW.target_table='room_types' AND (NEW.type_id<>'room_type' OR NOT EXISTS(SELECT 1 FROM room_types r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.target_id)))
 OR (NEW.target_table='locations' AND (NEW.type_id<>'property' OR NOT EXISTS(SELECT 1 FROM locations l WHERE l.tenant_id=NEW.tenant_id AND l.id=NEW.target_id)))
 OR (NEW.policy_id IS NOT NULL AND NEW.policy_id<>NEW.id AND NOT EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.type_id=NEW.type_id AND p.id=NEW.policy_id))
BEGIN SELECT RAISE(ABORT,'invalid_policy_scope_or_reference'); END;

CREATE TRIGGER policies_scope_update BEFORE UPDATE ON policies
WHEN (NEW.target_table IS NULL)<>(NEW.target_id IS NULL)
 OR (NEW.is_global=1 AND NEW.target_table IS NOT NULL)
 OR (NEW.target_table IS NOT NULL AND NEW.target_table NOT IN ('rates','room_types','locations'))
 OR (NEW.target_table='rates' AND (NEW.type_id<>'rate' OR NOT EXISTS(SELECT 1 FROM rates r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.target_id)))
 OR (NEW.target_table='room_types' AND (NEW.type_id<>'room_type' OR NOT EXISTS(SELECT 1 FROM room_types r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.target_id)))
 OR (NEW.target_table='locations' AND (NEW.type_id<>'property' OR NOT EXISTS(SELECT 1 FROM locations l WHERE l.tenant_id=NEW.tenant_id AND l.id=NEW.target_id)))
 OR (NEW.policy_id IS NOT NULL AND NEW.policy_id<>NEW.id AND NOT EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.type_id=NEW.type_id AND p.id=NEW.policy_id))
BEGIN SELECT RAISE(ABORT,'invalid_policy_scope_or_reference'); END;

CREATE TRIGGER rates_policy_target_delete BEFORE DELETE ON rates
WHEN EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.target_table='rates' AND p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_target_in_use'); END;

CREATE TRIGGER rates_policy_target_identity_update BEFORE UPDATE OF id,tenant_id ON rates
WHEN (NEW.id<>OLD.id OR NEW.tenant_id<>OLD.tenant_id) AND EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.target_table='rates' AND p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_target_in_use'); END;

CREATE TRIGGER room_types_policy_target_delete BEFORE DELETE ON room_types
WHEN EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.target_table='room_types' AND p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_target_in_use'); END;

CREATE TRIGGER room_types_policy_target_identity_update BEFORE UPDATE OF id,tenant_id ON room_types
WHEN (NEW.id<>OLD.id OR NEW.tenant_id<>OLD.tenant_id) AND EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.target_table='room_types' AND p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_target_in_use'); END;

CREATE TRIGGER locations_policy_target_delete BEFORE DELETE ON locations
WHEN EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.target_table='locations' AND p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_target_in_use'); END;

CREATE TRIGGER locations_policy_target_identity_update BEFORE UPDATE OF id,tenant_id ON locations
WHEN (NEW.id<>OLD.id OR NEW.tenant_id<>OLD.tenant_id) AND EXISTS(SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.target_table='locations' AND p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'policy_target_in_use'); END;

-- Expand the old hard-coded Mews mapping type CHECK into a referenced lookup.
CREATE TABLE mews_data_collection (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL UNIQUE,
 sort_order INTEGER NOT NULL UNIQUE
);
INSERT INTO mews_data_collection(id,name,sort_order) VALUES
 ('rate','Rate',10),('room_type','Room Type',20),('space','Space',30),
 ('extra','Extra',40),('policy','Policy',50),('amenity','Amenity',60),
 ('feature','Feature',70),('location','Location',80),('outlet','Outlet',90),
 ('availability_block','Availability Block',100),('company_contract','Company Contract',110),('voucher','Voucher',120);

CREATE TABLE mews_mappings_next (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 location_id TEXT NOT NULL,
 type TEXT NOT NULL REFERENCES mews_data_collection(id),
 mews_id TEXT NOT NULL CHECK(length(trim(mews_id))>0),
 mews_name TEXT NOT NULL CHECK(length(trim(mews_name))>0),
 internal_id TEXT NOT NULL CHECK(length(trim(internal_id))>0),
 internal_name TEXT NOT NULL CHECK(length(trim(internal_name))>0),
 mapping_status TEXT NOT NULL DEFAULT 'mapped' CHECK(mapping_status IN ('mapped','stale')),
 last_synced_at TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(tenant_id,location_id,type,mews_id),
 FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
INSERT INTO mews_mappings_next(id,tenant_id,location_id,type,mews_id,mews_name,internal_id,internal_name,mapping_status,last_synced_at,created_at,updated_at)
SELECT id,tenant_id,location_id,type,mews_id,mews_name,internal_id,internal_name,mapping_status,last_synced_at,created_at,updated_at FROM mews_mappings;
DROP TABLE mews_mappings;
ALTER TABLE mews_mappings_next RENAME TO mews_mappings;
CREATE INDEX idx_mews_mappings_internal ON mews_mappings(tenant_id,location_id,type,internal_id);
CREATE INDEX idx_mews_mappings_lookup ON mews_mappings(tenant_id,location_id,type,mapping_status);

ALTER TABLE rates ADD COLUMN promo_code TEXT;
ALTER TABLE rates ADD COLUMN rate_access_code TEXT;

-- Tenant-wide flag. Do not enable member-only behavior automatically.
CREATE TRIGGER member_rates_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.member_rates' AND
 (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'member_rates_global_boolean_required'); END;
CREATE TRIGGER member_rates_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.member_rates' OR NEW.setting_key='booking.member_rates') AND
 (NEW.setting_key<>'booking.member_rates' OR NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
 OR json_type(NEW.default_value) NOT IN ('true','false')
 OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'member_rates_global_boolean_required'); END;

INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
SELECT 'member-rates:'||id,id,'booking.member_rates','Rates','Member Rates','Enable member rate products for all locations.','boolean','false',NULL,1,1
FROM tenants;
CREATE TRIGGER tenant_member_rates_default AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES('member-rates:'||NEW.id,NEW.id,'booking.member_rates','Rates','Member Rates','Enable member rate products for all locations.','boolean','false',NULL,1,1);
END;
