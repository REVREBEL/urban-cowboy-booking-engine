-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-157: policy definitions, availability and assignments; rate geo targeting.
--
-- Splits the deployed `policies` table (definition + assignment fields mixed by
-- 0004) into the approved M4 shape:
--   * policies                    reusable typed definitions
--   * policy_assignments          one target level per assignment (global,
--                                 property, room type or rate) with windows,
--                                 order and priority
--   * policy_availability_locations definition availability per property
--   * sys_policy_types            global type vocabulary
--   * sys_time_units              cancellation threshold units
--
-- Rate geo targeting moves from the per-rate JSON app_settings rows created by
-- 0003 into rate-scoped `ref_geo_rules` / `ref_geo_rule_regions` rows keyed by
-- the global `sys_geo_regions` vocabulary. Every legacy mode/region selection
-- is preserved exactly; the migration aborts instead of guessing when a source
-- row cannot be represented.
--
-- The rebuild never leaves a statement with a dangling foreign key, so it also
-- applies on a connection without deferred FK enforcement. Legacy identities
-- stay in `policy_source_lineage`, `policy_assignment_lineage` and
-- `rate_geo_rule_lineage` for reconciliation and rollback.

-- ---------------------------------------------------------------------------
-- 1. Preserve editorial links across the policies rebuild.
-- ---------------------------------------------------------------------------
-- SQLite validates every trigger when DDL touches the schema, so triggers on
-- other tables that read editorial_entity_links must be parked first. Triggers
-- ON editorial_entity_links drop with the table; park only the other-table
-- triggers that reference it (0011 + COW-150 0014-0016), then recreate every
-- trigger verbatim after the rebuild (section 8).
DROP TRIGGER IF EXISTS trg_content_item_location_scope_update;
DROP TRIGGER IF EXISTS trg_building_location_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_content_item_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_building_scope_update;
DROP TRIGGER IF EXISTS trg_cow150_content_item_kind_update;
DROP TRIGGER IF EXISTS trg_cow150_content_item_owner_required_insert;
DROP TRIGGER IF EXISTS trg_cow150_content_item_owner_required_publish;
CREATE TABLE _cow157_editorial_links AS SELECT * FROM editorial_entity_links;
DROP TABLE editorial_entity_links;

