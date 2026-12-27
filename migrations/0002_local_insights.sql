-- d1-migration: apply-once
-- Tenant-owned Local Insights catalogs and property-safe activity assignments.
-- All template values originate from REVREBEL. Existing tenants receive independent copies.

CREATE TABLE ref_activity_distribution (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK(length(trim(code)) > 0),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name)
);

INSERT INTO ref_activity_distribution(tenant_id,code,name,description,sort_order,is_system_owned) VALUES
  ('revrebel','property-guide','Property Guide','Full editorial story & trailhead map',10,1),
  ('revrebel','pre-arrival-email','Pre-Arrival Email','Short summary & permit reminder',20,1),
  ('revrebel','guest-portal','Guest Portal','In-stay digital concierge itinerary',30,1),
  ('revrebel','booking-confirmation','Booking Confirmation','Featured highlight in reservation receipt',40,1);

INSERT INTO ref_activity_distribution(tenant_id,code,name,description,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.description,r.sort_order,0
FROM tenants t CROSS JOIN ref_activity_distribution r
WHERE t.id <> 'revrebel' AND r.tenant_id='revrebel';

CREATE TABLE ref_activity_categories (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK(length(trim(code)) > 0),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name)
);

INSERT INTO ref_activity_categories(tenant_id,code,name,description,sort_order,is_system_owned) VALUES
  ('revrebel','swimming-hole','Swimming Hole',NULL,10,1),
  ('revrebel','dining-provisions','Dining & Provisions',NULL,20,1),
  ('revrebel','trailhead','Trailhead',NULL,30,1),
  ('revrebel','scenic-drive','Scenic Drive',NULL,40,1),
  ('revrebel','cultural','Cultural',NULL,50,1);

INSERT INTO ref_activity_categories(tenant_id,code,name,description,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.description,r.sort_order,0
FROM tenants t CROSS JOIN ref_activity_categories r
WHERE t.id <> 'revrebel' AND r.tenant_id='revrebel';

CREATE TABLE ref_activity_guest_types (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK(length(trim(code)) > 0),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name)
);

INSERT INTO ref_activity_guest_types(tenant_id,code,name,description,sort_order,is_system_owned) VALUES
  ('revrebel','cold-plunge-wellness','Cold-Plunge & Wellness',NULL,10,1),
  ('revrebel','trail-nature-seekers','Trail & Nature Seekers',NULL,20,1),
  ('revrebel','slow-morning-couples','Slow-Morning Couples',NULL,30,1),
  ('revrebel','solo-writers-creatives','Solo Writers & Creatives',NULL,40,1),
  ('revrebel','culinary-provisions','Culinary & Provisions',NULL,50,1),
  ('revrebel','music-gatherings','Music & Gatherings',NULL,60,1),
  ('revrebel','design-architecture','Design & Architecture',NULL,70,1);

INSERT INTO ref_activity_guest_types(tenant_id,code,name,description,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.description,r.sort_order,0
FROM tenants t CROSS JOIN ref_activity_guest_types r
WHERE t.id <> 'revrebel' AND r.tenant_id='revrebel';

CREATE TABLE ref_activity_best_fit (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK(length(trim(code)) > 0),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name)
);

INSERT INTO ref_activity_best_fit(tenant_id,code,name,description,sort_order,is_system_owned) VALUES
  ('revrebel','morning-reset','Morning Reset (Before 10 AM)',NULL,10,1),
  ('revrebel','mid-stay','Mid-Stay Excursion',NULL,20,1),
  ('revrebel','golden-hour','Golden Hour',NULL,30,1),
  ('revrebel','evening','Evening & Fireside',NULL,40,1),
  ('revrebel','rainy-day','Rainy Day Backup',NULL,50,1);

