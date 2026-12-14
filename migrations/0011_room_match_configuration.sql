-- d1-migration: apply-once
-- COW-154 Room matching configuration.
-- Reference lookups for matching signals and their amenity-backed sources.
-- Eligibility (dog/age policy) stays on room_match_profiles; the scoring tables
-- carry only party and interest preferences. The M4 catalog later renames these
-- lookups to ref_match_features/ref_match_interests.

CREATE TABLE match_feature_definitions (
 tenant_id TEXT NOT NULL,
 feature_key TEXT NOT NULL,
 name TEXT NOT NULL,
 evaluation_mode TEXT NOT NULL CHECK(evaluation_mode IN ('amenity','curated','derived')),
 PRIMARY KEY(tenant_id,feature_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE match_feature_amenities (
 tenant_id TEXT NOT NULL,
 feature_key TEXT NOT NULL,
 amenity_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_key,amenity_id),
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id) ON DELETE CASCADE
);

CREATE INDEX idx_match_feature_amenities_amenity ON match_feature_amenities(tenant_id,amenity_id);

-- Existing feature rows must keep a valid definition before the FK replaces the
-- closed CHECK list. Names match the canonical seed below; other tenants keep
-- only the keys they already use.
INSERT OR IGNORE INTO match_feature_definitions(tenant_id,feature_key,name,evaluation_mode)
SELECT DISTINCT tenant_id,feature_key,
 CASE feature_key
  WHEN 'indoorTub' THEN 'Indoor soaking tub'
  WHEN 'outdoorSoak' THEN 'Outdoor soaking tub'
  WHEN 'privateDeck' THEN 'Private deck or balcony'
  WHEN 'scenicView' THEN 'Scenic mountain view'
  WHEN 'ownPlace' THEN 'Independent own place'
  WHEN 'simpleCozy' THEN 'Simple cozy room'
  WHEN 'heatedFloors' THEN 'Heated floors'
  WHEN 'fireplace' THEN 'Fireplace or wood stove'
  WHEN 'fullKitchen' THEN 'Full kitchen'
  WHEN 'separateLivingRoom' THEN 'Separate living room'
  ELSE feature_key END,
 CASE feature_key WHEN 'ownPlace' THEN 'curated' WHEN 'simpleCozy' THEN 'curated' ELSE 'amenity' END
FROM room_match_features
WHERE feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom');

-- Canonical Catskills vocabulary. The keys match room_match_features and
-- src/data/roomMatchFeatures.ts.
INSERT OR IGNORE INTO match_feature_definitions(tenant_id,feature_key,name,evaluation_mode)
SELECT 'urban-cowboy','indoorTub','Indoor soaking tub','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','outdoorSoak','Outdoor soaking tub','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','privateDeck','Private deck or balcony','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','scenicView','Scenic mountain view','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','ownPlace','Independent own place','curated'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','simpleCozy','Simple cozy room','curated'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','heatedFloors','Heated floors','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','fireplace','Fireplace or wood stove','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','fullKitchen','Full kitchen','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','separateLivingRoom','Separate living room','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy');

-- Amenity-backed signals resolve through the canonical amenity registry.
-- Rows insert only when the registry already contains the source amenity;
-- the configuration audit flags amenity-mode features without a mapping.
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'indoorTub',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c9161f3d6555e08dce3' OR lower(trim(a.name))='copper clawfoot soaking tub');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'outdoorSoak',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c906f99dc64d9a68e84' OR lower(trim(a.name))='outdoor cedar soaking tub');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'privateDeck',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c94b92ea32dd650409e' OR lower(trim(a.name))='private outdoor deck & porch');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'privateDeck',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312d8' OR lower(trim(a.name))='walden private balcony');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'scenicView',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312d6' OR lower(trim(a.name))='mountain views');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'heatedFloors',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c915b7d7b245be4b109' OR lower(trim(a.name))='radiant heated bathroom floors');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fireplace',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c92eb90b8f4d6d909f6' OR lower(trim(a.name))='enameled gas fireplace');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fireplace',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c93eb90b8f4d6d90a14' OR lower(trim(a.name))='river stone hearth fireplace');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fireplace',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c9236cbcba74b8e290c' OR lower(trim(a.name))='cast iron wood stove');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fullKitchen',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6abc8c937ea0623643df2f2f' OR lower(trim(a.name))='full kitchen & dining area');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fullKitchen',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312b6' OR lower(trim(a.name))='chalet full kitchen');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fullKitchen',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312bc' OR lower(trim(a.name))='chalet kitchen with breakfast bar');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312ce' OR lower(trim(a.name))='separate living room');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312b8' OR lower(trim(a.name))='chalet living room');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfaa2ef94e6428a3ad2661' OR lower(trim(a.name))='lodge penthouse living room');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312d2' OR lower(trim(a.name))='slide mountain downstairs living room');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE a.tenant_id='urban-cowboy' AND (a.id='6acfadbc62dec1d97b6312d4' OR lower(trim(a.name))='slide mountain haus upstairs living room');

-- The lookup table, not a closed CHECK list, owns the feature vocabulary.
CREATE TABLE room_match_features_next (
 tenant_id TEXT NOT NULL,
 room_type_id TEXT NOT NULL,
 feature_key TEXT NOT NULL,
 verified INTEGER NOT NULL CHECK(verified IN (0,1)),
 PRIMARY KEY(tenant_id,room_type_id,feature_key),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key) ON DELETE RESTRICT
);
INSERT INTO room_match_features_next(tenant_id,room_type_id,feature_key,verified)
SELECT tenant_id,room_type_id,feature_key,verified FROM room_match_features;
DROP TABLE room_match_features;
ALTER TABLE room_match_features_next RENAME TO room_match_features;

CREATE INDEX idx_room_match_features_feature ON room_match_features(tenant_id,feature_key);
CREATE INDEX idx_room_match_interest_scores_interest_id ON room_match_interest_scores(tenant_id,interest_id);