-- ---------------------------------------------------------------------------
-- 2. Global lookups (codes and seeds from seeds/reference-data-manifest.json).
-- ---------------------------------------------------------------------------
CREATE TABLE sys_policy_types (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
INSERT INTO sys_policy_types(code,name,description,sort_order,active) VALUES
  ('property','Property',NULL,10,1),
  ('room_type','Room Type',NULL,20,1),
  ('rate','Rate',NULL,30,1);

CREATE TABLE sys_time_units (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE
);
INSERT INTO sys_time_units(code,name,sort_order) VALUES ('hours','Hours',10),('days','Days',20);

CREATE TABLE sys_geo_regions (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);
INSERT INTO sys_geo_regions(code,name,sort_order) VALUES
  ('europe','Europe',10),
  ('asia','Asia',20),
  ('mexico','Mexico',30),
  ('canada','Canada',40),
  ('united_states','United States',50);

-- 0004 created a four-value timeline vocabulary. Hours/Days are the M4 units;
-- any other unit still referenced by a policy is preserved rather than dropped.
INSERT OR IGNORE INTO sys_time_units(code,name,sort_order)
SELECT t.id,t.name,t.sort_order FROM policy_timeline t
WHERE t.id IN ('hours','days')
   OR EXISTS (SELECT 1 FROM policies p
              WHERE p.cancellation_penalty_timeline_id=t.id
                 OR p.cancellation_full_forfeit_timeline_id=t.id);

-- ---------------------------------------------------------------------------
-- 3. Build the assignment set from every legacy source before the rebuild.
-- ---------------------------------------------------------------------------
CREATE TABLE policy_source_lineage (
  policy_id TEXT NOT NULL,
  source_policy_id TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK(source_kind IN ('definition','assignment_copy')),
  amenities_features_id TEXT,
  amenities_features_name TEXT,
  cancellation_penalty_period_source_id TEXT,
  cancellation_full_forfeit_period_source_id TEXT,
  legacy_target_table TEXT,
  legacy_target_id TEXT,
  PRIMARY KEY(source_policy_id)
);

INSERT INTO policy_source_lineage
  (policy_id,source_policy_id,source_kind,amenities_features_id,amenities_features_name,
   cancellation_penalty_period_source_id,cancellation_full_forfeit_period_source_id,
   legacy_target_table,legacy_target_id)
SELECT COALESCE(p.policy_id,p.id),p.id,
  CASE WHEN p.policy_id IS NULL OR p.policy_id=p.id THEN 'definition' ELSE 'assignment_copy' END,
  p.amenities_features_id,p.amenities_features_name,
  p.cancellation_penalty_period_source_id,p.cancellation_full_forfeit_period_source_id,
  p.target_table,p.target_id
FROM policies p;

CREATE TABLE _cow157_assignment_sources (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  definition_id TEXT NOT NULL,
  policy_type_id TEXT NOT NULL,
  location_id TEXT,
  room_type_id TEXT,
  rate_id TEXT,
  is_global INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  member_only INTEGER NOT NULL,
  display_order INTEGER NOT NULL,
  override_priority INTEGER NOT NULL,
  booking_start_date TEXT, booking_start_time TEXT,
  booking_end_date TEXT, booking_end_time TEXT,
  stay_start_date TEXT, stay_start_time TEXT,
  stay_end_date TEXT, stay_end_time TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  source TEXT NOT NULL
);

-- 3a. Assignment fields that 0004 left on policies (including rate copies).
INSERT INTO _cow157_assignment_sources
SELECT 'policies:'||p.id,p.tenant_id,COALESCE(p.policy_id,p.id),p.type_id,
  CASE p.target_table WHEN 'locations' THEN p.target_id END,
  CASE p.target_table WHEN 'room_types' THEN p.target_id END,
  CASE p.target_table WHEN 'rates' THEN p.target_id END,
  p.is_global,p.enabled,p.member_only,p.display_order,p.override_priority,
  p.booking_start_date,p.booking_start_time,p.booking_end_date,p.booking_end_time,
  p.stay_start_date,p.stay_start_time,p.stay_end_date,p.stay_end_time,
  p.created_at,COALESCE(p.updated_at,p.created_at),
  'policies'
FROM policies p
WHERE p.target_table IS NOT NULL OR p.is_global=1;

-- 3b. Legacy property assignments.
INSERT INTO _cow157_assignment_sources
SELECT 'location_policies:'||hex(lp.location_id)||':'||hex(lp.policy_id),
  lp.tenant_id,lp.policy_id,p.type_id,lp.location_id,NULL,NULL,
  0,1,0,lp.display_order,0,
  NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,
  datetime('now'),datetime('now'),'location_policies'
FROM location_policies lp
JOIN policies p ON p.tenant_id=lp.tenant_id AND p.id=lp.policy_id;

-- 3c. Legacy room-type assignments.
INSERT INTO _cow157_assignment_sources
SELECT 'room_type_policies:'||hex(rp.room_type_id)||':'||hex(rp.policy_id),
  rp.tenant_id,rp.policy_id,p.type_id,NULL,rp.room_type_id,NULL,
  0,1,0,rp.display_order,0,
  NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,
  datetime('now'),datetime('now'),'room_type_policies'
FROM room_type_policies rp
JOIN policies p ON p.tenant_id=rp.tenant_id AND p.id=rp.policy_id;

-- 3d. Every source must point at a real definition of the declared type, and
-- the legacy junction type must agree with that definition.
CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM _cow157_assignment_sources a
  LEFT JOIN policies p ON p.tenant_id=a.tenant_id AND p.id=a.definition_id
  WHERE p.id IS NULL OR p.type_id<>a.policy_type_id
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM location_policies lp
  JOIN policies p ON p.tenant_id=lp.tenant_id AND p.id=lp.policy_id
  WHERE p.type_id<>'property'
) OR EXISTS (
  SELECT 1 FROM room_type_policies rp
  JOIN policies p ON p.tenant_id=rp.tenant_id AND p.id=rp.policy_id
  WHERE p.type_id<>'room_type'
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

-- 3e. The same definition/target pair must not arrive twice with different
-- semantics. Order and priority are part of the semantics: an ambiguous source
-- merge aborts instead of silently choosing one row.
CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1
  FROM _cow157_assignment_sources a
  JOIN _cow157_assignment_sources b
    ON a.tenant_id=b.tenant_id AND a.definition_id=b.definition_id
   AND a.is_global=b.is_global
   AND COALESCE(a.location_id,'')=COALESCE(b.location_id,'')
   AND COALESCE(a.room_type_id,'')=COALESCE(b.room_type_id,'')
   AND COALESCE(a.rate_id,'')=COALESCE(b.rate_id,'')
   AND a.id<b.id
  WHERE a.enabled IS NOT b.enabled
     OR a.member_only IS NOT b.member_only
     OR a.display_order IS NOT b.display_order
     OR a.override_priority IS NOT b.override_priority
     OR a.booking_start_date IS NOT b.booking_start_date
     OR a.booking_start_time IS NOT b.booking_start_time
     OR a.booking_end_date IS NOT b.booking_end_date
     OR a.booking_end_time IS NOT b.booking_end_time
     OR a.stay_start_date IS NOT b.stay_start_date
     OR a.stay_start_time IS NOT b.stay_start_time
     OR a.stay_end_date IS NOT b.stay_end_date
     OR a.stay_end_time IS NOT b.stay_end_time
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

-- One assignment per definition/target. The deterministic id is the target key
-- so every source row maps to the same assignment in the lineage table.
CREATE TABLE _cow157_assignments_final AS
SELECT
  'pa:'||hex(a.tenant_id||'|'||a.definition_id||'|'||a.is_global||'|'||
    COALESCE(a.location_id,'')||'|'||COALESCE(a.room_type_id,'')||'|'||COALESCE(a.rate_id,'')) AS id,
  a.tenant_id,a.definition_id AS policy_id,a.policy_type_id,
  a.location_id,a.room_type_id,a.rate_id,a.is_global,a.enabled,a.member_only,
  a.display_order,a.override_priority,
  a.booking_start_date,a.booking_start_time,a.booking_end_date,a.booking_end_time,
  a.stay_start_date,a.stay_start_time,a.stay_end_date,a.stay_end_time,
  a.created_at,a.updated_at
FROM (
  SELECT s.*,
    ROW_NUMBER() OVER (
      PARTITION BY s.tenant_id,s.definition_id,s.is_global,
        COALESCE(s.location_id,''),COALESCE(s.room_type_id,''),COALESCE(s.rate_id,'')
      ORDER BY CASE s.source WHEN 'policies' THEN 0 ELSE 1 END,s.display_order,s.id
    ) AS rn
  FROM _cow157_assignment_sources s
) a
WHERE a.rn=1;

CREATE TABLE policy_assignment_lineage (
  assignment_id TEXT NOT NULL,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  definition_id TEXT NOT NULL,
  PRIMARY KEY(source,source_id)
);
INSERT INTO policy_assignment_lineage
SELECT 'pa:'||hex(a.tenant_id||'|'||a.definition_id||'|'||a.is_global||'|'||
    COALESCE(a.location_id,'')||'|'||COALESCE(a.room_type_id,'')||'|'||COALESCE(a.rate_id,'')),
  a.source,a.id,a.definition_id
FROM _cow157_assignment_sources a;

-- ---------------------------------------------------------------------------
-- 4. Rebuild policies as definitions.
-- ---------------------------------------------------------------------------
CREATE TABLE _cow157_policies (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  type_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  full_name TEXT,
  short_name TEXT,
  short_description TEXT,
  long_description TEXT,
  benefit_headline TEXT,
  benefit_body TEXT,
  marketing_headline TEXT,
  marketing_subheadline TEXT,
  image_name TEXT,
  image_path TEXT,
  icon_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  availability_scope TEXT NOT NULL DEFAULT 'unknown'
    CHECK(availability_scope IN ('unknown','tenant','location')),
  cancellation_penalty_window INTEGER
    CHECK(cancellation_penalty_window IS NULL OR cancellation_penalty_window>=0),
  cancellation_penalty_timeline_id TEXT REFERENCES sys_time_units(code),
  cancellation_full_forfeit_window INTEGER
    CHECK(cancellation_full_forfeit_window IS NULL OR cancellation_full_forfeit_window>=0),
  cancellation_full_forfeit_timeline_id TEXT REFERENCES sys_time_units(code),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(tenant_id,id),
  UNIQUE(tenant_id,id,type_id),
  UNIQUE(tenant_id,slug),
  FOREIGN KEY(type_id) REFERENCES sys_policy_types(code),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id)
);

CREATE TABLE _cow157_slugs AS
SELECT id,tenant_id,base,
  ROW_NUMBER() OVER (PARTITION BY tenant_id,base ORDER BY id) AS rn,
  hex(id) AS id_hex