INSERT INTO ref_activity_best_fit(tenant_id,code,name,description,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.description,r.sort_order,0
FROM tenants t CROSS JOIN ref_activity_best_fit r
WHERE t.id <> 'revrebel' AND r.tenant_id='revrebel';

CREATE TABLE ref_activity_outreach_triggers (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL CHECK(length(trim(code)) > 0),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK(is_system_owned IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,code),
  UNIQUE(tenant_id,name)
);

INSERT INTO ref_activity_outreach_triggers(tenant_id,code,name,description,sort_order,is_system_owned) VALUES
  ('revrebel','pre-arrival-3d','3-Day Pre-Arrival Email',NULL,10,1),
  ('revrebel','checkin-sms','Check-In Concierge SMS',NULL,20,1),
  ('revrebel','seasonal-winback','Seasonal Past-Guest Campaign',NULL,30,1),
  ('revrebel','on-property-only','On-Property Discovery Only',NULL,40,1);

INSERT INTO ref_activity_outreach_triggers(tenant_id,code,name,description,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.description,r.sort_order,0
FROM tenants t CROSS JOIN ref_activity_outreach_triggers r
WHERE t.id <> 'revrebel' AND r.tenant_id='revrebel';

-- Ensure existing tenants have the publication codes before migrating activities.
INSERT INTO ref_status(tenant_id,code,name,sort_order,is_system_owned)
SELECT t.id,r.code,r.name,r.sort_order,0
FROM tenants t CROSS JOIN ref_status r
WHERE t.id <> 'revrebel' AND r.tenant_id='revrebel'
ON CONFLICT(tenant_id,code) DO NOTHING;

-- Rebuild the parent and its existing property junction together so the composite
-- foreign keys can be declared without losing any property assignments.
CREATE TABLE activities_new (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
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
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  category_code TEXT,
  drive_time INTEGER CHECK(drive_time IS NULL OR (typeof(drive_time)='integer' AND drive_time>=0)),
  seasonality_hours TEXT,
  address TEXT,
  essential_items TEXT,
  notes TEXT,
  icon_id TEXT,
  author TEXT,
  link TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  UNIQUE(tenant_id,id),
  UNIQUE(tenant_id,slug),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id,category_code) REFERENCES ref_activity_categories(tenant_id,code),
  FOREIGN KEY(tenant_id,icon_id) REFERENCES icons(tenant_id,id),
  FOREIGN KEY(tenant_id,status) REFERENCES ref_status(tenant_id,code)
);

INSERT INTO activities_new (
  id,tenant_id,name,slug,full_name,short_name,short_description,long_description,
  benefit_headline,benefit_body,marketing_headline,marketing_subheadline,image_name,image_path,
  active,sort_order,created_at,updated_at,status
)
SELECT id,tenant_id,name,slug,full_name,short_name,short_description,long_description,
  benefit_headline,benefit_body,marketing_headline,marketing_subheadline,image_name,image_path,
  active,sort_order,created_at,updated_at,CASE WHEN active=1 THEN 'published' ELSE 'draft' END
FROM activities;

CREATE TABLE activity_locations_new (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  overrides_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(overrides_json) AND json_type(overrides_json)='object'),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,activity_id,location_id),
  FOREIGN KEY(tenant_id,activity_id) REFERENCES activities_new(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,location_id) REFERENCES locations(tenant_id,id)
);

INSERT INTO activity_locations_new(tenant_id,activity_id,location_id,enabled,overrides_json,updated_at)
SELECT tenant_id,activity_id,location_id,enabled,overrides_json,updated_at FROM activity_locations;
DROP TABLE activity_locations;
DROP TABLE activities;
ALTER TABLE activities_new RENAME TO activities;
ALTER TABLE activity_locations_new RENAME TO activity_locations;

CREATE INDEX idx_activity_locations_location ON activity_locations(tenant_id,location_id);
CREATE INDEX idx_activities_category ON activities(tenant_id,category_code) WHERE category_code IS NOT NULL;
CREATE INDEX idx_activities_status ON activities(tenant_id,status);
CREATE INDEX idx_activities_icon ON activities(tenant_id,icon_id) WHERE icon_id IS NOT NULL;

CREATE TABLE activity_distribution (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  distribution_code TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,activity_id,distribution_code),
  FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,distribution_code) REFERENCES ref_activity_distribution(tenant_id,code)
);
CREATE INDEX idx_activity_distribution_code ON activity_distribution(tenant_id,distribution_code);

CREATE TABLE activity_guest_types (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  guest_type_code TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,activity_id,guest_type_code),
  FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,guest_type_code) REFERENCES ref_activity_guest_types(tenant_id,code)
);
CREATE INDEX idx_activity_guest_types_code ON activity_guest_types(tenant_id,guest_type_code);

CREATE TABLE activity_best_fit (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  best_fit_code TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,activity_id,best_fit_code),
  FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,best_fit_code) REFERENCES ref_activity_best_fit(tenant_id,code)
);
CREATE INDEX idx_activity_best_fit_code ON activity_best_fit(tenant_id,best_fit_code);

CREATE TABLE activity_outreach_triggers (
  tenant_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  outreach_trigger_code TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id,activity_id,outreach_trigger_code),
  FOREIGN KEY(tenant_id,activity_id) REFERENCES activities(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,outreach_trigger_code) REFERENCES ref_activity_outreach_triggers(tenant_id,code)
);
CREATE INDEX idx_activity_outreach_triggers_code ON activity_outreach_triggers(tenant_id,outreach_trigger_code);