FROM (
  SELECT p.id,p.tenant_id,
    CASE
      WHEN trim(replace(replace(replace(replace(replace(
        lower(COALESCE(p.slug_name,p.name,'')),' ','_'),'-','_'),'.','_'),'/','_'),'''',''))=''
      THEN 'policy'
      ELSE trim(replace(replace(replace(replace(replace(
        lower(COALESCE(p.slug_name,p.name,'')),' ','_'),'-','_'),'.','_'),'/','_'),'''',''),'_')
    END AS base
  FROM policies p
  WHERE p.policy_id IS NULL OR p.policy_id=p.id
);

INSERT INTO _cow157_policies
  (id,tenant_id,type_id,name,slug,full_name,short_name,short_description,long_description,
   benefit_headline,benefit_body,marketing_headline,marketing_subheadline,
   image_name,image_path,icon_id,active,sort_order,availability_scope,
   cancellation_penalty_window,cancellation_penalty_timeline_id,
   cancellation_full_forfeit_window,cancellation_full_forfeit_timeline_id,created_at,updated_at)
SELECT p.id,p.tenant_id,p.type_id,p.name,
  CASE WHEN s.rn=1 THEN s.base ELSE s.base||'_'||s.id_hex END,
  NULL,p.short_name,p.short_description,p.long_description,
  NULL,NULL,NULL,NULL,
  p.image_name,p.image_path,p.icon_id,
  p.active,p.sort_order,'unknown',
  p.cancellation_penalty_window,p.cancellation_penalty_timeline_id,
  p.cancellation_full_forfeit_window,p.cancellation_full_forfeit_timeline_id,
  p.created_at,COALESCE(p.updated_at,p.created_at,datetime('now'))
FROM policies p
JOIN _cow157_slugs s ON s.id=p.id
WHERE p.policy_id IS NULL OR p.policy_id=p.id;

-- A definition that has only assignment copies has no canonical row.
CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM policy_source_lineage l
  WHERE NOT EXISTS (SELECT 1 FROM _cow157_policies p WHERE p.id=l.policy_id)
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

-- Triggers on other tables still name the legacy policy columns.
DROP TRIGGER IF EXISTS rates_policy_target_delete;
DROP TRIGGER IF EXISTS rates_policy_target_identity_update;
DROP TRIGGER IF EXISTS room_types_policy_target_delete;
DROP TRIGGER IF EXISTS room_types_policy_target_identity_update;
DROP TRIGGER IF EXISTS locations_policy_target_delete;
DROP TRIGGER IF EXISTS locations_policy_target_identity_update;
DROP TRIGGER IF EXISTS trg_policy_types_after_tenant;

DROP TABLE location_policies;
DROP TABLE room_type_policies;
DROP TABLE policies;
ALTER TABLE _cow157_policies RENAME TO policies;
DROP TABLE _cow157_slugs;
DROP TABLE _cow157_assignment_sources;

CREATE INDEX idx_policies_type ON policies(tenant_id,type_id,active,sort_order);
CREATE INDEX idx_policies_icon ON policies(tenant_id,icon_id);

-- Icon cache: re-derive policy rows from the surviving definitions.
DELETE FROM icon_links WHERE target_table='policies';
INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
SELECT tenant_id,icon_id,'policies',id FROM policies WHERE icon_id IS NOT NULL;

CREATE TRIGGER policies_icon_link_delete AFTER DELETE ON policies BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
END;
CREATE TRIGGER policies_icon_link_insert AFTER INSERT ON policies BEGIN
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER policies_icon_link_update AFTER UPDATE ON policies BEGIN
 DELETE FROM icon_links WHERE tenant_id=OLD.tenant_id AND target_table='policies' AND target_id=OLD.id;
 INSERT OR IGNORE INTO icon_links(tenant_id,icon_id,target_table,target_id)
 SELECT NEW.tenant_id,NEW.icon_id,'policies',NEW.id WHERE NEW.icon_id IS NOT NULL;
END;
CREATE TRIGGER policies_icon_validate_insert BEFORE INSERT ON policies
WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;
CREATE TRIGGER policies_icon_validate_update BEFORE UPDATE OF icon_id ON policies
WHEN NEW.icon_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM icons WHERE id=NEW.icon_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'invalid_icon_tenant'); END;

-- ---------------------------------------------------------------------------
-- 5. Policy assignments.
-- ---------------------------------------------------------------------------
CREATE TABLE policy_assignments (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  policy_type_id TEXT NOT NULL,
  location_id TEXT,
  room_type_id TEXT,
  rate_id TEXT,
  is_global INTEGER NOT NULL DEFAULT 0 CHECK(is_global IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  member_only INTEGER NOT NULL DEFAULT 0 CHECK(member_only IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  override_priority INTEGER NOT NULL DEFAULT 0,
  booking_start_date TEXT, booking_start_time TEXT,
  booking_end_date TEXT, booking_end_time TEXT,
  stay_start_date TEXT, stay_start_time TEXT,
  stay_end_date TEXT, stay_end_time TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  FOREIGN KEY(tenant_id,policy_id,policy_type_id) REFERENCES policies(tenant_id,id,type_id),
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id),
  FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_types(tenant_id,id),
  FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id),
  CHECK(
    (is_global=1 AND location_id IS NULL AND room_type_id IS NULL AND rate_id IS NULL)
    OR (is_global=0 AND (
      (policy_type_id='property' AND location_id IS NOT NULL AND room_type_id IS NULL AND rate_id IS NULL)
      OR (policy_type_id='room_type' AND room_type_id IS NOT NULL AND location_id IS NULL AND rate_id IS NULL)
      OR (policy_type_id='rate' AND rate_id IS NOT NULL AND location_id IS NULL AND room_type_id IS NULL)
    ))
  ),
  CHECK(booking_start_date IS NULL OR booking_end_date IS NULL OR booking_start_date<=booking_end_date),
  CHECK(stay_start_date IS NULL OR stay_end_date IS NULL OR stay_start_date<=stay_end_date)
);

INSERT INTO policy_assignments
  (id,tenant_id,policy_id,policy_type_id,location_id,room_type_id,rate_id,
   is_global,enabled,member_only,display_order,override_priority,
   booking_start_date,booking_start_time,booking_end_date,booking_end_time,
   stay_start_date,stay_start_time,stay_end_date,stay_end_time,created_at,updated_at)
SELECT id,tenant_id,policy_id,policy_type_id,location_id,room_type_id,rate_id,
   is_global,enabled,member_only,display_order,override_priority,
   booking_start_date,booking_start_time,booking_end_date,booking_end_time,
   stay_start_date,stay_start_time,stay_end_date,stay_end_time,created_at,updated_at
FROM _cow157_assignments_final;

DROP TABLE _cow157_assignments_final;

CREATE UNIQUE INDEX idx_policy_assignments_global ON policy_assignments(tenant_id,policy_id) WHERE is_global=1;
CREATE INDEX idx_policy_assignments_location ON policy_assignments(tenant_id,location_id,enabled,override_priority DESC,display_order);
CREATE INDEX idx_policy_assignments_policy ON policy_assignments(tenant_id,policy_id,policy_type_id);
CREATE UNIQUE INDEX idx_policy_assignments_property ON policy_assignments(tenant_id,policy_id,location_id) WHERE location_id IS NOT NULL;
CREATE UNIQUE INDEX idx_policy_assignments_rate ON policy_assignments(tenant_id,policy_id,rate_id) WHERE rate_id IS NOT NULL;
CREATE INDEX idx_policy_assignments_rate_lookup ON policy_assignments(tenant_id,rate_id,enabled,override_priority DESC,display_order);
CREATE INDEX idx_policy_assignments_room ON policy_assignments(tenant_id,room_type_id,enabled,override_priority DESC,display_order);
CREATE UNIQUE INDEX idx_policy_assignments_room_type ON policy_assignments(tenant_id,policy_id,room_type_id) WHERE room_type_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Definition availability.
-- ---------------------------------------------------------------------------
CREATE TABLE policy_availability_locations (
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  tenant_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(tenant_id,policy_id,location_id),
  FOREIGN KEY(tenant_id,policy_id) REFERENCES policies(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);
CREATE INDEX idx_policy_availability_locations_location ON policy_availability_locations(tenant_id,location_id);

-- ---------------------------------------------------------------------------
-- 7. Validation guards and audit views.
-- ---------------------------------------------------------------------------
CREATE TRIGGER policy_assignments_window_validate_insert BEFORE INSERT ON policy_assignments
WHEN (NEW.booking_start_time IS NOT NULL AND NEW.booking_start_date IS NULL)
  OR (NEW.booking_end_time IS NOT NULL AND NEW.booking_end_date IS NULL)
  OR (NEW.stay_start_time IS NOT NULL AND NEW.stay_start_date IS NULL)
  OR (NEW.stay_end_time IS NOT NULL AND NEW.stay_end_date IS NULL)
  OR (NEW.booking_start_date IS NOT NULL AND NEW.booking_end_date IS NOT NULL AND
      datetime(NEW.booking_start_date||' '||COALESCE(NEW.booking_start_time,'00:00')) >
      datetime(NEW.booking_end_date||' '||COALESCE(NEW.booking_end_time,'23:59')))
  OR (NEW.stay_start_date IS NOT NULL AND NEW.stay_end_date IS NOT NULL AND
      datetime(NEW.stay_start_date||' '||COALESCE(NEW.stay_start_time,'00:00')) >
      datetime(NEW.stay_end_date||' '||COALESCE(NEW.stay_end_time,'23:59')))
BEGIN SELECT RAISE(ABORT,'invalid_policy_assignment_window'); END;

CREATE TRIGGER policy_assignments_window_validate_update BEFORE UPDATE ON policy_assignments
WHEN (NEW.booking_start_time IS NOT NULL AND NEW.booking_start_date IS NULL)
  OR (NEW.booking_end_time IS NOT NULL AND NEW.booking_end_date IS NULL)
  OR (NEW.stay_start_time IS NOT NULL AND NEW.stay_start_date IS NULL)
  OR (NEW.stay_end_time IS NOT NULL AND NEW.stay_end_date IS NULL)
  OR (NEW.booking_start_date IS NOT NULL AND NEW.booking_end_date IS NOT NULL AND
      datetime(NEW.booking_start_date||' '||COALESCE(NEW.booking_start_time,'00:00')) >
      datetime(NEW.booking_end_date||' '||COALESCE(NEW.booking_end_time,'23:59')))
  OR (NEW.stay_start_date IS NOT NULL AND NEW.stay_end_date IS NOT NULL AND
      datetime(NEW.stay_start_date||' '||COALESCE(NEW.stay_start_time,'00:00')) >
      datetime(NEW.stay_end_date||' '||COALESCE(NEW.stay_end_time,'23:59')))
BEGIN SELECT RAISE(ABORT,'invalid_policy_assignment_window'); END;

-- A property-scoped definition can only be assigned where it is available.
CREATE TRIGGER policy_assignments_scope_validate_insert BEFORE INSERT ON policy_assignments
WHEN EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.policy_id AND p.availability_scope='location')
 AND (NEW.is_global=1 OR NOT EXISTS (
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=NEW.tenant_id AND l.policy_id=NEW.policy_id AND l.enabled=1
     AND l.location_id=COALESCE(NEW.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=NEW.tenant_id AND rt.id=NEW.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.rate_id))
 ))
BEGIN SELECT RAISE(ABORT,'policy_not_available_at_target_property'); END;

CREATE TRIGGER policy_assignments_scope_validate_update BEFORE UPDATE ON policy_assignments
WHEN EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.policy_id AND p.availability_scope='location')
 AND (NEW.is_global=1 OR NOT EXISTS (
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=NEW.tenant_id AND l.policy_id=NEW.policy_id AND l.enabled=1
     AND l.location_id=COALESCE(NEW.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=NEW.tenant_id AND rt.id=NEW.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=NEW.tenant_id AND r.id=NEW.rate_id))
 ))
BEGIN SELECT RAISE(ABORT,'policy_not_available_at_target_property'); END;

CREATE TRIGGER policies_availability_scope_validate_update BEFORE UPDATE OF availability_scope ON policies
WHEN NEW.availability_scope='location' AND EXISTS (
  SELECT 1 FROM policy_assignments a
  WHERE a.tenant_id=NEW.tenant_id AND a.policy_id=NEW.id
    AND (a.is_global=1 OR NOT EXISTS (
      SELECT 1 FROM policy_availability_locations l
      WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
        AND l.location_id=COALESCE(a.location_id,
          (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
          (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))))
)
BEGIN SELECT RAISE(ABORT,'policy_assignments_require_availability'); END;

CREATE TRIGGER policy_availability_scope_insert BEFORE INSERT ON policy_availability_locations
WHEN NOT EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.policy_id AND p.availability_scope='location')
BEGIN SELECT RAISE(ABORT,'policy_not_location_scoped'); END;

CREATE TRIGGER policy_availability_scope_update BEFORE UPDATE OF enabled,location_id,policy_id ON policy_availability_locations
WHEN (NEW.enabled=0 OR NEW.location_id<>OLD.location_id OR NEW.policy_id<>OLD.policy_id)
 AND EXISTS (
   SELECT 1 FROM policy_assignments a
   WHERE a.tenant_id=OLD.tenant_id AND a.policy_id=OLD.policy_id AND a.enabled=1 AND a.is_global=0
     AND COALESCE(a.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))=OLD.location_id
     AND NOT EXISTS (
       SELECT 1 FROM policy_availability_locations l
       WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
         AND l.location_id=COALESCE(a.location_id,
           (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
           (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))
         AND NOT (l.tenant_id=OLD.tenant_id AND l.policy_id=OLD.policy_id AND l.location_id=OLD.location_id))
 )
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;

CREATE TRIGGER policy_availability_scope_delete BEFORE DELETE ON policy_availability_locations
WHEN EXISTS (SELECT 1 FROM policies p WHERE p.tenant_id=OLD.tenant_id AND p.id=OLD.policy_id AND p.availability_scope='location')
 AND EXISTS (
   SELECT 1 FROM policy_assignments a
   WHERE a.tenant_id=OLD.tenant_id AND a.policy_id=OLD.policy_id AND a.enabled=1 AND a.is_global=0
     AND COALESCE(a.location_id,
       (SELECT location_id FROM room_types rt WHERE rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id),
       (SELECT location_id FROM rates r WHERE r.tenant_id=a.tenant_id AND r.id=a.rate_id))=OLD.location_id
     AND NOT EXISTS (
       SELECT 1 FROM policy_availability_locations l
       WHERE l.tenant_id=OLD.tenant_id AND l.policy_id=OLD.policy_id AND l.enabled=1
         AND l.location_id=OLD.location_id AND l.rowid<>OLD.rowid)
 )
BEGIN SELECT RAISE(ABORT,'policy_availability_in_use'); END;

-- Equal priority with overlapping booking/stay windows is ambiguous.
CREATE TRIGGER policy_assignments_priority_validate_insert BEFORE INSERT ON policy_assignments
WHEN NEW.enabled=1 AND EXISTS (
  SELECT 1 FROM policy_assignments o
  WHERE o.tenant_id=NEW.tenant_id AND o.enabled=1 AND o.id<>NEW.id
    AND o.override_priority=NEW.override_priority
    AND o.is_global=NEW.is_global
    AND COALESCE(o.location_id,'')=COALESCE(NEW.location_id,'')
    AND COALESCE(o.room_type_id,'')=COALESCE(NEW.room_type_id,'')
    AND COALESCE(o.rate_id,'')=COALESCE(NEW.rate_id,'')
    AND o.policy_id<>NEW.policy_id
    AND (o.booking_start_date IS NULL OR NEW.booking_end_date IS NULL OR o.booking_start_date<=NEW.booking_end_date)
    AND (NEW.booking_start_date IS NULL OR o.booking_end_date IS NULL OR NEW.booking_start_date<=o.booking_end_date)
    AND (o.stay_start_date IS NULL OR NEW.stay_end_date IS NULL OR o.stay_start_date<=NEW.stay_end_date)
    AND (NEW.stay_start_date IS NULL OR o.stay_end_date IS NULL OR NEW.stay_start_date<=o.stay_end_date)
)
BEGIN SELECT RAISE(ABORT,'ambiguous_policy_priority'); END;

CREATE TRIGGER policy_assignments_priority_validate_update BEFORE UPDATE ON policy_assignments
WHEN NEW.enabled=1 AND EXISTS (
  SELECT 1 FROM policy_assignments o
  WHERE o.tenant_id=NEW.tenant_id AND o.enabled=1 AND o.id<>NEW.id
    AND o.override_priority=NEW.override_priority
    AND o.is_global=NEW.is_global
    AND COALESCE(o.location_id,'')=COALESCE(NEW.location_id,'')
    AND COALESCE(o.room_type_id,'')=COALESCE(NEW.room_type_id,'')
    AND COALESCE(o.rate_id,'')=COALESCE(NEW.rate_id,'')
    AND o.policy_id<>NEW.policy_id
    AND (o.booking_start_date IS NULL OR NEW.booking_end_date IS NULL OR o.booking_start_date<=NEW.booking_end_date)
    AND (NEW.booking_start_date IS NULL OR o.booking_end_date IS NULL OR NEW.booking_start_date<=o.booking_end_date)
    AND (o.stay_start_date IS NULL OR NEW.stay_end_date IS NULL OR o.stay_start_date<=NEW.stay_end_date)
    AND (NEW.stay_start_date IS NULL OR o.stay_end_date IS NULL OR NEW.stay_start_date<=o.stay_end_date)
)
BEGIN SELECT RAISE(ABORT,'ambiguous_policy_priority'); END;

CREATE VIEW policy_assignment_scope_violations AS
SELECT a.id AS assignment_id,a.tenant_id,a.policy_id
FROM policy_assignments a
JOIN policies p ON p.tenant_id=a.tenant_id AND p.id=a.policy_id
LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
WHERE p.availability_scope='location' AND
 (a.is_global=1 OR NOT EXISTS(
   SELECT 1 FROM policy_availability_locations l
   WHERE l.tenant_id=a.tenant_id AND l.policy_id=a.policy_id AND l.enabled=1
   AND l.location_id=COALESCE(a.location_id,rt.location_id,r.location_id)));

CREATE VIEW policy_definition_scope_violations AS
SELECT l.tenant_id,l.policy_id,l.location_id
FROM policy_availability_locations l
JOIN policies p ON p.tenant_id=l.tenant_id AND p.id=l.policy_id
WHERE p.availability_scope<>'location';

-- ---------------------------------------------------------------------------
-- 8. Restore editorial links, remapped to surviving definitions.
-- ---------------------------------------------------------------------------
CREATE TABLE editorial_entity_links (
  tenant_id TEXT NOT NULL,
  content_item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  group_location_id TEXT,
  location_id TEXT,
  building_id TEXT,
  room_type_id TEXT,
  room_type_group_id TEXT,
  amenity_id TEXT,
  policy_definition_id TEXT,
  rate_id TEXT,
  extra_id TEXT,
  outlet_id TEXT,
  event_id TEXT,
  upgrade_id TEXT,
  icon_id TEXT,
  rate_theme_id TEXT,
  setting_id TEXT,
  copy_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, content_item_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  FOREIGN KEY (content_item_id) REFERENCES content_items (id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, group_location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, building_id) REFERENCES buildings (tenant_id, id),
  FOREIGN KEY (room_type_id) REFERENCES room_types (id),
  FOREIGN KEY (tenant_id, group_location_id, room_type_group_id)
    REFERENCES room_type_groups (tenant_id, location_id, id),
  FOREIGN KEY (amenity_id) REFERENCES amenities_features (id),
  FOREIGN KEY (policy_definition_id) REFERENCES policies (id),
  FOREIGN KEY (rate_id) REFERENCES rates (id),
  FOREIGN KEY (extra_id) REFERENCES extras (id),
  FOREIGN KEY (outlet_id) REFERENCES outlets (id),
  FOREIGN KEY (event_id) REFERENCES events (id),
  FOREIGN KEY (upgrade_id) REFERENCES upgrades (id),
  FOREIGN KEY (icon_id) REFERENCES icons (id),
  FOREIGN KEY (rate_theme_id) REFERENCES rate_card_themes (id),
  FOREIGN KEY (setting_id) REFERENCES app_settings (id),
  FOREIGN KEY (copy_id) REFERENCES app_copy (id),
  CHECK ((group_location_id IS NULL) = (room_type_group_id IS NULL)),
  CHECK (
    (CASE WHEN group_location_id IS NOT NULL AND room_type_group_id IS NOT NULL THEN 1 ELSE 0 END) +
    (location_id IS NOT NULL) + (building_id IS NOT NULL) + (room_type_id IS NOT NULL) +
    (amenity_id IS NOT NULL) + (policy_definition_id IS NOT NULL) + (rate_id IS NOT NULL) +
    (extra_id IS NOT NULL) + (outlet_id IS NOT NULL) + (event_id IS NOT NULL) +
    (upgrade_id IS NOT NULL) + (icon_id IS NOT NULL) + (rate_theme_id IS NOT NULL) +
    (setting_id IS NOT NULL) + (copy_id IS NOT NULL) = 1
  ),
  CHECK (kind IN (
    'rate_card','add_on','event','offer','upgrade','policy','instagram','outlet','site_settings',
    'amenity_content','room_amenities','room_gallery','location_profile','building_content'
  ))
);

INSERT INTO editorial_entity_links
  (tenant_id,content_item_id,kind,group_location_id,location_id,building_id,room_type_id,
   room_type_group_id,amenity_id,policy_definition_id,rate_id,extra_id,outlet_id,event_id,
   upgrade_id,icon_id,rate_theme_id,setting_id,copy_id,updated_at)
SELECT e.tenant_id,e.content_item_id,e.kind,e.group_location_id,e.location_id,e.building_id,e.room_type_id,
  e.room_type_group_id,e.amenity_id,
  CASE WHEN e.policy_definition_id IS NULL THEN NULL
       ELSE (SELECT l.policy_id FROM policy_source_lineage l WHERE l.source_policy_id=e.policy_definition_id)
  END,
  e.rate_id,e.extra_id,e.outlet_id,e.event_id,e.upgrade_id,e.icon_id,e.rate_theme_id,e.setting_id,e.copy_id,e.updated_at
FROM _cow157_editorial_links e;

DROP TABLE _cow157_editorial_links;

CREATE INDEX idx_editorial_entity_links_item ON editorial_entity_links (tenant_id, content_item_id);
CREATE INDEX idx_editorial_entity_links_owner ON editorial_entity_links (tenant_id, kind, content_item_id);
CREATE UNIQUE INDEX idx_eel_location_profile_owner ON editorial_entity_links (tenant_id, location_id)
  WHERE kind='location_profile' AND location_id IS NOT NULL;
CREATE UNIQUE INDEX idx_eel_building_content_owner ON editorial_entity_links (tenant_id, building_id)
  WHERE kind='building_content' AND building_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_eel_profile_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id <> NEW.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_eel_profile_scope_update
BEFORE UPDATE OF kind, location_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind = 'location_profile' AND NEW.location_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id <> NEW.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_eel_building_scope_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    JOIN buildings b ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_eel_building_scope_update
BEFORE UPDATE OF kind, building_id, content_item_id, tenant_id ON editorial_entity_links
WHEN NEW.kind = 'building_content' AND NEW.building_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
    JOIN buildings b ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
    WHERE ci.id = NEW.content_item_id AND ci.tenant_id = NEW.tenant_id
      AND ci.location_id IS NOT NULL AND ci.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_content_item_location_scope_update
BEFORE UPDATE OF location_id ON content_items
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    WHERE eel.content_item_id = NEW.id AND eel.tenant_id = NEW.tenant_id
      AND eel.kind = 'location_profile' AND eel.location_id IS NOT NULL
      AND NEW.location_id IS NOT NULL AND NEW.location_id <> eel.location_id
  );
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    JOIN buildings b ON b.id = eel.building_id AND b.tenant_id = NEW.tenant_id
    WHERE eel.content_item_id = NEW.id AND eel.tenant_id = NEW.tenant_id
      AND eel.kind = 'building_content' AND eel.building_id IS NOT NULL
      AND NEW.location_id IS NOT NULL AND NEW.location_id IS NOT b.location_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_building_location_scope_update
BEFORE UPDATE OF location_id, tenant_id ON buildings
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1 FROM editorial_entity_links eel
    JOIN content_items ci
      ON ci.id = eel.content_item_id AND ci.tenant_id = eel.tenant_id
    WHERE eel.building_id = NEW.id AND eel.tenant_id = OLD.tenant_id
      AND eel.kind = 'building_content'
      AND ci.location_id IS NOT NULL
      AND (ci.location_id IS NOT NEW.location_id OR NEW.tenant_id IS NOT OLD.tenant_id)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_validate_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND NEW.location_id IS NULL)
     OR (NEW.kind = 'building_content' AND NEW.building_id IS NULL);

  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE NEW.kind = 'location_profile'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN locations l
          ON l.id = NEW.location_id AND l.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND ci.location_id IS l.id
    );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE NEW.kind = 'building_content'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN buildings b
          ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND ci.location_id IS b.location_id
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_validate_update
BEFORE UPDATE ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_owner_mismatch')
  WHERE (NEW.kind = 'location_profile' AND NEW.location_id IS NULL)
     OR (NEW.kind = 'building_content' AND NEW.building_id IS NULL);

  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE NEW.kind = 'location_profile'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN locations l
          ON l.id = NEW.location_id AND l.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND ci.location_id IS l.id
    );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE NEW.kind = 'building_content'
    AND NOT EXISTS (
      SELECT 1
        FROM content_items ci
        JOIN buildings b
          ON b.id = NEW.building_id AND b.tenant_id = NEW.tenant_id
       WHERE ci.id = NEW.content_item_id
         AND ci.tenant_id = NEW.tenant_id
         AND b.location_id IS NOT NULL
         AND ci.location_id IS b.location_id
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_scope_update
BEFORE UPDATE OF location_id, tenant_id ON content_items
BEGIN
  SELECT RAISE(ABORT, 'location_profile_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'location_profile'
       AND (
         NEW.tenant_id IS NOT eel.tenant_id
         OR NEW.location_id IS NOT eel.location_id
       )
  );

  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
      JOIN buildings b
        ON b.id = eel.building_id AND b.tenant_id = eel.tenant_id
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'building_content'
       AND (
         NEW.tenant_id IS NOT eel.tenant_id
         OR b.location_id IS NULL
         OR NEW.location_id IS NOT b.location_id
       )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_building_scope_update
BEFORE UPDATE OF location_id, tenant_id ON buildings
BEGIN
  SELECT RAISE(ABORT, 'building_content_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
      JOIN content_items ci
        ON ci.id = eel.content_item_id AND ci.tenant_id = eel.tenant_id
     WHERE eel.building_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND eel.kind = 'building_content'
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.location_id IS NULL
         OR ci.location_id IS NOT NEW.location_id
       )
  );

  SELECT RAISE(ABORT, 'media_placement_scope_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM media_placements p
      JOIN media_assets a
        ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id
     WHERE p.tenant_id = OLD.tenant_id
       AND p.target_table = 'buildings'
       AND p.target_id = OLD.id
       AND (
         NEW.tenant_id IS NOT OLD.tenant_id
         OR NEW.location_id IS NULL
         OR a.kind <> 'image'
         OR (a.location_id IS NOT NULL AND a.location_id IS NOT NEW.location_id)
       )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_item_kind_insert
BEFORE INSERT ON editorial_entity_links
WHEN NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE NOT EXISTS (
    SELECT 1
      FROM content_items ci
     WHERE ci.id = NEW.content_item_id
       AND ci.tenant_id = NEW.tenant_id
       AND ci.kind IS NEW.kind
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_eel_item_kind_update
BEFORE UPDATE OF kind, content_item_id, tenant_id ON editorial_entity_links
WHEN OLD.kind IN ('location_profile', 'building_content')
  OR NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE NOT EXISTS (
    SELECT 1
      FROM content_items ci
     WHERE ci.id = NEW.content_item_id
       AND ci.tenant_id = NEW.tenant_id
       AND ci.kind IS NEW.kind
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_kind_update
BEFORE UPDATE OF kind ON content_items
BEGIN
  SELECT RAISE(ABORT, 'editorial_kind_item_mismatch')
  WHERE EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = OLD.id
       AND eel.tenant_id = OLD.tenant_id
       AND NEW.kind IS NOT eel.kind
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_owner_required_insert
BEFORE INSERT ON content_items
WHEN NEW.status = 'published'
  AND NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE NOT EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = NEW.id
       AND eel.tenant_id = NEW.tenant_id
       AND eel.kind = NEW.kind
       AND (
         (NEW.kind = 'location_profile' AND eel.location_id IS NOT NULL AND eel.building_id IS NULL)
         OR
         (NEW.kind = 'building_content' AND eel.building_id IS NOT NULL AND eel.location_id IS NULL)
       )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_content_item_owner_required_publish
BEFORE UPDATE OF status, kind ON content_items
WHEN NEW.status = 'published'
  AND NEW.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE NOT EXISTS (
    SELECT 1
      FROM editorial_entity_links eel
     WHERE eel.content_item_id = NEW.id
       AND eel.tenant_id = NEW.tenant_id
       AND eel.kind = NEW.kind
       AND (
         (NEW.kind = 'location_profile' AND eel.location_id IS NOT NULL AND eel.building_id IS NULL)
         OR
         (NEW.kind = 'building_content' AND eel.building_id IS NOT NULL AND eel.location_id IS NULL)
       )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_cow150_published_owner_link_delete
BEFORE DELETE ON editorial_entity_links
WHEN OLD.kind IN ('location_profile', 'building_content')
BEGIN
  SELECT RAISE(ABORT, 'editorial_owner_required')
  WHERE EXISTS (
    SELECT 1 FROM content_items ci
     WHERE ci.id = OLD.content_item_id
       AND ci.tenant_id = OLD.tenant_id
       AND ci.status = 'published'
       AND ci.kind = OLD.kind
  );
END;

-- ---------------------------------------------------------------------------
-- 9. Rate geo targeting: app_settings JSON + catalog -> ref_geo_rules.
-- ---------------------------------------------------------------------------
CREATE TABLE ref_geo_rules (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'none'
    CHECK(mode IN ('none','exclude_us','exclude_north_america','international_all','international_selected')),
  PRIMARY KEY(tenant_id,rate_id),
  UNIQUE(tenant_id,rate_id,mode),
  FOREIGN KEY(tenant_id,rate_id) REFERENCES rates(tenant_id,id) ON DELETE CASCADE
);

CREATE TABLE ref_geo_rule_regions (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  rate_id TEXT NOT NULL,
  region_id TEXT NOT NULL REFERENCES sys_geo_regions(code),
  mode TEXT NOT NULL DEFAULT 'international_selected' CHECK(mode='international_selected'),
  PRIMARY KEY(tenant_id,rate_id,region_id),
  FOREIGN KEY(tenant_id,rate_id,mode) REFERENCES ref_geo_rules(tenant_id,rate_id,mode) ON DELETE CASCADE
);
CREATE INDEX ix_fk_ref_geo_rule_regions_tenant_id_rate_id_mode ON ref_geo_rule_regions(tenant_id,rate_id,mode);
CREATE INDEX ix_fk_ref_geo_rule_regions_region_id ON ref_geo_rule_regions(region_id);

CREATE TABLE rate_geo_rule_lineage (
  setting_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  rate_id TEXT,
  payload TEXT,
  disposition TEXT NOT NULL CHECK(disposition IN ('migrated','orphaned')),
  migrated_mode TEXT,
  migrated_regions TEXT
);

INSERT INTO rate_geo_rule_lineage(setting_id,tenant_id,rate_id,payload,disposition)
SELECT s.id,s.tenant_id,s.target_id,s.value,
  CASE WHEN s.target_id IS NOT NULL AND EXISTS (SELECT 1 FROM rates r WHERE r.tenant_id=s.tenant_id AND r.id=s.target_id)
    THEN 'migrated' ELSE 'orphaned' END
FROM app_settings s
WHERE s.setting_key LIKE 'booking.rate_geo_targeting.rate.%';

-- Modes are the exact vocabulary enforced by the retired rate_card_geographic_settings CHECK.
CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM app_settings s
  WHERE s.setting_key LIKE 'booking.rate_geo_targeting.rate.%'
    AND s.target_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM rates r WHERE r.tenant_id=s.tenant_id AND r.id=s.target_id)
    AND COALESCE(json_extract(s.value,'$.mode'),'none')
      NOT IN ('none','exclude_us','exclude_north_america','international_all','international_selected')
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM app_settings s, json_each(s.value,'$.regions') j
  WHERE s.setting_key LIKE 'booking.rate_geo_targeting.rate.%'
    AND s.target_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM rates r WHERE r.tenant_id=s.tenant_id AND r.id=s.target_id)
    AND NOT EXISTS (SELECT 1 FROM sys_geo_regions g WHERE g.code=j.value)
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

-- Regions are meaningful only for the selected-international mode; the retired
-- junction enforced exactly that, so a stale region would be a source defect.
CREATE TABLE _cow157_assertions (valid INTEGER NOT NULL CHECK(valid=1));
INSERT INTO _cow157_assertions(valid)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM app_settings s, json_each(s.value,'$.regions') j
  WHERE s.setting_key LIKE 'booking.rate_geo_targeting.rate.%'
    AND COALESCE(json_extract(s.value,'$.mode'),'none')<>'international_selected'
) THEN 0 ELSE 1 END;
DROP TABLE _cow157_assertions;

INSERT INTO ref_geo_rules(tenant_id,rate_id,mode)
SELECT s.tenant_id,s.target_id,COALESCE(json_extract(s.value,'$.mode'),'none')
FROM app_settings s
WHERE s.setting_key LIKE 'booking.rate_geo_targeting.rate.%'
  AND s.target_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM rates r WHERE r.tenant_id=s.tenant_id AND r.id=s.target_id);

INSERT INTO ref_geo_rule_regions(tenant_id,rate_id,region_id,mode)
SELECT s.tenant_id,s.target_id,j.value,'international_selected'
FROM app_settings s, json_each(s.value,'$.regions') j
WHERE s.setting_key LIKE 'booking.rate_geo_targeting.rate.%'
  AND json_extract(s.value,'$.mode')='international_selected'
  AND s.target_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM rates r WHERE r.tenant_id=s.tenant_id AND r.id=s.target_id);

UPDATE rate_geo_rule_lineage
SET migrated_mode=(SELECT r.mode FROM ref_geo_rules r WHERE r.tenant_id=rate_geo_rule_lineage.tenant_id AND r.rate_id=rate_geo_rule_lineage.rate_id),
    migrated_regions=(SELECT json_group_array(region_id) FROM (
      SELECT region_id FROM ref_geo_rule_regions g
      WHERE g.tenant_id=rate_geo_rule_lineage.tenant_id AND g.rate_id=rate_geo_rule_lineage.rate_id ORDER BY region_id))
WHERE disposition='migrated';

DELETE FROM app_settings WHERE setting_key LIKE 'booking.rate_geo_targeting.rate.%';

-- Keep the retired catalog for reconciliation, then retire it.
CREATE TABLE rate_geo_target_lineage (
  tenant_id TEXT NOT NULL,
  slug_name TEXT NOT NULL,
  geo_group TEXT NOT NULL,
  is_domestic INTEGER NOT NULL CHECK(is_domestic IN (0,1)),
  is_north_america INTEGER NOT NULL CHECK(is_north_america IN (0,1)),
  is_international INTEGER NOT NULL CHECK(is_international IN (0,1)),
  app_setting_id TEXT NOT NULL,
  portal_name TEXT NOT NULL
);
INSERT INTO rate_geo_target_lineage
SELECT tenant_id,slug_name,geo_group,is_domestic,is_north_america,is_international,app_setting_id,portal_name
FROM rate_geo_targets;
DROP TRIGGER IF EXISTS rate_geo_target_setting_insert;
DROP TRIGGER IF EXISTS rate_geo_target_setting_update;
DROP TABLE rate_geo_targets;

-- Rate Geo Targeting is property-scoped in the approved M4 contract. The
-- deployed 0003 trigger pinned it to a global Boolean; replace that with the
-- same typed-Boolean requirement while allowing the definition's real scope.
DROP TRIGGER IF EXISTS rate_geo_global_setting_insert;
DROP TRIGGER IF EXISTS rate_geo_global_setting_update;
DROP TRIGGER IF EXISTS tenant_rate_geo_defaults;

UPDATE app_settings SET is_global=0 WHERE setting_key='booking.rate_geo_targeting' AND is_global<>0;

CREATE TRIGGER rate_geo_targeting_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.rate_geo_targeting' AND
 (NEW.is_global<>0 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_geo_targeting_boolean_required'); END;

CREATE TRIGGER rate_geo_targeting_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.rate_geo_targeting' OR NEW.setting_key='booking.rate_geo_targeting') AND
 (NEW.setting_key<>'booking.rate_geo_targeting' OR NEW.is_global<>0 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_geo_targeting_boolean_required'); END;

CREATE TRIGGER configurable_rate_cards_setting_insert BEFORE INSERT ON app_settings
WHEN NEW.setting_key='booking.configurable_rate_cards' AND
 (NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER configurable_rate_cards_setting_update BEFORE UPDATE ON app_settings
WHEN (OLD.setting_key='booking.configurable_rate_cards' OR NEW.setting_key='booking.configurable_rate_cards') AND
 (NEW.setting_key<>'booking.configurable_rate_cards' OR NEW.is_global<>1 OR NEW.value_type<>'boolean' OR NEW.target_table IS NOT NULL
  OR json_type(NEW.default_value) NOT IN ('true','false')
  OR (NEW.value IS NOT NULL AND json_type(NEW.value) NOT IN ('true','false')))
BEGIN SELECT RAISE(ABORT,'rate_card_global_boolean_required'); END;

CREATE TRIGGER tenant_rate_geo_defaults AFTER INSERT ON tenants
BEGIN
 INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
 VALUES
  ('configurable-rate-cards:'||NEW.id,NEW.id,'booking.configurable_rate_cards','Rates','Configurable Rate Cards','Enable configurable rate cards.','boolean','false',NULL,1,1),
  ('rate-geo-targeting:'||NEW.id,NEW.id,'booking.rate_geo_targeting','Rates','Rate Geo Targeting','Enable geographic targeting for rate products.','boolean','false',NULL,1,0);
END;

-- ---------------------------------------------------------------------------
-- 10. Retire the remaining superseded lookups.
-- ---------------------------------------------------------------------------
DROP TABLE policy_timeline;
DROP TABLE policy_types;
